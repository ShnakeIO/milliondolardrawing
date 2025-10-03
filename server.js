const path = require('path');
const fs = require('fs');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { v4: uuid } = require('uuid');

const DATA_FILE = path.join(__dirname, 'data', 'store.json');
const STARTING_BALANCE = 100;
const BOT_PROFILES = [
  { id: 'bot-monet', name: 'Bot Monet', balance: 2000, boldness: 0.65 },
  { id: 'bot-picasso', name: 'Bot Picasso', balance: 3000, boldness: 0.8 },
  { id: 'bot-dali', name: 'Bot Dali', balance: 5000, boldness: 0.95 }
];

const BOT_BUY_INTERVAL_MS = 15000;
const BOT_REPRICE_INTERVAL_MS = 25000;
const MAX_EVENTS = 120;
const LEADERBOARD_SIZE = 10;
const DAILY_PROMPT_ROTATION_HOURS = 12;

const ACHIEVEMENTS = [
  {
    id: 'fresh-mint',
    name: 'Fresh Mint',
    description: 'Mint your first drawing.',
    condition: (stats) => stats.mintedCount >= 1
  },
  {
    id: 'mint-master',
    name: 'Mint Master',
    description: 'Mint five drawings.',
    condition: (stats) => stats.mintedCount >= 5
  },
  {
    id: 'market-mogul',
    name: 'Market Mogul',
    description: 'Sell a drawing to any collector.',
    condition: (stats) => stats.saleCount >= 1
  },
  {
    id: 'bot-charmer',
    name: 'Bot Charmer',
    description: 'Sell a drawing to an art bot.',
    condition: (stats) => stats.botSaleCount >= 1
  },
  {
    id: 'collector',
    name: 'Collector',
    description: 'Purchase a drawing from the market.',
    condition: (stats) => stats.purchaseCount >= 1
  },
  {
    id: 'whale-watcher',
    name: 'Whale Watcher',
    description: 'Close a sale worth $150 or more.',
    condition: (stats) => stats.bestSale >= 150
  },
  {
    id: 'high-roller',
    name: 'High Roller',
    description: 'Grow your net worth above $500.',
    condition: (stats) => stats.bestNetWorth >= 500
  },
  {
    id: 'tycoon',
    name: 'Art Tycoon',
    description: 'Grow your net worth above $1,000.',
    condition: (stats) => stats.bestNetWorth >= 1000
  }
];

const PROMPTS = [
  'Draw a robot trying to win a baking show.',
  'Design a nightclub poster for a dancing llama.',
  'Illustrate the view from a rocket-powered skateboard.',
  'Create the logo for a band of time-traveling pirates.',
  'Sketch a vending machine that dispenses dreams.',
  'Paint an underwater city ruled by jellyfish aristocrats.',
  'Visualize an arcade cabinet possessed by disco spirits.',
  'Draw tomorrow\'s breakfast gadget of the year.',
  'Imagine a dragon who hoards vinyl records.',
  'Storyboard a meteor shower made of neon confetti.',
  'Capture the moment a cloud joins a circus troupe.',
  'Invent the official crest of the Galactic Pizza Syndicate.'
];

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const store = loadStore();
ensureBots();
ensureDailyPrompt();
ensureUserDefaults();

io.on('connection', (socket) => {
  let userId;

  socket.on('join', ({ name, existingId }) => {
    if (userId) {
      return;
    }

    const cleanedName = sanitizeName(name);

    if (existingId && store.users[existingId]) {
      userId = existingId;
      store.users[userId].lastSeen = Date.now();
    } else {
      userId = createUser(cleanedName);
    }

    persist();

    socket.emit('session', {
      user: serializeUser(store.users[userId]),
      drawings: store.drawings.map(serializeDrawing),
      users: mapValues(store.users, serializeUser),
      events: store.events.map(serializeEvent),
      leaderboard: buildLeaderboard(),
      dailyPrompt: store.dailyPrompt?.text || null,
      achievementsCatalog: ACHIEVEMENTS.map(serializeAchievementDefinition)
    });

    socket.join(userId);
    socket.broadcast.emit('user_update', {
      user: serializeUser(store.users[userId])
    });
  });

  socket.on('mint_drawing', (payload, callback) => {
    if (!userId || !store.users[userId]) {
      return callback?.({ error: 'You need to join before minting.' });
    }

    const { title, imageData, price } = payload || {};
    const normalizedPrice = Number(price);

    if (!title || typeof title !== 'string' || !title.trim()) {
      return callback?.({ error: 'Title is required.' });
    }
    if (!imageData || typeof imageData !== 'string' || !imageData.startsWith('data:image/png;base64,')) {
      return callback?.({ error: 'Drawing data is missing.' });
    }
    if (!Number.isFinite(normalizedPrice) || normalizedPrice <= 0) {
      return callback?.({ error: 'Set a price above zero.' });
    }

    const priceRounded = round2(normalizedPrice);
    const drawing = {
      id: uuid(),
      title: sanitizeTitle(title),
      ownerId: userId,
      creatorId: userId,
      price: priceRounded,
      imageData,
      createdAt: Date.now(),
      history: [
        {
          ownerId: userId,
          price: priceRounded,
          timestamp: Date.now(),
          action: 'minted'
        }
      ]
    };

    store.drawings.push(drawing);

    updateStatsAfterMint(userId);
    refreshUserNetWorth(userId);
    const newAchievements = awardAchievements(userId);

    recordEvent({
      type: 'mint',
      actorId: userId,
      drawingId: drawing.id,
      message: `${store.users[userId].name} minted "${drawing.title}" for $${priceRounded.toFixed(2)}.`
    });

    persist();

    io.emit('drawing_added', {
      drawing: serializeDrawing(drawing),
      owner: serializeUser(store.users[userId])
    });

    io.emit('user_update', { user: serializeUser(store.users[userId]) });
    broadcastLeaderboard();

    if (newAchievements.length) {
      socket.emit('achievements_unlocked', {
        achievements: newAchievements.map(serializeAchievement)
      });
    }

    callback?.({ ok: true });
  });

  socket.on('update_price', ({ drawingId, price }, callback) => {
    if (!userId) {
      return callback?.({ error: 'Join first.' });
    }
    const drawing = store.drawings.find((d) => d.id === drawingId);
    if (!drawing) {
      return callback?.({ error: 'Drawing not found.' });
    }
    if (drawing.ownerId !== userId) {
      return callback?.({ error: 'Only the owner can change the price.' });
    }
    const normalizedPrice = Number(price);
    if (!Number.isFinite(normalizedPrice) || normalizedPrice <= 0) {
      return callback?.({ error: 'Price must be positive.' });
    }

    drawing.price = round2(normalizedPrice);
    drawing.history.push({
      ownerId: userId,
      price: drawing.price,
      timestamp: Date.now(),
      action: 'repriced'
    });

    refreshUserNetWorth(userId);
    recordEvent({
      type: 'price_update',
      actorId: userId,
      drawingId,
      message: `${store.users[userId].name} repriced "${drawing.title}" to $${drawing.price.toFixed(2)}.`
    });

    persist();

    io.emit('drawing_updated', {
      drawing: serializeDrawing(drawing)
    });

    broadcastLeaderboard();
    callback?.({ ok: true });
  });

  socket.on('buy_drawing', ({ drawingId }, callback) => {
    if (!userId) {
      return callback?.({ error: 'Join first.' });
    }

    const drawing = store.drawings.find((d) => d.id === drawingId);
    if (!drawing) {
      return callback?.({ error: 'Drawing not found.' });
    }
    if (drawing.ownerId === userId) {
      return callback?.({ error: 'You already own this drawing.' });
    }

    const buyer = store.users[userId];
    const seller = store.users[drawing.ownerId];

    if (!seller) {
      return callback?.({ error: 'Seller not found.' });
    }
    if (buyer.balance < drawing.price) {
      return callback?.({ error: 'Insufficient funds.' });
    }

    executeSale({ buyerId: userId, drawing, seller });

    drawing.history.push({
      ownerId: userId,
      price: drawing.price,
      timestamp: Date.now(),
      action: 'sale'
    });

    updateStatsAfterPurchase(userId);
    updateStatsAfterSale(seller.id, drawing.price, userId);

    const buyerAchievements = awardAchievements(userId);
    const sellerAchievements = seller.isBot ? [] : awardAchievements(seller.id);

    recordEvent({
      type: 'sale',
      actorId: userId,
      drawingId,
      targetId: seller.id,
      price: drawing.price,
      message: `${buyer.name} bought "${drawing.title}" from ${seller.name} for $${drawing.price.toFixed(2)}.`
    });

    persist();

    io.emit('drawing_updated', {
      drawing: serializeDrawing(drawing)
    });

    io.emit('user_update', { user: serializeUser(store.users[userId]) });
    io.emit('user_update', { user: serializeUser(seller) });
    broadcastLeaderboard();

    if (buyerAchievements.length) {
      socket.emit('achievements_unlocked', {
        achievements: buyerAchievements.map(serializeAchievement)
      });
    }
    if (sellerAchievements.length) {
      io.to(seller.id).emit('achievements_unlocked', {
        achievements: sellerAchievements.map(serializeAchievement)
      });
    }

    callback?.({ ok: true });
  });

  socket.on('prompt:request', (_payload, callback) => {
    const prompt = selectPrompt();
    store.dailyPrompt = { text: prompt, updatedAt: Date.now() };
    persist();
    if (callback) {
      callback({ prompt });
    } else {
      socket.emit('prompt:new', { prompt });
    }
  });

  socket.on('disconnect', () => {
    if (userId && store.users[userId]) {
      store.users[userId].lastSeen = Date.now();
      persist();
    }
  });
});

setInterval(() => {
  try {
    const changed = runBotBuyingCycle();
    if (changed) {
      persist();
      broadcastLeaderboard();
    }
  } catch (err) {
    console.error('Bot buying cycle failed', err);
  }
}, BOT_BUY_INTERVAL_MS);

setInterval(() => {
  try {
    const changed = runBotRepricingCycle();
    if (changed) {
      persist();
      broadcastLeaderboard();
    }
  } catch (err) {
    console.error('Bot repricing failed', err);
  }
}, BOT_REPRICE_INTERVAL_MS);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Million Dollar Drawing server running on port ${PORT}`);
});

function runBotBuyingCycle() {
  const available = store.drawings.filter((drawing) => !isBot(drawing.ownerId));
  if (!available.length) {
    return false;
  }

  let changed = false;

  available.forEach((drawing) => {
    const price = drawing.price;
    const seller = store.users[drawing.ownerId];
    if (!seller) {
      return;
    }

    const interest = Math.max(0, 1 - price / 150);
    if (interest <= 0) {
      return;
    }

    const bot = chooseBotForPurchase(price);
    if (!bot) {
      return;
    }

    const chance = interest * bot.boldness;
    if (Math.random() > chance) {
      return;
    }

    if (store.users[bot.id].balance < price) {
      return;
    }

    executeSale({ buyerId: bot.id, drawing, seller });
    updateStatsAfterSale(seller.id, price, bot.id);
    updateStatsAfterPurchase(bot.id);

    drawing.history.push({
      ownerId: drawing.ownerId,
      price,
      timestamp: Date.now(),
      action: 'bot-purchase'
    });

    const markup = 1.25 + Math.random() * 0.4;
    drawing.price = round2(price * markup);
    drawing.history.push({
      ownerId: drawing.ownerId,
      price: drawing.price,
      timestamp: Date.now(),
      action: 'bot-relist'
    });

    const sellerAchievements = seller.isBot ? [] : awardAchievements(seller.id);
    if (sellerAchievements.length) {
      io.to(seller.id).emit('achievements_unlocked', {
        achievements: sellerAchievements.map(serializeAchievement)
      });
    }

    recordEvent({
      type: 'bot_purchase',
      actorId: bot.id,
      drawingId: drawing.id,
      targetId: seller.id,
      price,
      message: `${store.users[bot.id].name} scooped "${drawing.title}" from ${seller.name} for $${price.toFixed(2)}.`
    });

    changed = true;

    io.emit('drawing_updated', {
      drawing: serializeDrawing(drawing)
    });
    io.emit('user_update', { user: serializeUser(store.users[bot.id]) });
    io.emit('user_update', { user: serializeUser(seller) });
  });

  return changed;
}

function runBotRepricingCycle() {
  const botOwned = store.drawings.filter((drawing) => isBot(drawing.ownerId));
  if (!botOwned.length) {
    return false;
  }

  let changed = false;

  botOwned.forEach((drawing) => {
    if (Math.random() < 0.5) {
      return;
    }

    const delta = 0.8 + Math.random() * 0.4;
    drawing.price = round2(Math.max(15, drawing.price * delta));
    drawing.history.push({
      ownerId: drawing.ownerId,
      price: drawing.price,
      timestamp: Date.now(),
      action: 'bot-adjust-price'
    });

    recordEvent({
      type: 'price_update',
      actorId: drawing.ownerId,
      drawingId: drawing.id,
      message: `${store.users[drawing.ownerId].name} adjusted "${drawing.title}" to $${drawing.price.toFixed(2)}.`
    });

    changed = true;
  });

  if (changed) {
    io.emit('bulk_update', {
      drawings: botOwned.map(serializeDrawing)
    });
  }

  return changed;
}

function executeSale({ buyerId, drawing, seller }) {
  const buyer = store.users[buyerId];
  const price = drawing.price;

  buyer.balance = round2(buyer.balance - price);
  seller.balance = round2(seller.balance + price);
  drawing.ownerId = buyerId;

  refreshUserNetWorth(buyerId);
  refreshUserNetWorth(seller.id);

  if (!buyer.isBot) {
    awardAchievements(buyerId);
  }
}

function chooseBotForPurchase(price) {
  const affordableBots = BOT_PROFILES.filter((bot) => store.users[bot.id].balance >= price * 1.1);
  if (!affordableBots.length) {
    return null;
  }
  return affordableBots[Math.floor(Math.random() * affordableBots.length)];
}

function loadStore() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    parsed.users = parsed.users || {};
    parsed.drawings = parsed.drawings || [];
    parsed.events = Array.isArray(parsed.events) ? parsed.events : [];
    return parsed;
  } catch (err) {
    return { users: {}, drawings: [], events: [] };
  }
}

function persist() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), 'utf8');
}

function ensureBots() {
  BOT_PROFILES.forEach((bot) => {
    if (!store.users[bot.id]) {
      store.users[bot.id] = {
        id: bot.id,
        name: bot.name,
        balance: bot.balance,
        startingBalance: bot.balance,
        lastSeen: Date.now(),
        isBot: true
      };
    }
    ensureUserStats(store.users[bot.id]);
  });
}

function ensureUserDefaults() {
  Object.values(store.users).forEach((user) => ensureUserStats(user));
  store.drawings.forEach((drawing) => {
    if (!Array.isArray(drawing.history)) {
      drawing.history = [];
    }
  });
}

function ensureUserStats(user) {
  if (!user) return;
  user.stats = user.stats || {};
  user.stats.mintedCount = user.stats.mintedCount || 0;
  user.stats.purchaseCount = user.stats.purchaseCount || 0;
  user.stats.saleCount = user.stats.saleCount || 0;
  user.stats.botSaleCount = user.stats.botSaleCount || 0;
  user.stats.bestSale = user.stats.bestSale || 0;
  user.stats.bestNetWorth = user.stats.bestNetWorth || 0;
  user.stats.netWorth = user.stats.netWorth || round2(user.balance || 0);
  if (!Array.isArray(user.achievements)) {
    user.achievements = [];
  } else {
    user.achievements = user.achievements.map((achievement) => {
      if (typeof achievement === 'string') {
        const def = ACHIEVEMENTS.find((item) => item.id === achievement);
        return def
          ? { id: def.id, name: def.name, description: def.description, unlockedAt: Date.now() }
          : { id: achievement, name: achievement, description: '', unlockedAt: Date.now() };
      }
      return achievement;
    });
  }
}

function ensureDailyPrompt() {
  if (!store.dailyPrompt || typeof store.dailyPrompt !== 'object') {
    store.dailyPrompt = { text: selectPrompt(), updatedAt: Date.now() };
  }
  const elapsedHours = (Date.now() - (store.dailyPrompt.updatedAt || 0)) / 36e5;
  if (elapsedHours >= DAILY_PROMPT_ROTATION_HOURS) {
    store.dailyPrompt = { text: selectPrompt(), updatedAt: Date.now() };
  }
}

function createUser(name) {
  const id = uuid();
  store.users[id] = {
    id,
    name: name || generateRandomName(),
    balance: STARTING_BALANCE,
    startingBalance: STARTING_BALANCE,
    createdAt: Date.now(),
    lastSeen: Date.now(),
    isBot: false
  };
  ensureUserStats(store.users[id]);
  return id;
}

function serializeDrawing(drawing) {
  return {
    id: drawing.id,
    title: drawing.title,
    ownerId: drawing.ownerId,
    creatorId: drawing.creatorId,
    price: drawing.price,
    imageData: drawing.imageData,
    createdAt: drawing.createdAt,
    history: drawing.history
  };
}

function serializeUser(user) {
  if (!user) {
    return null;
  }
  ensureUserStats(user);
  return {
    id: user.id,
    name: user.name,
    balance: user.balance,
    isBot: Boolean(user.isBot),
    stats: { ...user.stats },
    achievements: user.achievements.map(serializeAchievement)
  };
}

function serializeAchievement(achievement) {
  return {
    id: achievement.id,
    name: achievement.name,
    description: achievement.description,
    unlockedAt: achievement.unlockedAt
  };
}

function serializeAchievementDefinition(definition) {
  return {
    id: definition.id,
    name: definition.name,
    description: definition.description
  };
}

function serializeEvent(event) {
  return {
    id: event.id,
    type: event.type,
    message: event.message,
    actorId: event.actorId,
    targetId: event.targetId,
    drawingId: event.drawingId,
    price: event.price,
    timestamp: event.timestamp
  };
}

function mapValues(obj, mapper) {
  const result = {};
  for (const key of Object.keys(obj)) {
    result[key] = mapper(obj[key]);
  }
  return result;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function sanitizeName(name) {
  if (!name || typeof name !== 'string') {
    return generateRandomName();
  }
  return name.trim().slice(0, 24) || generateRandomName();
}

function sanitizeTitle(title) {
  return title.trim().slice(0, 60);
}

function generateRandomName() {
  const animals = ['Shark', 'Tiger', 'Panther', 'Mantis', 'Otter', 'Falcon'];
  const adj = ['Neon', 'Lucky', 'Cosmic', 'Retro', 'Quantum', 'Mythic'];
  return `${adj[Math.floor(Math.random() * adj.length)]} ${animals[Math.floor(Math.random() * animals.length)]}`;
}

function isBot(userId) {
  return Boolean(store.users[userId]?.isBot);
}

function selectPrompt() {
  return PROMPTS[Math.floor(Math.random() * PROMPTS.length)];
}

function recordEvent(event) {
  const payload = {
    id: uuid(),
    timestamp: Date.now(),
    ...event
  };
  store.events.push(payload);
  if (store.events.length > MAX_EVENTS) {
    store.events.splice(0, store.events.length - MAX_EVENTS);
  }
  io.emit('activity_event', { event: serializeEvent(payload) });
}

function buildLeaderboard() {
  const entries = Object.values(store.users).map((user) => {
    const netWorth = refreshUserNetWorth(user.id);
    return {
      id: user.id,
      name: user.name,
      isBot: Boolean(user.isBot),
      balance: round2(user.balance),
      netWorth,
      stats: { mintedCount: user.stats.mintedCount, saleCount: user.stats.saleCount }
    };
  });

  entries.sort((a, b) => b.netWorth - a.netWorth || b.balance - a.balance);
  return entries.slice(0, LEADERBOARD_SIZE);
}

function broadcastLeaderboard() {
  io.emit('leaderboard_update', {
    leaderboard: buildLeaderboard()
  });
}

function refreshUserNetWorth(userId) {
  const user = store.users[userId];
  if (!user) {
    return 0;
  }
  ensureUserStats(user);
  const holdingsValue = store.drawings
    .filter((drawing) => drawing.ownerId === userId)
    .reduce((total, drawing) => total + Number(drawing.price || 0), 0);
  const netWorth = round2(Number(user.balance || 0) + holdingsValue);
  user.stats.netWorth = netWorth;
  if (netWorth > (user.stats.bestNetWorth || 0)) {
    user.stats.bestNetWorth = netWorth;
  }
  return netWorth;
}

function updateStatsAfterMint(userId) {
  const user = store.users[userId];
  if (!user) return;
  ensureUserStats(user);
  user.stats.mintedCount += 1;
}

function updateStatsAfterPurchase(userId) {
  const user = store.users[userId];
  if (!user) return;
  ensureUserStats(user);
  user.stats.purchaseCount += 1;
}

function updateStatsAfterSale(userId, price, buyerId) {
  const user = store.users[userId];
  if (!user) return;
  ensureUserStats(user);
  user.stats.saleCount += 1;
  if (isBot(buyerId)) {
    user.stats.botSaleCount += 1;
  }
  if (price > (user.stats.bestSale || 0)) {
    user.stats.bestSale = price;
  }
  refreshUserNetWorth(userId);
}

function awardAchievements(userId) {
  const user = store.users[userId];
  if (!user) return [];
  ensureUserStats(user);
  const unlocked = new Set(user.achievements.map((achievement) => achievement.id));
  const newlyUnlocked = [];

  ACHIEVEMENTS.forEach((achievement) => {
    if (unlocked.has(achievement.id)) {
      return;
    }
    if (achievement.condition(user.stats)) {
      const unlockedAchievement = {
        id: achievement.id,
        name: achievement.name,
        description: achievement.description,
        unlockedAt: Date.now()
      };
      user.achievements.push(unlockedAchievement);
      newlyUnlocked.push(unlockedAchievement);
      recordEvent({
        type: 'achievement',
        actorId: user.id,
        message: `${user.name} unlocked “${achievement.name}”.`
      });
    }
  });

  return newlyUnlocked;
}
