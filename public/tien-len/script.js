const socket = io("https://servers.tannerplayz.com", {
  path: "/tien-len/socket.io"
});

// --- SOUNDS ---
const sounds = {
  selectCard:   new Audio('https://tannerplayz.com/tien-len/assets/sound-effects/selectCard.wav'),
  deselectCard: new Audio('https://tannerplayz.com/tien-len/assets/sound-effects/deselectCard.wav'),
  playCards:    new Audio('https://tannerplayz.com/tien-len/assets/sound-effects/playCards.wav'),
  playBomb:     new Audio('https://tannerplayz.com/tien-len/assets/sound-effects/playBomb.wav'),
  passSet:      new Audio('https://tannerplayz.com/tien-len/assets/sound-effects/passSet.wav'),
  winSet:       new Audio('https://tannerplayz.com/tien-len/assets/sound-effects/winSet.wav'),
  winGame:      new Audio('https://tannerplayz.com/tien-len/assets/sound-effects/winGame.wav'),
  error:        new Audio('https://tannerplayz.com/tien-len/assets/sound-effects/error.wav'),
};

Object.values(sounds).forEach(s => {
  s.load();
  s.volume = 0.6; // Base volume
});

function playSound(name) {
  const s = sounds[name];
  if (!s) return;

  const clone = s.cloneNode();

  // Random pitch for select/deselect
  if (name === 'selectCard' || name === 'deselectCard') {
    clone.playbackRate = 0.85 + Math.random() * 0.2; // 0.85–1.05
    clone.volume = 0.5 + Math.random() * 0.3;       // 0.5–0.8
  } else {
    clone.volume = s.volume;
  }

  clone.currentTime = 0;
  clone.play().catch(() => {});
}

// --- STATE ---
let myPlayerId = null;
let hostId = null;
let roomCode = null;
let myHand = [];
let selectedCards = [];
let currentGameState = null;
let isMyTurn = false;
let turnOrder = [];
let prevLastSetWinnerId = null;
let pendingPlayIsBomb = false;
let prevPlayers = null;
let setWinDelay = false;
let bombDelay = false;
let bombPlayerId = null;
let isPracticeSession = false;
let reconnectToken = localStorage.getItem('reconnectToken');
if (!reconnectToken) {
  reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
  localStorage.setItem('reconnectToken', reconnectToken);
}

// --- PRACTICE SUGGESTION LOGIC ---
function checkFirstTimeUser() {
    const skipSuggestion = localStorage.getItem('skipPracticeSuggestion');
    const hasTriedPractice = localStorage.getItem('hasAttemptedPractice'); // The new check
    
    // If they clicked "Don't show again" OR if they've already played practice... skip!
    if (skipSuggestion || hasTriedPractice) return;

    const isAtLobby = document.getElementById('screen-lobby').classList.contains('active');

    if (isAtLobby) {
        setTimeout(() => {
            if(document.getElementById('screen-lobby').classList.contains('active') && !assistMode) {
                document.getElementById('practice-suggestion-overlay').style.display = 'flex';
            }
        }, 1000);
    }
}

function handleSuggestionChoice(isPractice) {
    const dontShowAgain = document.getElementById('dont-show-again').checked;
    
    if (dontShowAgain) {
        localStorage.setItem('skipPracticeSuggestion', 'true');
    }
    
    document.getElementById('practice-suggestion-overlay').style.display = 'none';
    
    if (isPractice) {
        startAssistMode(); // Triggers your existing practice match logic
    }
}

// Attach event listeners
window.addEventListener('load', () => {
    // Check if we should show the popup
    checkFirstTimeUser();

    // Button Listeners
    document.getElementById('suggestion-practice-btn').addEventListener('click', () => {
        handleSuggestionChoice(true);
    });

    document.getElementById('suggestion-close-btn').addEventListener('click', () => {
        handleSuggestionChoice(false);
    });
});

// --- TOGGLE LOGIC ---

// Helper function to handle the sliding animation and colors
function updateToggleVisual(prefix, isChecked, isBlue = false) {
  const track = document.getElementById(`${prefix}-track`);
  const thumb = document.getElementById(`${prefix}-thumb`);
  if (!track || !thumb) return;
  
  if (isChecked) {
    track.style.background = isBlue ? "var(--accent-blue)" : "#22c55e"; // Blue for public, Green for others
    thumb.style.transform = "translateX(16px)";
  } else {
    track.style.background = "#ccc";
    thumb.style.transform = "translateX(0)";
  }
}

function updateLobbySettingsUI() {
  const publicToggle = document.getElementById('public-toggle');
  const assistToggle = document.getElementById('assist-mode-toggle');
  const perfectBotsToggle = document.getElementById('perfect-bots-toggle');

  const assistContainer = document.getElementById('assist-mode-container');
  const assistDesc = document.getElementById('assist-desc');
  const botsContainer = document.getElementById('perfect-bots-container');
  const botsDesc = document.getElementById('bots-desc');

  if (!publicToggle) return;

  const isPublic = publicToggle.checked;
  updateToggleVisual('public', isPublic, true);

  if (isPublic) {
    // LOCK private-only options
    assistToggle.disabled = true;
    perfectBotsToggle.disabled = true;
    
    // Visual "Gray Out"
    [assistContainer, assistDesc, botsContainer, botsDesc].forEach(el => {
      if(el) el.style.opacity = "0.5";
    });

    // Force OFF if they were on
    assistToggle.checked = false;
    perfectBotsToggle.checked = false;
    updateToggleVisual('assist', false);
    updateToggleVisual('bots', false);
  } else {
    // UNLOCK private-only options
    assistToggle.disabled = false;
    perfectBotsToggle.disabled = false;
    
    // Visual "Wake Up"
    [assistContainer, assistDesc, botsContainer, botsDesc].forEach(el => {
      if(el) el.style.opacity = "1";
    });
  }
}

// Attach listeners once the window loads
window.addEventListener('load', () => {
  const pub = document.getElementById('public-toggle');
  const perf = document.getElementById('perfect-bots-toggle');
  const assist = document.getElementById('assist-mode-toggle');

  if (pub) {
      pub.addEventListener('change', updateLobbySettingsUI);
  }
  if (perf) {
      perf.addEventListener('change', () => updateToggleVisual('bots', perf.checked));
  }
  if (assist) {
      assist.addEventListener('change', () => updateToggleVisual('assist', assist.checked));
  }

  updateLobbySettingsUI(); // Run once to set initial state
});

// --- ASSISTED MODE UI SETUP ---

function setupAssistedButton() {
  const findBtn = document.getElementById('find-match-btn');
  if (!findBtn) return;
  const container = findBtn.parentElement;
  const btn = document.createElement('button');
  btn.id = 'assisted-btn';
  btn.innerHTML = `
    <div style="font-size:16px;font-weight:700;">🎯 Play Assisted Practice Match</div>
    <div style="font-size:12px;opacity:0.85;">Learn as you play — we guide your moves</div>
  `;
  btn.style.width = '100%';
  btn.style.padding = '14px 16px';
  btn.style.marginBottom = '10px';
  btn.style.borderRadius = '12px';
  btn.style.border = 'none';
  btn.style.cursor = 'pointer';
  btn.style.background = 'linear-gradient(135deg, #4f46e5, #22c55e)';
  btn.style.color = '#fff';
  btn.style.boxShadow = '0 6px 18px rgba(0,0,0,0.25)';
  btn.style.transition = 'transform 0.15s ease, box-shadow 0.15s ease';
  btn.onmouseenter = () => {
    btn.style.transform = 'translateY(-2px)';
    btn.style.boxShadow = '0 10px 24px rgba(0,0,0,0.35)';
  };
  btn.onmouseleave = () => {
    btn.style.transform = 'translateY(0)';
    btn.style.boxShadow = '0 6px 18px rgba(0,0,0,0.25)';
  };
  container.insertBefore(btn, findBtn);
  btn.addEventListener('click', startAssistMode);
}
window.addEventListener('load', setupAssistedButton);

let assistMode = false;

function startAssistMode() {
  if (roomCode) {
    return;
  }
  assistMode = true;
  isPracticeSession = true;
  const usernameInput = document.getElementById('username-input');
  let username = usernameInput.value.trim();
  if (!username) {
    username = "You";
    usernameInput.value = username;
  }
  socket.emit('create_room', {
    playerName: username,
    token: reconnectToken,
    isPublic: false,
    assistMode: true,
    isPractice: true
  });
  const hasTriedPractice = localStorage.getItem('hasAttemptedPractice');
  if (!hasTriedPractice) {
    htpCurrent = 0;
    renderHtpSlide();
    document.getElementById('htp-overlay').style.display = 'flex';
  }
}

// --- SOCKET EVENTS ---

socket.on('connect', () => {
  console.log('Connected to server!');
  if (reconnectToken) {
    socket.emit('reconnect_player', reconnectToken);
  }
});

socket.on('room_created', ({ code, player, assistMode: serverAssist }) => {
  assistMode = serverAssist;
  roomCode = code;
  myPlayerId = player.id;
  hostId = player.id;
  document.getElementById('display-room-code').textContent = code;
  document.getElementById('player-count').textContent = 1;
  renderWaitingPlayers([{ id: player.id, name: player.name }]);
  updateStartButton([{ id: player.id, name: player.name }]);
  showScreen('waiting');
  if (isPracticeSession) {
    localStorage.setItem('hasAttemptedPractice', 'true');
    setTimeout(() => {
      socket.emit('fill_and_start', code);
      isPracticeSession = false;
    }, 400);
  }
});

socket.on('join_ack', ({ code, player }) => {
  roomCode = code;
  myPlayerId = player.id;
  document.getElementById('display-room-code').textContent = code;
  showScreen('waiting');
});

socket.on('player_joined', ({ players, hostId: newHostId }) => {
  hostId = newHostId;
  if (myPlayerId === null && roomCode !== null) {
  }
  renderWaitingPlayers(players);
  const activePlayers = players.filter(p => p.status !== 'disconnected');
  document.getElementById('player-count').textContent = activePlayers.length;
  updateStartButton(players);
});

socket.on('find_match_result', ({ found, code, player, hostId: serverHostId }) => {
  if (!found) {
    hideError('lobby-error');
    const username = document.getElementById('username-input').value.trim();
    socket.emit('create_room', { playerName: username, token: reconnectToken, isPublic: true });
    return;
  }
  roomCode = code;
  myPlayerId = player.id;
  hostId = (serverHostId !== undefined) ? serverHostId : 0;
  document.getElementById('display-room-code').textContent = code;
  showScreen('waiting'); 
  hideError('lobby-error');
});

socket.on('game_started', ({ hand, currentPlayerIndex, turnOrder: order, players }) => {
  myHand = hand;
  turnOrder = order;
  currentGameState = { currentPlayerIndex, players, currentPlay: null, currentPlayIsBomb: false, lastSetWinnerId: null };
  showScreen('game');
  renderGame();
  const amIFirst = order[currentPlayerIndex] === myPlayerId;
  if (assistMode && amIFirst) {
    setTimeout(() => {
      socket.emit('request_suggestion', { code: roomCode });
    }, 600);
  }
});

socket.on('suggestion_result', ({ play, reason, error }) => {
  if (!assistMode || error) {
    console.error("Suggestion error:", error);
    return;
  }
  highlightSuggestedPlay(play, reason || "Make your move!");
});

socket.on('game_update', ({ hand, currentPlayerIndex, turnOrder: order, currentPlay, currentPlayIsBomb, lastPlays, lastSetWinnerId, players, gameOver, winner }) => {
  // Capture old turn index BEFORE overwriting state, so sound logic can compare old vs new
  const prevPlayerIndex = currentGameState ? currentGameState.currentPlayerIndex : null;
  const prevPlay = currentGameState ? currentGameState.currentPlay : null;
  const tableJustCleared = (prevPlay !== null && currentPlay === null);

  myHand = hand;
  turnOrder = order;
  currentGameState = { currentPlayerIndex, currentPlay, currentPlayIsBomb, lastPlays, lastSetWinnerId, players, gameOver, winner };

  if (gameOver) {
    localStorage.removeItem('reconnectToken');
    playSound('winGame');
    renderGame();
    showEndOverlay(winner);
  } else {
    const wasMyTurn = prevPlayerIndex !== null && turnOrder[prevPlayerIndex] === myPlayerId;
    const nowMyTurn = turnOrder[currentPlayerIndex] === myPlayerId;
    if (assistMode && nowMyTurn) {
      setTimeout(() => {
        socket.emit('request_suggestion', { code: roomCode });
      }, 300);
    }
    // --- PASS DETECTION ---
    let someonePassed = false;
    let playersWhoJustPassed = [];
    if (prevPlayers) {
      players.forEach(p => {
        const old = prevPlayers.find(op => op.id === p.id);
        if (!old) return;
        const justPassed = !old.passed && p.passed;
        if (justPassed && p.id !== myPlayerId) {
          someonePassed = true;
          playersWhoJustPassed.push(p.id);
        }
      });
    }
    // --- Opponent play sound ---
    if (prevPlayerIndex !== null) {
      const prevPlayerId = turnOrder[prevPlayerIndex];
      const newPlayerId = turnOrder[currentPlayerIndex];
      const someoneElsePlayed =
        prevPlayerId !== myPlayerId &&
        currentPlay &&
        (
          !prevPlay ||
          currentPlay.length !== prevPlay.length ||
          currentPlay.some((c, i) => c.value !== prevPlay[i]?.value)
        );

      if (someoneElsePlayed) {
        playSound(currentPlayIsBomb ? 'playBomb' : 'playCards');
      }
    }
    // --- Player play sound ---
    if (wasMyTurn && !nowMyTurn) {
      playSound(pendingPlayIsBomb ? 'playBomb' : 'playCards');
      pendingPlayIsBomb = false;
    }
    // --- Bomb + Set Win detection ---
    const newBomb = currentPlayIsBomb && (
      !prevPlay ||
      currentPlay.length !== prevPlay.length ||
      currentPlay.some((c, i) => c.value !== prevPlay[i]?.value)
    );
    if(newBomb) {
      bombPlayerId = prevPlayerIndex !== null ? turnOrder[prevPlayerIndex] : null;
      bombDelay = true;
      renderGame();
      setTimeout(() => {
        bombDelay = false;
        bombPlayerId = null;
        if (lastSetWinnerId !== null && lastSetWinnerId !== prevLastSetWinnerId) {
          playSound('winSet');
          setWinDelay = true;
          renderGame();
          setTimeout(() => { setWinDelay = false; renderGame(); }, 1500);
        } else {
          renderGame();
        }
      }, 1500);
    } else if(lastSetWinnerId !== null && (lastSetWinnerId !== prevLastSetWinnerId || tableJustCleared)) {
      playSound('winSet');
      setWinDelay = true;
      renderGame();
      setTimeout(() => { setWinDelay = false; renderGame(); }, 1500);
    } else {
      renderGame();
    }
    if (playersWhoJustPassed.length > 0) {
      playSound('passSet');
    }
    playersWhoJustPassed.forEach(id => {
      const box = document.querySelector(`.other-player-box[data-player-id="${id}"]`);
      if (box) {
        const float = document.createElement('div');
        float.className = 'pass-float';
        float.textContent = 'PASS';
        box.appendChild(float);

        setTimeout(() => float.remove(), 800);
      }
    });
  }
  prevLastSetWinnerId = lastSetWinnerId;
  prevPlayers = players.map(p => ({ ...p }));
});

socket.on('player_left', ({ players }) => {
  showError('waiting-error', 'A player left the room.');
  renderWaitingPlayers(players);
});

socket.on('bot_replaced_player', ({ originalName, botName }) => {
  showError('game-error', `${originalName} disconnected and was replaced by ${botName}.`);
});

socket.on('kicked', ({ reason }) => {
  roomCode = null;
  myPlayerId = null;
  showScreen('lobby');
  showError('lobby-error', reason);
  playSound('error');
});

socket.on('room_closed', ({ reason }) => {
  roomCode = null;
  myPlayerId = null;
  showScreen('lobby');
  showError('lobby-error', reason);
  playSound('error');
});

socket.on('reconnect_success', ({ code, playerId, hostId: newHostId, hand, currentPlayerIndex, turnOrder: order, currentPlay, currentPlayIsBomb, lastSetWinnerId, players, lastPlays, assistMode: serverAssist }) => {
  roomCode = code;
  myPlayerId = playerId;
  hostId = newHostId;
  assistMode = serverAssist;
  if(hand) {
    myHand = hand;
    turnOrder = order;
    currentGameState = { currentPlayerIndex, players, currentPlay, currentPlayIsBomb: currentPlayIsBomb || false, lastSetWinnerId: lastSetWinnerId || null, lastPlays: lastPlays || {} };
    showScreen('game');
    renderGame();
    suggestedCards = [];
    selectedCards = [];
    if (assistMode && turnOrder?.[currentPlayerIndex] === myPlayerId) {
      setTimeout(() => {
        socket.emit('request_suggestion', { code });
      }, 300);
    }
  } else {
    document.getElementById('display-room-code').textContent = code;
    document.getElementById('player-count').textContent = players.filter(p => p.status === 'connected').length;
    renderWaitingPlayers(players);
    showScreen('waiting');
  }
});

socket.on('reconnect_failed', () => {
  console.log('No active session to reconnect to.');
  showScreen('lobby');
});

socket.on('error', (msg) => {
  const active = document.querySelector('.screen.active');
  const screenId = active ? active.id : '';
  if (screenId === 'screen-lobby') showError('lobby-error', msg);
  else if (screenId === 'screen-waiting') showError('waiting-error', msg);
  else if (screenId === 'screen-game') {
    showError('game-error', msg);
    playSound('error');
    pendingPlayIsBomb = false;
    // Re-enable buttons since no game_update will come for an invalid play
    renderGame();
  }
});

// --- ACTIONS ---

document.getElementById('create-btn').addEventListener('click', () => {
  const username = document.getElementById('username-input').value.trim();
  if (!username) {
    showError('lobby-error', 'Please enter a username.');
    playSound('error');
    return;
  }
  
  const isPublic = document.getElementById('public-toggle').checked;
  const perfectBots = document.getElementById('perfect-bots-toggle').checked;
  const useAssist = document.getElementById('assist-mode-toggle').checked; 

  hideError('lobby-error');

  socket.emit('create_room', { 
    playerName: username, 
    token: reconnectToken, 
    isPublic,
    perfectBots,
    assistMode: useAssist,
    isPractice: false
  });
});

document.getElementById('find-match-btn').addEventListener('click', () => {
  const username = document.getElementById('username-input').value.trim();
  if (!username) {
    showError('lobby-error', 'Please enter a username.');
    playSound('error');
    return;
  }
  const btn = document.getElementById('find-match-btn');
  btn.disabled = true;
  btn.textContent = 'Searching...';
  hideError('lobby-error');
  socket.emit('find_match', { playerName: username, token: reconnectToken });
  setTimeout(() => {
    btn.disabled = false;
    btn.textContent = 'Find Match';
  }, 1000);
});

document.getElementById('join-btn').addEventListener('click', () => {
  const username = document.getElementById('username-input').value.trim();
  const code = document.getElementById('join-code-input').value.trim().toUpperCase();
  if (!username) {
    showError('lobby-error', 'Please enter a username.');
    playSound('error');
    return;
  }
  if (code.length !== 4) {
    showError('lobby-error', 'Please enter a valid 4-letter room code.');
    playSound('error');
    return;
  }
  hideError('lobby-error');
  socket.emit('join_room', { code, playerName: username, token: reconnectToken });
});

document.getElementById('start-btn').addEventListener('click', () => {
  const startBtn = document.getElementById('start-btn');
  if (startBtn.dataset.mode === 'fill') {
    if (startBtn.dataset.armed === 'true') {
      socket.emit('fill_and_start', roomCode);
      startBtn.dataset.armed = 'false';
    } else {
      const emptySlots = 4 - parseInt(document.getElementById('player-count').textContent);
      startBtn.dataset.armed = 'true';
      startBtn.textContent = `Start with ${emptySlots} bot${emptySlots != 1 ? 's' : ''}?`;
      setTimeout(() => {
        if (startBtn.dataset.armed === 'true') {
          startBtn.dataset.armed = 'false';
          startBtn.textContent = 'Fill with bots and start';
        }
      }, 3000);
    }
  } else {
    socket.emit('start_game', roomCode);
  }
});

document.getElementById('leave-lobby-btn').addEventListener('click', () => {
  socket.emit('leave_lobby', roomCode);
  roomCode = null;
  myPlayerId = null;
  hostId = null;
  // Invalidate the reconnect token so the server doesn't pull us back in
  reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
  localStorage.setItem('reconnectToken', reconnectToken);
  showScreen('lobby');
});

document.getElementById('play-btn').addEventListener('click', () => {
  if (selectedCards.length === 0) return;
  pendingPlayIsBomb = isBombPlay(selectedCards);
  socket.emit('play_cards', { code: roomCode, cards: selectedCards });
  selectedCards = [];

  const playBtn = document.getElementById('play-btn');
  playBtn.disabled = true;
  playBtn.textContent = 'Select cards to play';
});

document.getElementById('pass-btn').addEventListener('click', () => {
  socket.emit('pass_turn', roomCode);
  playSound('passSet');
  selectedCards = [];
  suggestedCards = [];
  const passBtn = document.getElementById('pass-btn');
  passBtn.style.boxShadow = '';
  passBtn.disabled = true;
  renderHand();
});

document.getElementById('play-again-btn').addEventListener('click', () => {
  roomCode = null;
  myPlayerId = null;
  myHand = [];
  selectedCards = [];
  currentGameState = null;
  isMyTurn = false;
  showScreen('lobby');
});

document.getElementById('overlay-play-again-btn').addEventListener('click', () => {
  roomCode = null;
  myPlayerId = null;
  myHand = [];
  selectedCards = [];
  currentGameState = null;
  isMyTurn = false;

  document.getElementById('gameover-overlay').style.display = 'none';
  showScreen('lobby');
});

// --- RENDER ---

function renderWaitingPlayers(players) {
  const list = document.getElementById('player-list');
  list.innerHTML = '';
  for (let i = 0; i < 4; i++) {
    const player = players[i];
    const slot = document.createElement('div');
    slot.className = 'player-slot';
    if (player) {
      const isDisconnected = player.status === 'disconnected';
      const isMe = player.id === myPlayerId;
      const isHost = player.id === hostId;
      const iAmHost = myPlayerId === hostId;
      slot.style.opacity = isDisconnected ? '0.4' : '1';
      slot.innerHTML = `
        <div class="avatar ${isDisconnected ? 'empty' : ''}">${player.name[0].toUpperCase()}</div>
        <span class="player-name">${escapeHtml(player.name)}${isDisconnected ? ' <span style="font-size:11px;color:#dc2626;">Reconnecting...</span>' : ''}</span>
        ${isHost ? '<span class="host-badge">Host</span>' : ''}
        ${iAmHost && !isMe ? `
          <button class="promote-btn" data-id="${player.id}">Promote</button>
          <button class="kick-btn" data-id="${player.id}">Kick</button>
        ` : ''}
      `;
    } else {
      slot.innerHTML = `
        <div class="avatar empty">${i + 1}</div>
        <span class="player-name" style="opacity:0.5;">Waiting...</span>
      `;
    }
    list.appendChild(slot);
  }

  // Attach button listeners with inline confirm
  list.querySelectorAll('.kick-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.armed === 'true') {
        socket.emit('kick_player', { code: roomCode, targetPlayerId: parseInt(btn.dataset.id) });
      } else {
        btn.dataset.armed = 'true';
        btn.textContent = 'Sure?';
        setTimeout(() => {
          btn.dataset.armed = 'false';
          btn.textContent = 'Kick';
        }, 3000);
      }
    });
  });

  list.querySelectorAll('.promote-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.armed === 'true') {
        socket.emit('promote_host', { code: roomCode, targetPlayerId: parseInt(btn.dataset.id) });
      } else {
        btn.dataset.armed = 'true';
        btn.textContent = 'Sure?';
        setTimeout(() => {
          btn.dataset.armed = 'false';
          btn.textContent = 'Promote';
        }, 3000);
      }
    });

  });
}

function updateStartButton(players) {
  const startBtn = document.getElementById('start-btn');
  if (myPlayerId !== hostId) { startBtn.style.display = 'none'; return; }
  startBtn.style.display = 'block';
  startBtn.disabled = false;
  if (players.length === 4) {
    startBtn.textContent = 'Start game!';
    startBtn.dataset.mode = 'start';
  } else {
    startBtn.textContent = 'Fill with bots and start';
    startBtn.dataset.mode = 'fill';
    startBtn.dataset.armed = 'false';
  }
}

let suggestedCards = [];
function highlightSuggestedPlay(play, reason) {
  suggestedCards = play || [];
  renderHand();

  let reasonEl = document.getElementById('assist-reason');
  if (!reasonEl) {
    reasonEl = document.createElement('div');
    reasonEl.id = 'assist-reason';
    reasonEl.className = 'status-bar';
    reasonEl.style.background = 'rgba(34, 197, 94, 0.2)';
    reasonEl.style.border = '1px solid #22c55e';
    reasonEl.style.marginTop = '10px';
    reasonEl.style.fontSize = '14px';
    const statusBar = document.getElementById('status-bar');
    statusBar.parentNode.insertBefore(reasonEl, statusBar.nextSibling);
  }

  reasonEl.textContent = `💡 ${reason}`;
  reasonEl.style.display = 'block';

  // Highlight Pass button if suggestion is null
  const passBtn = document.getElementById('pass-btn');
  if (passBtn) {
    passBtn.style.boxShadow = (!play || play.length === 0) ? '0 0 15px #ef4444' : '';
  }
}

function renderGame() {
  if (!currentGameState) return;

  // Clear suggest text if it's not our turn
  const reasonEl = document.getElementById('assist-reason');
  const actualCurrentPlayerId = setWinDelay ? currentGameState.lastSetWinnerId : turnOrder[currentGameState.currentPlayerIndex];
  const isActuallyMyTurn = actualCurrentPlayerId === myPlayerId;
  if (reasonEl && !isActuallyMyTurn) {
    reasonEl.style.display = 'none';
    suggestedCards = []; // Reset suggestions when turn ends
  }

  // Constants for later on
  const { currentPlayerIndex, currentPlay, currentPlayIsBomb, players } = currentGameState;
  const currentPlayerId = setWinDelay
    ? currentGameState.lastSetWinnerId
    : turnOrder[currentPlayerIndex];
  isMyTurn = !setWinDelay && !bombDelay && turnOrder[currentPlayerIndex] === myPlayerId;

  // Status bar
  const statusBar = document.getElementById('status-bar');

  if (currentGameState.gameOver) {
    statusBar.textContent = `🏆 ${currentGameState.winner?.name ?? 'Someone'} wins!`;
    statusBar.className = 'status-bar';
    // Fall through to render table and hand below
  } else if (isMyTurn) {
    statusBar.textContent = 'Your turn!';
    statusBar.className = 'status-bar your-turn';
  } else {
    const currentPlayer = players.find(p => p.id === currentPlayerId);
    statusBar.textContent = `${currentPlayer?.name}'s turn`;
    statusBar.className = 'status-bar';
  }

  // Blue border on your own card when it's your turn, and red when its not
  const myCard = document.getElementById('my-player-card');
  if (myCard) {
    myCard.classList.toggle(
      'passed',
      players.find(p => p.id === myPlayerId)?.passed
    );
  }
  if (myCard) myCard.classList.toggle('set-winner', setWinDelay && currentGameState.lastSetWinnerId === myPlayerId);
  if (myCard) myCard.classList.toggle('bomb-player', bombDelay && bombPlayerId === myPlayerId);
  if (myCard) myCard.classList.toggle('active-turn', isMyTurn && !currentGameState.gameOver);

  // Crown/trophy on "Your hand" label
  const handLabel = document.querySelector('.hand-label');
  if (handLabel) {
    const iAmSetWinner = currentGameState.lastSetWinnerId === myPlayerId && !currentGameState.gameOver;
    const iAmGameWinner = currentGameState.gameOver && currentGameState.winner?.id === myPlayerId;
    handLabel.textContent = `${iAmGameWinner ? '🏆 ' : iAmSetWinner ? '👑 ' : ''}Your hand`;
  }

  // Other players
  const myTurnIndex = turnOrder.indexOf(myPlayerId);
  const orderedPlayers = [...Array(4).keys()]
    .map(i => turnOrder[(myTurnIndex + 1 + i) % 4])
    .map(id => players.find(p => p.id === id))
    .filter(Boolean);
    const othersGrid = document.getElementById('others-grid');
    othersGrid.innerHTML = '';

    orderedPlayers.forEach(p => {
      if (p.id === myPlayerId) return;
    const box = document.createElement('div');
    box.dataset.playerId = p.id;
    box.className =
      'other-player-box'
      + (!setWinDelay && !bombDelay && p.id === currentPlayerId ? ' active-turn' : '')
      + (setWinDelay && p.id === currentGameState.lastSetWinnerId ? ' set-winner' : '')
      + (bombDelay && p.id === bombPlayerId ? ' bomb-player' : '')
      + (p.passed ? ' passed' : '');
    const last = currentGameState.lastPlays?.[p.id];
    box.innerHTML = `
      <div class="op-name ${p.isBot ? 'bot-name' : ''}">
        ${currentGameState.gameOver && currentGameState.winner?.id === p.id ? '🏆 ' : ''}${currentGameState.lastSetWinnerId === p.id && !currentGameState.gameOver ? '👑 ' : ''}${escapeHtml(p.name)}
      </div>
      <div class="op-cards">${p.cardCount} card${p.cardCount !== 1 ? 's' : ''}</div>
      ${p.passed ? '<div class="op-passed">passed</div>' : ''}

      ${last ? `
        <div class="op-last-play">
          ${last.map(c => {
            const suit = { spades:'♠', clubs:'♣', diamonds:'♦', hearts:'♥' }[c.suit];
            return `<span style="font-size:11px;">${c.rank}${suit}</span>`;
          }).join(' ')}
        </div>
      ` : ''}
    `;
    othersGrid.appendChild(box);
  });

  // Table
  const tableArea = document.getElementById('table-area');
  tableArea.innerHTML = '';
  if (currentPlay && currentPlay.length > 0) {
    if (currentGameState.gameOver) {
      // Rainbow highlight on the winning play
      currentPlay.forEach(card => {
        const el = makeCardEl(card, false, false);
        el.classList.add('highlight-winner');
        tableArea.appendChild(el);
      });
    } else if (currentPlayIsBomb) {
      currentPlay.forEach(card => {
        const el = makeCardEl(card, false, false);
        el.classList.add('highlight-bomb');
        tableArea.appendChild(el);
      });
    } else {
      const topValue = Math.max(...currentPlay.map(c => c.value));
      const hue = Math.round(185 - (185 * topValue / 51));
      const borderColor = `hsl(${hue}, 80%, 48%)`;
      const glowColor = `hsla(${hue}, 80%, 48%, 0.6)`;
      currentPlay.forEach(card => {
        const el = makeCardEl(card, false, false);
        el.style.background = '#ffffff';
        el.style.border = `1px solid ${borderColor}`;
        el.style.boxShadow = `0 0 10px ${glowColor}`;
        tableArea.appendChild(el);
      });
    }
  } else {
    tableArea.innerHTML = '<span style="font-size:13px;color:var(--text-main);">No cards played yet</span>';
  }

  // Hand and buttons
  renderHand();
  document.getElementById('pass-btn').disabled = !isMyTurn || currentPlay === null || currentPlay === undefined;
}

function renderHand() {
  const handArea = document.getElementById('hand-area');
  handArea.innerHTML = '';
  myHand.forEach(card => {
    const isSelected = selectedCards.some(c => c.value === card.value);
    const isSuggested = suggestedCards.some(c => c.value === card.value);
    const cardEl = makeCardEl(card, isSelected, !isMyTurn);
    if (isSuggested && isMyTurn && assistMode) {
      cardEl.style.borderBottom = '4px solid #22c55e';
      cardEl.style.boxShadow = '0 4px 12px rgba(34,197,94,0.45)';
    }
    cardEl.addEventListener('click', () => {
      if (!isMyTurn) return;
      const index = selectedCards.findIndex(c => c.value === card.value);
      if (index === -1) {
        selectedCards.push(card);
        playSound('selectCard');
      } else {
        selectedCards.splice(index, 1);
        playSound('deselectCard');
      }
      hideError('game-error');
      renderHand();
      const playBtn = document.getElementById('play-btn');
      playBtn.disabled = selectedCards.length === 0;
      playBtn.textContent = selectedCards.length > 0
        ? `Play ${selectedCards.length} card${selectedCards.length !== 1 ? 's' : ''}`
        : 'Select cards to play';
    });
    handArea.appendChild(cardEl);
  });

  const playBtn = document.getElementById('play-btn');
  if (isMyTurn) {
    playBtn.disabled = selectedCards.length === 0;
    playBtn.textContent = selectedCards.length > 0
      ? `Play ${selectedCards.length} card${selectedCards.length !== 1 ? 's' : ''}`
      : 'Select cards to play';
  } else {
    playBtn.disabled = true;
    playBtn.textContent = 'Select cards to play';
  }
}

function makeCardEl(card, selected, disabled) {
  const isRed = card.suit === 'diamonds' || card.suit === 'hearts';
  const suitSymbol = { spades: '♠', clubs: '♣', diamonds: '♦', hearts: '♥' }[card.suit];
  const el = document.createElement('div');
  el.className = 'playing-card'
    + (isRed ? ' red' : '')
    + (selected ? ' selected' : '')
    + (disabled ? ' disabled' : '');
  el.innerHTML = `<div class="card-rank">${card.rank}</div><div class="card-suit">${suitSymbol}</div>`;
  return el;
}

function showGameOver(winnerName) {
  const me = currentGameState?.players.find(p => p.id === myPlayerId);
  document.getElementById('winner-text').textContent =
    winnerName === me?.name ? 'You won! 🎉' : `${winnerName} wins!`;
  showScreen('gameover');
}

function showEndOverlay(winner) {
  const overlay = document.getElementById('end-overlay');
  const text = document.getElementById('end-overlay-text');
  const lobbyBtn = document.getElementById('end-overlay-lobby');

  const me = currentGameState?.players.find(p => p.id === myPlayerId);
  const winnerName = winner?.name ?? winner; // handle both object and legacy string
  const winnerId = winner?.id;
  text.textContent = winnerId === myPlayerId ? 'You won! 🎉' : `${winnerName} wins!`;
  overlay.style.display = 'block';

  lobbyBtn.onclick = () => {
    overlay.style.display = 'none';
    roomCode = null;
    myPlayerId = null;
    myHand = [];
    selectedCards = [];
    currentGameState = null;
    isMyTurn = false;
    showScreen('lobby');
  };
}

function showOverlayGameOver(winnerName) {
  const me = currentGameState?.players.find(p => p.id === myPlayerId);

  document.getElementById('overlay-winner-text').textContent =
    winnerName === me?.name ? 'You won! 🎉' : `${winnerName} wins!`;

  document.getElementById('gameover-overlay').style.display = 'flex';
}

// --- UTILS ---

function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('screen-' + name).classList.add('active');
  if (name === 'lobby') {
    updateLobbySettingsUI();
  }
}

function showError(id, msg) {
  const el = document.getElementById(id);
  if (el) { el.textContent = msg; el.classList.add('visible'); }
}

function hideError(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('visible');
}

function isBombPlay(cards) {
  if (cards.length === 4 && cards.every(c => c.rank === cards[0].rank)) return true;
  if (cards.length === 6) {
    const sorted = [...cards].sort((a, b) => a.value - b.value);
    const allPaired = [0, 2, 4].every(i => sorted[i].rank === sorted[i + 1].rank);
    const ranks = ['3','4','5','6','7','8','9','10','J','Q','K','A','2'];
    const pairRanks = [sorted[0].rank, sorted[2].rank, sorted[4].rank];
    const consecutive = pairRanks.every((r, i) => i === 0 || ranks.indexOf(r) - ranks.indexOf(pairRanks[i-1]) === 1);
    if (allPaired && consecutive) return true;
  }
  return false;
}

function escapeHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}