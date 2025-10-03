(() => {
  const fallbackPrompts = [
    'Draw a robot trying to win a baking show.',
    'Design a nightclub poster for a dancing llama.',
    'Illustrate the view from a rocket-powered skateboard.',
    'Create the logo for a band of time-traveling pirates.',
    'Sketch a vending machine that dispenses dreams.',
    'Paint an underwater city ruled by jellyfish aristocrats.',
    'Visualize an arcade cabinet possessed by disco spirits.',
    "Draw tomorrow's breakfast gadget of the year.",
    'Imagine a dragon who hoards vinyl records.',
    'Storyboard a meteor shower made of neon confetti.',
    'Capture the moment a cloud joins a circus troupe.',
    'Invent the official crest of the Galactic Pizza Syndicate.'
  ];

  const socket = io({ autoConnect: false });
  const state = {
    user: null,
    drawings: [],
    users: {},
    events: [],
    leaderboard: [],
    achievementCatalog: [],
    activeView: 'create',
    activeFilter: 'all',
    dailyPrompt: null,
    selectedAvatar: '🎨',
    selectedTheme: 'neon',
    playerName: ''
  };

  const canvas = document.getElementById('draw-canvas');
  if (!canvas) {
    return;
  }

  const ctx = canvas.getContext('2d');
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const brushSizeInput = document.getElementById('brush-size');
  const brushSizeReadout = document.getElementById('brush-size-readout');
  const palette = document.getElementById('color-palette');
  const customColorInput = document.getElementById('custom-color');
  const clearButton = document.getElementById('clear-canvas');
  const undoButton = document.getElementById('undo-button');
  const redoButton = document.getElementById('redo-button');
  const fillBackgroundButton = document.getElementById('fill-background');
  const backgroundColorInput = document.getElementById('background-color');
  const downloadButton = document.getElementById('download-drawing');
  const brushToolButton = document.getElementById('brush-tool');
  const eraserToggle = document.getElementById('eraser-toggle');
  const rainbowToggle = document.getElementById('rainbow-toggle');
  const fillToolButton = document.getElementById('fill-tool');
  const lineToolButton = document.getElementById('line-tool');
  const circleToolButton = document.getElementById('circle-tool');
  const rectangleToolButton = document.getElementById('rectangle-tool');
  
  // Welcome modal elements
  const welcomeModal = document.getElementById('welcome-modal');
  const welcomeNameInput = document.getElementById('welcome-name-input');
  const startCreatingBtn = document.getElementById('start-creating-btn');
  const avatarGrid = document.getElementById('avatar-grid');
  const themeGrid = document.getElementById('theme-grid');
  const playerAvatarEl = document.getElementById('player-avatar');
  const particlesContainer = document.getElementById('particles-container');
  const toastContainer = document.getElementById('toast-container');
  const mintButton = document.getElementById('mint-button');
  const titleInput = document.getElementById('drawing-title');
  const priceInput = document.getElementById('drawing-price');
  const statusEl = document.getElementById('mint-status');
  const drawingsGrid = document.getElementById('drawings-grid');
  const emptyStateEl = document.getElementById('empty-state');
  const marketTabs = document.getElementById('market-tabs');
  const viewTabs = document.getElementById('view-tabs');
  const viewPanels = document.querySelectorAll('[data-view-panel]');
  const playerNameEl = document.getElementById('player-name');
  const playerBalanceEl = document.getElementById('player-balance');
  const promptButton = document.getElementById('prompt-button');
  const promptText = document.getElementById('prompt-text');
  const statMintedEl = document.getElementById('stat-minted');
  const statOwnedEl = document.getElementById('stat-owned');
  const statBotsEl = document.getElementById('stat-bots');
  const statPortfolioEl = document.getElementById('stat-portfolio');
  const statLegendaryEl = document.getElementById('stat-legendary');
  const activityFeedEl = document.getElementById('activity-feed');
  const leaderboardListEl = document.getElementById('leaderboard-list');
  const achievementsListCreate = document.getElementById('achievements-list-create');
  const achievementsListMarket = document.getElementById('achievements-list-market');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const undoStack = [];
  const redoStack = [];
  const MAX_HISTORY = 25;
  let isDrawing = false;
  let brushColor = '#000000';
  let backgroundColor = backgroundColorInput?.value || '#ffffff';
  let currentTool = 'brush';
  let rainbowMode = false;
  let rainbowHue = Math.floor(Math.random() * 360);
  let statusTimeout = null;
  let lastPrompt = null;
  let shapeStartPos = null;
  let shapePreview = null;

  const rainbowStep = () => {
    rainbowHue = (rainbowHue + 5) % 360;
    return `hsl(${rainbowHue}, 90%, 60%)`;
  };

  function setStatus(message, isError = false, durationMs) {
    if (!statusEl) return;
    if (statusTimeout) {
      clearTimeout(statusTimeout);
      statusTimeout = null;
    }
    statusEl.textContent = message || '';
    statusEl.classList.toggle('status-error', Boolean(isError && message));
    if (message && durationMs) {
      statusTimeout = window.setTimeout(() => setStatus(''), durationMs);
    }
  }

  function setActiveView(view) {
    state.activeView = view;
    if (viewTabs) {
      [...viewTabs.querySelectorAll('button')].forEach((btn) => {
        const isActive = btn.dataset.view === view;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', String(isActive));
      });
    }
    viewPanels.forEach((panel) => {
      const isActive = panel.dataset.viewPanel === view;
      panel.classList.toggle('active', isActive);
      panel.classList.toggle('hidden', !isActive);
    });
    if (view === 'market') {
      renderActivityFeed();
      renderLeaderboard();
      renderAchievements();
    }
  }

  function setActiveTab(filter) {
    if (!marketTabs) return;
    [...marketTabs.querySelectorAll('button')].forEach((btn) => {
      const isActive = btn.dataset.filter === filter;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });
  }

  function setTool(tool) {
    currentTool = tool;
    if (brushToolButton) {
      const isBrush = tool === 'brush';
      brushToolButton.classList.toggle('active', isBrush);
      brushToolButton.setAttribute('aria-pressed', String(isBrush));
    }
    if (eraserToggle) {
      const isEraser = tool === 'eraser';
      eraserToggle.classList.toggle('active', isEraser);
      eraserToggle.setAttribute('aria-pressed', String(isEraser));
      if (isEraser) {
        toggleRainbowMode(false);
      }
    }
    if (fillToolButton) {
      const isFill = tool === 'fill';
      fillToolButton.classList.toggle('active', isFill);
      fillToolButton.setAttribute('aria-pressed', String(isFill));
    }
    if (lineToolButton) {
      const isLine = tool === 'line';
      lineToolButton.classList.toggle('active', isLine);
      lineToolButton.setAttribute('aria-pressed', String(isLine));
    }
    if (circleToolButton) {
      const isCircle = tool === 'circle';
      circleToolButton.classList.toggle('active', isCircle);
      circleToolButton.setAttribute('aria-pressed', String(isCircle));
    }
    if (rectangleToolButton) {
      const isRectangle = tool === 'rectangle';
      rectangleToolButton.classList.toggle('active', isRectangle);
      rectangleToolButton.setAttribute('aria-pressed', String(isRectangle));
    }
    updateRainbowToggle();
  }

  function updateRainbowToggle() {
    if (!rainbowToggle) return;
    const active = rainbowMode && currentTool === 'brush';
    rainbowToggle.classList.toggle('active', active);
    rainbowToggle.setAttribute('aria-pressed', String(active));
  }

  function toggleRainbowMode(force) {
    const nextValue = typeof force === 'boolean' ? force : !rainbowMode;
    rainbowMode = nextValue;
    if (rainbowMode && currentTool !== 'brush') {
      setTool('brush');
    }
    if (!rainbowMode) {
      rainbowHue = Math.floor(Math.random() * 360);
    }
    updateRainbowToggle();
  }

  function updatePaletteSelection(color) {
    if (!palette) return;
    const normalized = color.toLowerCase();
    [...palette.querySelectorAll('button[data-color]')].forEach((btn) => {
      const isActive = btn.dataset.color?.toLowerCase() === normalized;
      btn.classList.toggle('active', isActive);
    });
  }

  function setBrushColor(color, { quiet = false } = {}) {
    if (!color) return;
    brushColor = color.toLowerCase();
    updatePaletteSelection(brushColor);
    if (customColorInput && customColorInput.value.toLowerCase() !== brushColor) {
      customColorInput.value = brushColor;
    }
    setTool('brush');
    toggleRainbowMode(false);
    if (!quiet) {
      setStatus('Brush color updated.', false, 1400);
    }
  }

  function updateBrushSizeReadout() {
    if (brushSizeReadout && brushSizeInput) {
      brushSizeReadout.textContent = `${brushSizeInput.value}px`;
    }
  }

  function pushUndoSnapshot() {
    try {
      const snapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
      undoStack.push(snapshot);
      if (undoStack.length > MAX_HISTORY) {
        undoStack.shift();
      }
      redoStack.length = 0;
      updateHistoryButtons();
    } catch (err) {
      console.warn('Unable to capture undo snapshot', err);
    }
  }

  function updateHistoryButtons() {
    if (undoButton) {
      undoButton.disabled = undoStack.length === 0;
    }
    if (redoButton) {
      redoButton.disabled = redoStack.length === 0;
    }
  }

  function rgbToHex(r, g, b) {
    const component = (value) => value.toString(16).padStart(2, '0');
    return `#${component(r)}${component(g)}${component(b)}`;
  }

  function syncBackgroundControls(color) {
    backgroundColor = color.toLowerCase();
    if (backgroundColorInput && backgroundColorInput.value.toLowerCase() !== backgroundColor) {
      backgroundColorInput.value = backgroundColor;
    }
  }

  function syncBackgroundFromCanvas() {
    try {
      const data = ctx.getImageData(0, 0, 1, 1).data;
      const hex = rgbToHex(data[0], data[1], data[2]);
      syncBackgroundControls(hex);
    } catch (err) {
      console.warn('Unable to sync background color', err);
    }
  }

  function handleUndo() {
    if (!undoStack.length) return;
    try {
      const snapshot = undoStack.pop();
      const current = ctx.getImageData(0, 0, canvas.width, canvas.height);
      redoStack.push(current);
      if (redoStack.length > MAX_HISTORY) {
        redoStack.shift();
      }
      ctx.putImageData(snapshot, 0, 0);
      syncBackgroundFromCanvas();
      updateHistoryButtons();
      setStatus('Undo! Time rewound.', false, 1400);
    } catch (err) {
      console.error('Undo failed', err);
    }
  }

  function handleRedo() {
    if (!redoStack.length) return;
    try {
      const snapshot = redoStack.pop();
      const current = ctx.getImageData(0, 0, canvas.width, canvas.height);
      undoStack.push(current);
      if (undoStack.length > MAX_HISTORY) {
        undoStack.shift();
      }
      ctx.putImageData(snapshot, 0, 0);
      syncBackgroundFromCanvas();
      updateHistoryButtons();
      setStatus('Redo! Future restored.', false, 1400);
    } catch (err) {
      console.error('Redo failed', err);
    }
  }

  function resetCanvas() {
    ctx.save();
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
  }

  function getCanvasPos(event) {
    const rect = canvas.getBoundingClientRect();
    const pointer = event.touches?.[0] || event;
    return {
      x: (pointer.clientX - rect.left) * (canvas.width / rect.width),
      y: (pointer.clientY - rect.top) * (canvas.height / rect.height)
    };
  }

  function getStrokeColor() {
    if (currentTool === 'eraser') {
      return backgroundColor;
    }
    if (rainbowMode) {
      return rainbowStep();
    }
    return brushColor;
  }

  function startDrawing(event) {
    const pos = getCanvasPos(event);
    
    // Handle fill bucket tool
    if (currentTool === 'fill') {
      pushUndoSnapshot();
      floodFill(Math.floor(pos.x), Math.floor(pos.y), getStrokeColor());
      updateHistoryButtons();
      event.preventDefault();
      return;
    }
    
    // Handle shape tools
    if (['line', 'circle', 'rectangle'].includes(currentTool)) {
      pushUndoSnapshot();
      shapeStartPos = pos;
      shapePreview = ctx.getImageData(0, 0, canvas.width, canvas.height);
      isDrawing = true;
      event.preventDefault();
      return;
    }
    
    // Handle brush and eraser
    pushUndoSnapshot();
    isDrawing = true;
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.lineWidth = Number(brushSizeInput?.value || 8);
    ctx.strokeStyle = getStrokeColor();
    event.preventDefault();
  }

  function draw(event) {
    if (!isDrawing) return;
    const pos = getCanvasPos(event);
    
    // Handle shape drawing with preview
    if (['line', 'circle', 'rectangle'].includes(currentTool) && shapeStartPos && shapePreview) {
      ctx.putImageData(shapePreview, 0, 0);
      ctx.lineWidth = Number(brushSizeInput?.value || 8);
      ctx.strokeStyle = getStrokeColor();
      
      if (currentTool === 'line') {
        ctx.beginPath();
        ctx.moveTo(shapeStartPos.x, shapeStartPos.y);
        ctx.lineTo(pos.x, pos.y);
        ctx.stroke();
      } else if (currentTool === 'circle') {
        const radius = Math.sqrt(Math.pow(pos.x - shapeStartPos.x, 2) + Math.pow(pos.y - shapeStartPos.y, 2));
        ctx.beginPath();
        ctx.arc(shapeStartPos.x, shapeStartPos.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      } else if (currentTool === 'rectangle') {
        ctx.beginPath();
        ctx.rect(shapeStartPos.x, shapeStartPos.y, pos.x - shapeStartPos.x, pos.y - shapeStartPos.y);
        ctx.stroke();
      }
      event.preventDefault();
      return;
    }
    
    // Handle brush and eraser
    ctx.lineWidth = Number(brushSizeInput?.value || 8);
    ctx.strokeStyle = getStrokeColor();
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    event.preventDefault();
  }

  function stopDrawing() {
    if (!isDrawing) return;
    isDrawing = false;
    shapeStartPos = null;
    shapePreview = null;
    ctx.closePath();
    updateHistoryButtons();
  }
  
  function floodFill(startX, startY, fillColor) {
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = imageData.data;
    const startPos = (startY * canvas.width + startX) * 4;
    const startR = pixels[startPos];
    const startG = pixels[startPos + 1];
    const startB = pixels[startPos + 2];
    const startA = pixels[startPos + 3];
    
    // Convert fill color to RGB
    const tempCanvas = document.createElement('canvas');
    const tempCtx = tempCanvas.getContext('2d');
    tempCtx.fillStyle = fillColor;
    tempCtx.fillRect(0, 0, 1, 1);
    const fillData = tempCtx.getImageData(0, 0, 1, 1).data;
    const fillR = fillData[0];
    const fillG = fillData[1];
    const fillB = fillData[2];
    
    if (startR === fillR && startG === fillG && startB === fillB) {
      return; // Same color, no need to fill
    }
    
    const stack = [[startX, startY]];
    const visited = new Set();
    
    while (stack.length > 0) {
      const [x, y] = stack.pop();
      const key = `${x},${y}`;
      
      if (visited.has(key) || x < 0 || x >= canvas.width || y < 0 || y >= canvas.height) {
        continue;
      }
      
      visited.add(key);
      const pos = (y * canvas.width + x) * 4;
      
      if (pixels[pos] === startR && pixels[pos + 1] === startG && 
          pixels[pos + 2] === startB && pixels[pos + 3] === startA) {
        pixels[pos] = fillR;
        pixels[pos + 1] = fillG;
        pixels[pos + 2] = fillB;
        pixels[pos + 3] = 255;
        
        if (visited.size < 50000) { // Limit to prevent browser freeze
          stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
        }
      }
    }
    
    ctx.putImageData(imageData, 0, 0);
  }

  function formatCurrency(amount) {
    const value = Number(amount || 0);
    return `$${value.toFixed(2)}`;
  }

  function formatRelativeTime(timestamp) {
    if (!timestamp) return '';
    const diff = Date.now() - timestamp;
    const minutes = Math.floor(diff / 60000);
    if (minutes < 1) {
      return 'Just now';
    }
    if (minutes < 60) {
      return `${minutes} min${minutes === 1 ? '' : 's'} ago`;
    }
    const hours = Math.floor(minutes / 60);
    if (hours < 24) {
      return `${hours} hour${hours === 1 ? '' : 's'} ago`;
    }
    const days = Math.floor(hours / 24);
    return `${days} day${days === 1 ? '' : 's'} ago`;
  }

  function formatFeedTime(timestamp) {
    if (!timestamp) return '';
    const diff = Date.now() - timestamp;
    if (diff < 60000) return 'just now';
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    const date = new Date(timestamp);
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function updatePlayerInfo() {
    if (!playerNameEl || !playerBalanceEl) return;
    if (!state.user) {
      playerNameEl.textContent = 'Connecting…';
      playerBalanceEl.textContent = '';
      return;
    }
    playerNameEl.textContent = `${state.user.name}${state.user.isBot ? ' 🤖' : ''}`;
    playerBalanceEl.textContent = formatCurrency(state.user.balance);
    
    if (playerAvatarEl && state.selectedAvatar) {
      playerAvatarEl.textContent = state.selectedAvatar;
    }
  }

  function showToast(message, type = 'success', title = '') {
    if (!toastContainer) return;
    
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    const icons = {
      success: '✅',
      error: '❌',
      achievement: '🏆',
      info: '💡'
    };
    
    const iconSpan = document.createElement('span');
    iconSpan.className = 'toast-icon';
    iconSpan.textContent = icons[type] || '✨';
    toast.appendChild(iconSpan);
    
    const content = document.createElement('div');
    content.className = 'toast-content';
    
    if (title) {
      const titleDiv = document.createElement('div');
      titleDiv.className = 'toast-title';
      titleDiv.textContent = title;
      content.appendChild(titleDiv);
    }
    
    const messageDiv = document.createElement('div');
    messageDiv.className = 'toast-message';
    messageDiv.textContent = message;
    content.appendChild(messageDiv);
    
    toast.appendChild(content);
    toastContainer.appendChild(toast);
    
    playSound(type === 'achievement' ? 'achievement' : type === 'error' ? 'error' : 'success');
    
    setTimeout(() => {
      toast.style.animation = 'fadeOut 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  function createParticles(x, y, emoji = '✨', count = 8) {
    if (!particlesContainer) return;
    
    for (let i = 0; i < count; i++) {
      const particle = document.createElement('div');
      particle.className = 'particle';
      particle.textContent = emoji;
      particle.style.left = `${x}px`;
      particle.style.top = `${y}px`;
      particle.style.animationDelay = `${i * 0.05}s`;
      particlesContainer.appendChild(particle);
      
      setTimeout(() => particle.remove(), 2000);
    }
  }

  function playSound(type) {
    try {
      const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const oscillator = audioCtx.createOscillator();
      const gainNode = audioCtx.createGain();
      
      oscillator.connect(gainNode);
      gainNode.connect(audioCtx.destination);
      
      gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);
      
      if (type === 'achievement') {
        oscillator.frequency.setValueAtTime(523.25, audioCtx.currentTime);
        oscillator.frequency.setValueAtTime(659.25, audioCtx.currentTime + 0.1);
        oscillator.frequency.setValueAtTime(783.99, audioCtx.currentTime + 0.2);
      } else if (type === 'success') {
        oscillator.frequency.setValueAtTime(523.25, audioCtx.currentTime);
        oscillator.frequency.setValueAtTime(659.25, audioCtx.currentTime + 0.1);
      } else if (type === 'error') {
        oscillator.frequency.setValueAtTime(300, audioCtx.currentTime);
        oscillator.frequency.setValueAtTime(200, audioCtx.currentTime + 0.1);
      }
      
      oscillator.start(audioCtx.currentTime);
      oscillator.stop(audioCtx.currentTime + 0.3);
    } catch (err) {
      // Audio not supported or blocked
    }
  }

  function renderStats() {
    updatePlayerInfo();
    if (!state.user) {
      if (statMintedEl) statMintedEl.textContent = '—';
      if (statOwnedEl) statOwnedEl.textContent = '—';
      if (statBotsEl) statBotsEl.textContent = '—';
      if (statPortfolioEl) statPortfolioEl.textContent = '—';
      if (statLegendaryEl) statLegendaryEl.textContent = 'Awaiting glory';
      return;
    }

    const stats = state.user.stats || {};
    const mintedCount = stats.mintedCount ?? state.drawings.filter((d) => d.creatorId === state.user.id).length;
    const ownedDrawings = state.drawings.filter((d) => d.ownerId === state.user.id);
    const botsHolding = state.drawings.filter((d) => d.creatorId === state.user.id && state.users[d.ownerId]?.isBot).length;
    const ownedValue = ownedDrawings.reduce((sum, drawing) => sum + Number(drawing.price || 0), 0);
    const netWorth = stats.netWorth != null ? stats.netWorth : Number(state.user.balance || 0) + ownedValue;

    if (statMintedEl) statMintedEl.textContent = String(mintedCount);
    if (statOwnedEl) statOwnedEl.textContent = String(ownedDrawings.length);
    if (statBotsEl) statBotsEl.textContent = String(botsHolding);
    if (statPortfolioEl) {
      statPortfolioEl.textContent = formatCurrency(netWorth);
    }
    if (statLegendaryEl) {
      const bestSale = stats.bestSale || 0;
      statLegendaryEl.textContent = bestSale > 0 ? formatCurrency(bestSale) : 'Awaiting glory';
    }
  }

  function renderActivityFeed() {
    if (!activityFeedEl) return;
    activityFeedEl.innerHTML = '';
    if (!state.events.length) {
      const li = document.createElement('li');
      li.className = 'feed-empty';
      li.textContent = 'The gallery is quiet. Mint something to wake it up!';
      activityFeedEl.appendChild(li);
      return;
    }
    const events = [...state.events].sort((a, b) => b.timestamp - a.timestamp).slice(0, 40);
    events.forEach((event) => {
      const li = document.createElement('li');
      const time = document.createElement('time');
      time.dateTime = new Date(event.timestamp).toISOString();
      time.textContent = formatFeedTime(event.timestamp);
      const message = document.createElement('div');
      message.textContent = event.message;
      li.appendChild(time);
      li.appendChild(message);
      activityFeedEl.appendChild(li);
    });
  }

  function renderLeaderboard() {
    if (!leaderboardListEl) return;
    leaderboardListEl.innerHTML = '';
    if (!state.leaderboard.length) {
      const li = document.createElement('li');
      li.textContent = 'Leaderboard warming up…';
      li.style.justifyContent = 'center';
      leaderboardListEl.appendChild(li);
      return;
    }
    state.leaderboard.forEach((entry, index) => {
      const li = document.createElement('li');
      const nameSpan = document.createElement('strong');
      nameSpan.textContent = `${index + 1}. ${entry.name}${entry.isBot ? ' 🤖' : ''}`;
      const netSpan = document.createElement('span');
      netSpan.textContent = `${formatCurrency(entry.netWorth)} net`;
      li.appendChild(nameSpan);
      li.appendChild(netSpan);
      leaderboardListEl.appendChild(li);
    });
  }

  function renderAchievements() {
    const targets = [achievementsListCreate, achievementsListMarket].filter(Boolean);
    if (!targets.length) return;

    const unlockedMap = new Map((state.user?.achievements || []).map((achievement) => [achievement.id, achievement]));
    const catalog = state.achievementCatalog.length ? state.achievementCatalog : (state.user?.achievements || []).map((achievement) => ({
      id: achievement.id,
      name: achievement.name,
      description: achievement.description
    }));

    const merged = catalog.map((definition) => {
      const unlocked = unlockedMap.get(definition.id);
      return {
        id: definition.id,
        name: definition.name,
        description: definition.description,
        unlockedAt: unlocked?.unlockedAt || null,
        isUnlocked: Boolean(unlocked)
      };
    });

    merged.sort((a, b) => {
      if (a.isUnlocked && !b.isUnlocked) return -1;
      if (!a.isUnlocked && b.isUnlocked) return 1;
      if (a.isUnlocked && b.isUnlocked) {
        return (b.unlockedAt || 0) - (a.unlockedAt || 0);
      }
      return a.name.localeCompare(b.name);
    });

    targets.forEach((listEl) => {
      listEl.innerHTML = '';
      if (!merged.length) {
        const li = document.createElement('li');
        li.className = 'achievement locked';
        const title = document.createElement('span');
        title.className = 'achievement-title';
        title.textContent = 'No achievements yet';
        const subtitle = document.createElement('span');
        subtitle.className = 'achievement-subtitle';
        subtitle.textContent = 'Mint, sell, and collect art to start unlocking badges.';
        li.appendChild(title);
        li.appendChild(subtitle);
        listEl.appendChild(li);
        return;
      }

      merged.forEach((achievement) => {
        const li = document.createElement('li');
        li.className = `achievement ${achievement.isUnlocked ? 'unlocked' : 'locked'}`;
        const title = document.createElement('span');
        title.className = 'achievement-title';
        title.textContent = achievement.name;
        const subtitle = document.createElement('span');
        subtitle.className = 'achievement-subtitle';
        subtitle.textContent = achievement.description;
        li.appendChild(title);
        li.appendChild(subtitle);
        if (achievement.isUnlocked && achievement.unlockedAt) {
          const time = document.createElement('time');
          time.dateTime = new Date(achievement.unlockedAt).toISOString();
          time.textContent = `Unlocked ${formatRelativeTime(achievement.unlockedAt)}`;
          li.appendChild(time);
        }
        listEl.appendChild(li);
      });
    });
  }

  function renderDrawings() {
    drawingsGrid.innerHTML = '';

    let visible = [...state.drawings];
    if (state.activeFilter === 'owned') {
      visible = state.user ? visible.filter((d) => d.ownerId === state.user.id) : [];
    } else if (state.activeFilter === 'trending') {
      // Show drawings with most trades/history
      visible.sort((a, b) => (b.history?.length || 0) - (a.history?.length || 0));
      visible = visible.slice(0, 30);
    } else if (state.activeFilter === 'recent') {
      // Show most recently created
      visible.sort((a, b) => b.createdAt - a.createdAt);
      visible = visible.slice(0, 30);
      return;
    }

    visible.sort((a, b) => b.createdAt - a.createdAt);

    if (!visible.length) {
      const message = state.activeFilter === 'owned'
        ? state.user ? 'You have not collected any pieces yet. Scoop one from a bot or mint more art!' : 'Connect to start building your collection.'
        : 'No art on the floor yet. Mint something wild and set the price!';
      emptyStateEl.textContent = message;
      emptyStateEl.classList.remove('hidden');
      renderStats();
      return;
    }

    emptyStateEl.classList.add('hidden');

    visible.forEach((drawing) => {
      const owner = state.users[drawing.ownerId];
      const creator = state.users[drawing.creatorId];

      const card = document.createElement('article');
      card.className = 'drawing-card';
      if (state.user && drawing.ownerId === state.user.id) {
        card.classList.add('owned-by-user');
      } else if (owner?.isBot) {
        card.classList.add('bot-owned');
      }

      const img = document.createElement('img');
      img.src = drawing.imageData;
      img.alt = drawing.title;
      card.appendChild(img);

      const meta = document.createElement('div');
      meta.className = 'drawing-meta';
      const title = document.createElement('h3');
      title.textContent = drawing.title;
      const ownerSpan = document.createElement('span');
      ownerSpan.textContent = owner ? `Owner: ${owner.name}${owner.isBot ? ' 🤖' : ''}` : 'Owner: Unknown';
      const price = document.createElement('span');
      price.textContent = `Price: ${formatCurrency(drawing.price)}`;
      meta.appendChild(title);
      meta.appendChild(ownerSpan);
      meta.appendChild(price);

      const badgeRow = document.createElement('div');
      badgeRow.className = 'badge-row';
      if (state.user && drawing.ownerId === state.user.id) {
        badgeRow.appendChild(createBadge('You Own It', 'me'));
      }
      if (owner?.isBot) {
        badgeRow.appendChild(createBadge('Bot Vault', 'bot'));
      }
      if (state.user && drawing.creatorId === state.user.id) {
        badgeRow.appendChild(createBadge('Your Art', 'creator'));
      } else if (creator && creator.id !== drawing.ownerId) {
        badgeRow.appendChild(createBadge(`By ${creator.name}`, 'creator'));
      }
      if (badgeRow.children.length) {
        meta.appendChild(badgeRow);
      }

      card.appendChild(meta);

      const footer = document.createElement('div');
      footer.className = 'card-footer';
      const minted = document.createElement('span');
      minted.textContent = formatRelativeTime(drawing.createdAt);
      const flips = Math.max(0, (drawing.history?.length || 1) - 1);
      const flipsSpan = document.createElement('span');
      flipsSpan.textContent = flips > 0 ? `${flips} trade${flips === 1 ? '' : 's'} so far` : 'Fresh on the floor';
      footer.appendChild(minted);
      footer.appendChild(flipsSpan);
      card.appendChild(footer);

      const actions = document.createElement('div');
      actions.className = 'card-actions';

      if (state.user) {
        if (drawing.ownerId === state.user.id) {
          const repriceBtn = document.createElement('button');
          repriceBtn.className = 'reprice';
          repriceBtn.textContent = 'Update Price';
          repriceBtn.addEventListener('click', () => {
            const newPrice = prompt('Set a new price in dollars', drawing.price);
            const parsed = Number(newPrice);
            if (!newPrice || Number.isNaN(parsed) || parsed <= 0) {
              setStatus('Enter a positive price to re-list.', true);
              return;
            }
            socket.emit('update_price', { drawingId: drawing.id, price: parsed }, (res) => {
              if (res?.error) {
                setStatus(res.error, true);
              } else {
                setStatus('Price updated.', false, 1500);
              }
            });
          });
          actions.appendChild(repriceBtn);
        } else {
          const buyBtn = document.createElement('button');
          buyBtn.className = 'buy';
          const cannotAfford = Number(state.user.balance || 0) < Number(drawing.price || 0);
          buyBtn.textContent = cannotAfford ? 'Too pricey' : `Buy for ${formatCurrency(drawing.price)}`;
          if (cannotAfford) {
            buyBtn.classList.add('disabled');
          }
          buyBtn.addEventListener('click', () => {
            if (cannotAfford) {
              setStatus("You don't have enough cash yet.", true, 2000);
              return;
            }
            socket.emit('buy_drawing', { drawingId: drawing.id }, (res) => {
              if (res?.error) {
                setStatus(res.error, true);
                showToast(res.error, 'error', 'Purchase Failed');
              } else {
                setStatus('Purchase complete. Enjoy your new art!', false, 1800);
                showToast(`You now own "${drawing.title}"!`, 'success', '🎉 Purchased!');
                createParticles(window.innerWidth / 2, window.innerHeight / 2, '💰', 10);
                playSound('success');
              }
            });
          });
          actions.appendChild(buyBtn);
        }
      }

      card.appendChild(actions);
      drawingsGrid.appendChild(card);
    });

    renderStats();
  }

  function createBadge(label, type) {
    const badge = document.createElement('span');
    badge.className = `badge ${type || ''}`.trim();
    badge.textContent = label;
    return badge;
  }

  function updateDrawingInState(updated) {
    const index = state.drawings.findIndex((d) => d.id === updated.id);
    if (index >= 0) {
      state.drawings[index] = updated;
    } else {
      state.drawings.push(updated);
    }
  }

  function restoreSession() {
    const storedId = localStorage.getItem('mdd_user_id');
    const storedName = localStorage.getItem('mdd_user_name');
    const storedAvatar = localStorage.getItem('mdd_avatar');
    const storedTheme = localStorage.getItem('mdd_theme');

    // Always restore avatar and theme if they exist
    if (storedAvatar) {
      state.selectedAvatar = storedAvatar;
      if (playerAvatarEl) {
        playerAvatarEl.textContent = storedAvatar;
      }
    }
    if (storedTheme) {
      state.selectedTheme = storedTheme;
      document.documentElement.setAttribute('data-theme', storedTheme);
    }

    // Only show welcome modal if NO stored name
    if (!storedName) {
      if (welcomeModal) {
        welcomeModal.classList.add('active');
      }
      return;
    }

    // User exists - hide modal and connect
    if (welcomeModal) {
      welcomeModal.classList.remove('active');
    }
    
    state.playerName = storedName;
    socket.connect();
    socket.emit('join', { name: storedName, existingId: storedId });
  }

  function requestPrompt(preferServer = true) {
    if (preferServer && socket.connected) {
      socket.emit('prompt:request', null, (res) => {
        if (res?.prompt) {
          applyPrompt(res.prompt);
        } else {
          applyPrompt(pickFallbackPrompt());
        }
      });
    } else {
      applyPrompt(pickFallbackPrompt());
    }
  }

  function pickFallbackPrompt() {
    let prompt = fallbackPrompts[Math.floor(Math.random() * fallbackPrompts.length)];
    if (fallbackPrompts.length > 1) {
      while (prompt === lastPrompt) {
        prompt = fallbackPrompts[Math.floor(Math.random() * fallbackPrompts.length)];
      }
    }
    return prompt;
  }

  function applyPrompt(prompt) {
    lastPrompt = prompt;
    state.dailyPrompt = prompt;
    if (promptText) {
      promptText.textContent = prompt;
    }
  }

  // Welcome modal event listeners
  if (avatarGrid) {
    avatarGrid.addEventListener('click', (event) => {
      const btn = event.target.closest('.avatar-option');
      if (!btn) return;
      
      avatarGrid.querySelectorAll('.avatar-option').forEach(el => el.classList.remove('active'));
      btn.classList.add('active');
      state.selectedAvatar = btn.dataset.avatar;
      playSound('success');
    });
  }

  if (themeGrid) {
    themeGrid.addEventListener('click', (event) => {
      const btn = event.target.closest('.theme-option');
      if (!btn) return;
      
      themeGrid.querySelectorAll('.theme-option').forEach(el => el.classList.remove('active'));
      btn.classList.add('active');
      state.selectedTheme = btn.dataset.theme;
      document.documentElement.setAttribute('data-theme', btn.dataset.theme);
      playSound('success');
    });
  }

  if (startCreatingBtn && welcomeNameInput) {
    startCreatingBtn.addEventListener('click', () => {
      const name = welcomeNameInput.value.trim();
      const finalName = name || `Guest ${Math.floor(Math.random() * 9999)}`;
      
      state.playerName = finalName.slice(0, 24);
      localStorage.setItem('mdd_user_name', state.playerName);
      localStorage.setItem('mdd_avatar', state.selectedAvatar);
      localStorage.setItem('mdd_theme', state.selectedTheme);
      
      if (welcomeModal) {
        welcomeModal.classList.remove('active');
      }
      
      socket.connect();
      socket.emit('join', { name: state.playerName, existingId: localStorage.getItem('mdd_user_id') });
      
      createParticles(window.innerWidth / 2, window.innerHeight / 2, '🎉', 15);
      showToast(`Welcome, ${state.playerName}!`, 'success', 'Let\'s Create!');
    });

    welcomeNameInput.addEventListener('keypress', (event) => {
      if (event.key === 'Enter') {
        startCreatingBtn.click();
      }
    });
  }

  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    startDrawing(event);
  });
  canvas.addEventListener('pointermove', draw);
  canvas.addEventListener('pointerup', stopDrawing);
  canvas.addEventListener('pointercancel', stopDrawing);
  canvas.addEventListener('pointerleave', stopDrawing);

  if (palette) {
    palette.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-color]');
      if (!btn) return;
      const color = btn.dataset.color;
      if (!color) return;
      setBrushColor(color);
    });
  }

  if (customColorInput) {
    customColorInput.addEventListener('input', (event) => {
      setBrushColor(event.target.value, { quiet: true });
      setStatus('Custom color armed.', false, 1400);
    });
  }

  if (brushSizeInput) {
    brushSizeInput.addEventListener('input', () => {
      updateBrushSizeReadout();
      setStatus(`Brush size: ${brushSizeInput.value}px`, false, 1300);
    });
  }

  if (clearButton) {
    clearButton.addEventListener('click', () => {
      pushUndoSnapshot();
      resetCanvas();
      setStatus('Fresh canvas ready.', false, 1600);
      updateHistoryButtons();
    });
  }

  if (fillBackgroundButton) {
    fillBackgroundButton.addEventListener('click', () => {
      const color = backgroundColorInput?.value || '#ffffff';
      pushUndoSnapshot();
      syncBackgroundControls(color);
      resetCanvas();
      setStatus('New background color applied.', false, 1800);
      updateHistoryButtons();
    });
  }

  if (backgroundColorInput) {
    backgroundColorInput.addEventListener('input', (event) => {
      syncBackgroundControls(event.target.value);
      setStatus('Pick a background and press Paint Background to apply.', false, 2200);
    });
  }

  if (downloadButton) {
    downloadButton.addEventListener('click', () => {
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `million-dollar-drawing-${Date.now()}.png`;
      link.click();
      setStatus('PNG downloaded to your device.', false, 2000);
    });
  }

  if (undoButton) {
    undoButton.addEventListener('click', handleUndo);
  }

  if (redoButton) {
    redoButton.addEventListener('click', handleRedo);
  }

  if (brushToolButton) {
    brushToolButton.addEventListener('click', () => {
      setTool('brush');
      setStatus('Brush selected.', false, 1300);
    });
  }

  if (eraserToggle) {
    eraserToggle.addEventListener('click', () => {
      const nextTool = currentTool === 'eraser' ? 'brush' : 'eraser';
      setTool(nextTool);
      setStatus(nextTool === 'eraser' ? 'Eraser ready.' : 'Back to inking.', false, 1300);
    });
  }

  if (rainbowToggle) {
    rainbowToggle.addEventListener('click', () => {
      const enabling = !(rainbowMode && currentTool === 'brush');
      toggleRainbowMode(enabling);
      setStatus(enabling ? 'Rainbow ink activated!' : 'Rainbow ink off.', false, 1500);
    });
  }

  if (fillToolButton) {
    fillToolButton.addEventListener('click', () => {
      setTool('fill');
      showToast('Click on the canvas to fill with color', 'info');
    });
  }

  if (lineToolButton) {
    lineToolButton.addEventListener('click', () => {
      setTool('line');
      showToast('Draw lines by clicking and dragging', 'info');
    });
  }

  if (circleToolButton) {
    circleToolButton.addEventListener('click', () => {
      setTool('circle');
      showToast('Draw circles by clicking and dragging', 'info');
    });
  }

  if (rectangleToolButton) {
    rectangleToolButton.addEventListener('click', () => {
      setTool('rectangle');
      showToast('Draw rectangles by clicking and dragging', 'info');
    });
  }

  if (promptButton) {
    promptButton.addEventListener('click', () => {
      requestPrompt(true);
      setStatus('New inspiration unlocked!', false, 1600);
    });
  }

  if (viewTabs) {
    viewTabs.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-view]');
      if (!btn) return;
      const view = btn.dataset.view;
      if (view && view !== state.activeView) {
        setActiveView(view);
      }
    });
  }

  if (marketTabs) {
    marketTabs.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-filter]');
      if (!btn) return;
      const filter = btn.dataset.filter;
      if (filter && filter !== state.activeFilter) {
        state.activeFilter = filter;
        setActiveTab(filter);
        renderDrawings();
      }
    });
  }

  if (mintButton) {
    mintButton.addEventListener('click', () => {
      if (!state.user) {
        setStatus('Connecting to the gallery…', true, 2000);
        return;
      }

      const title = titleInput.value.trim();
      const price = Number(priceInput.value);
      if (!title) {
        setStatus('Give your masterpiece a title!', true, 2000);
        return;
      }
      if (!Number.isFinite(price) || price <= 0) {
        setStatus('Pick a sensible price above $0.', true, 2000);
        return;
      }

      const imgData = canvas.toDataURL('image/png');
      setStatus('Minting your drawing…');

      socket.emit('mint_drawing', { title, price, imageData: imgData }, (res) => {
        if (res?.error) {
          setStatus(res.error, true);
          showToast(res.error, 'error', 'Minting Failed');
          return;
        }
        setStatus('Minted! Switch to the Arcade Market to stalk the bots.');
        showToast(`"${title}" is now on the market!`, 'success', '🎨 Minted!');
        createParticles(window.innerWidth / 2, 200, '✨', 12);
        playSound('achievement');
        titleInput.value = '';
        priceInput.value = Math.max(5, Math.round(price));
        resetCanvas();
        undoStack.length = 0;
        redoStack.length = 0;
        updateHistoryButtons();
      });
    });
  }

  socket.on('session', (payload) => {
    state.user = payload.user;
    state.drawings = payload.drawings;
    state.users = payload.users;
    state.events = payload.events || [];
    state.leaderboard = payload.leaderboard || [];
    state.achievementCatalog = payload.achievementsCatalog || [];
    if (payload.dailyPrompt) {
      state.dailyPrompt = payload.dailyPrompt;
      applyPrompt(payload.dailyPrompt);
    }

    localStorage.setItem('mdd_user_id', state.user.id);
    localStorage.setItem('mdd_user_name', state.user.name);

    updatePlayerInfo();
    setActiveTab(state.activeFilter);
    renderDrawings();
    renderActivityFeed();
    renderLeaderboard();
    renderAchievements();
  });

  socket.on('drawing_added', ({ drawing, owner }) => {
    if (owner) {
      state.users[owner.id] = owner;
      if (state.user && owner.id === state.user.id) {
        state.user = owner;
      }
    }
    updateDrawingInState(drawing);
    renderDrawings();
  });

  socket.on('drawing_updated', ({ drawing }) => {
    updateDrawingInState(drawing);
    renderDrawings();
  });

  socket.on('bulk_update', ({ drawings }) => {
    drawings.forEach(updateDrawingInState);
    renderDrawings();
  });

  socket.on('user_update', ({ user }) => {
    if (!user) return;
    state.users[user.id] = user;
    if (state.user && user.id === state.user.id) {
      state.user = user;
      renderAchievements();
    }
    renderStats();
  });

  socket.on('activity_event', ({ event }) => {
    if (!event) return;
    state.events.push(event);
    if (state.events.length > 160) {
      state.events.splice(0, state.events.length - 160);
    }
    renderActivityFeed();
  });

  socket.on('leaderboard_update', ({ leaderboard }) => {
    state.leaderboard = leaderboard || [];
    renderLeaderboard();
  });

  socket.on('achievements_unlocked', ({ achievements }) => {
    if (!state.user || !Array.isArray(achievements) || !achievements.length) return;
    const unlockedIds = new Set(state.user.achievements?.map((achievement) => achievement.id) || []);
    const newOnes = achievements.filter((achievement) => !unlockedIds.has(achievement.id));
    if (!newOnes.length) return;
    state.user.achievements = [...(state.user.achievements || []), ...newOnes];
    renderAchievements();
    
    newOnes.forEach((achievement) => {
      showToast(achievement.description, 'achievement', `🏆 ${achievement.name}`);
      createParticles(window.innerWidth / 2, window.innerHeight / 2, '🏆', 10);
    });
    
    const names = newOnes.map((achievement) => achievement.name).join(', ');
    setStatus(`Achievement unlocked: ${names}!`, false, 2200);
  });

  socket.on('prompt:new', ({ prompt }) => {
    if (prompt) {
      applyPrompt(prompt);
    }
  });

  socket.on('disconnect', () => {
    setStatus('Disconnected. Trying to reconnect…', true);
  });

  socket.on('connect', () => {
    setStatus('');
    if (state.dailyPrompt) {
      applyPrompt(state.dailyPrompt);
    }
  });

  updatePaletteSelection(brushColor);
  updateBrushSizeReadout();
  syncBackgroundControls(backgroundColor);
  resetCanvas();
  setActiveView(state.activeView);
  setActiveTab(state.activeFilter);
  updateHistoryButtons();
  restoreSession();
})();
