const socket = io("https://servers.tannerplayz.com", {
  path: "/tien-len/socket.io"
});

// Generate or retrieve a unique device ID
if (!localStorage.getItem('tienlen_device_id')) {
    localStorage.setItem('tienlen_device_id', 'dev_' + Math.random().toString(36).substr(2, 9));
}
const deviceId = localStorage.getItem('tienlen_device_id');

// Remember the last username used so players don't have to retype it
const USERNAME_STORAGE_KEY = 'tienlen_last_username';
window.addEventListener('load', () => {
    const usernameInput = document.getElementById('username-input');
    const savedName = localStorage.getItem(USERNAME_STORAGE_KEY);
    if (savedName) usernameInput.value = savedName;
    usernameInput.addEventListener('input', () => {
        localStorage.setItem(USERNAME_STORAGE_KEY, usernameInput.value.trim());
    });
});

// --- SOUNDS ---
const SOUND_SRCS = {
  selectCard:   'https://tannerplayz.com/tien-len/assets/sound-effects/selectCard.wav',
  deselectCard: 'https://tannerplayz.com/tien-len/assets/sound-effects/deselectCard.wav',
  playCards:    'https://tannerplayz.com/tien-len/assets/sound-effects/playCards.wav',
  playBomb:     'https://tannerplayz.com/tien-len/assets/sound-effects/playBomb.wav',
  passSet:      'https://tannerplayz.com/tien-len/assets/sound-effects/passSet.wav',
  winSet:       'https://tannerplayz.com/tien-len/assets/sound-effects/winSet.wav',
  winGame:      'https://tannerplayz.com/tien-len/assets/sound-effects/winGame.wav',
  error:        'https://tannerplayz.com/tien-len/assets/sound-effects/error.wav',
  timerWarning: 'https://tannerplayz.com/tien-len/assets/sound-effects/timerWarning.wav',
  yourTurn:     'https://tannerplayz.com/tien-len/assets/sound-effects/yourTurn.wav',
};

// Pool size per sound — select/deselect can overlap rapidly, others just need 2
const POOL_SIZES = { selectCard: 4, deselectCard: 4 };
const DEFAULT_POOL = 2;
const VOLUMES = { selectCard: 0.65, deselectCard: 0.65, timerWarning: 0.8, yourTurn: 0.65, };
const DEFAULT_VOLUME = 0.6;

// Build pools
const soundPools = {};
for (const [name, src] of Object.entries(SOUND_SRCS)) {
  const size = POOL_SIZES[name] ?? DEFAULT_POOL;
  const vol  = VOLUMES[name]  ?? DEFAULT_VOLUME;
  soundPools[name] = { pool: [], idx: 0 };
  for (let i = 0; i < size; i++) {
    const a = new Audio(src);
    a.volume = vol;
    a.load();
    soundPools[name].pool.push(a);
  }
}

let audioUnlocked = false;

function unlockAudio() {
  if (audioUnlocked) return;

  const allAudio = Object.values(soundPools).flatMap(e => e.pool);
  let pending = allAudio.length;

  function onReady() {
    pending--;
    if (pending <= 0 && !audioUnlocked) {
      audioUnlocked = true;
      console.log('Audio unlocked and ready');
    }
  }

  allAudio.forEach(a => {
    a.muted = true;
    a.play()
      .then(() => {
        a.pause();
        a.currentTime = 0;
        a.muted = false;
        onReady();
      })
      .catch(() => {
        a.muted = false;
        onReady(); // Count it anyway — play() will still work after user gesture
      });
  });

  window.removeEventListener('touchend',    unlockAudio);
  window.removeEventListener('pointerdown', unlockAudio);
  window.removeEventListener('keydown',     unlockAudio);
}

window.addEventListener('touchend',   unlockAudio, { once: true });
window.addEventListener('pointerdown', unlockAudio, { once: true });
window.addEventListener('keydown',     unlockAudio, { once: true });

function playSound(name) {
  if (!audioUnlocked) return;
  const entry = soundPools[name];
  if (!entry) return;

  // Find a ready element in the pool, cycling through if needed
  const poolSize = entry.pool.length;
  let a = null;
  for (let i = 0; i < poolSize; i++) {
    const candidate = entry.pool[(entry.idx + i) % poolSize];
    if (candidate.readyState >= 2) { // HAVE_CURRENT_DATA or better
      a = candidate;
      entry.idx = ((entry.idx + i) + 1) % poolSize;
      break;
    }
  }

  if (!a) return; // No ready elements, skip (rare)

  try {
    a.currentTime = 0;
    if (name === 'selectCard' || name === 'deselectCard') {
      a.playbackRate = 0.85 + Math.random() * 0.2;
      a.volume = 0.5 + Math.random() * 0.3;
    }
    a.play().catch(() => {});
  } catch(e) {}
}

// --- STATE ---
let myPlayerId = null;
let hostId = null;
let roomCode = null;
let isRoomPublic = false;
let pendingMatchmakingCreate = false;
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
let turnTimerInterval = null;
let warningPlayed = false;
let timerEnabled = false;
let lastWinSetSoundTime = 0;
let timerCurrentPlayerId = null;
let prevTimerActive = null;
let yourTurnSoundPlayedFor = null;
let winGameSoundPlayed = false;
let gameOverTransitionTimer = null;
const GAME_OVER_TRANSITION_DELAY_MS = 3400;

function showTlGameoverBanner(winner) {
  const el = document.getElementById('tl-gameover-banner');
  if (!el) return;
  const won = winner?.id === myPlayerId;
  const winnerName = winner?.name ?? winner;
  el.textContent = won ? 'You Won!' : `${winnerName} Won!`;
  el.className = 'tl-gameover-banner';
  void el.offsetWidth;
  el.classList.add('visible', won ? 'win' : 'lose');
}
function setActiveGameSession(val) {
  if (val) {
    sessionStorage.setItem('activeGameSession', '1');
  } else {
    sessionStorage.removeItem('activeGameSession');
  }
}
function getActiveGameSession() {
  return sessionStorage.getItem('activeGameSession') === '1';
}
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

// Syncs the visual state of the waiting-room's match-settings toggles.
// The panel itself is only ever shown for private rooms (see updateStartButton),
// so there's no public/private locking logic needed here anymore.
function updateWaitingSettingsVisual() {
  const assistToggle = document.getElementById('assist-mode-toggle');
  const perfectBotsToggle = document.getElementById('perfect-bots-toggle');
  const timerToggle = document.getElementById('timer-toggle');
  if (assistToggle) updateToggleVisual('assist', assistToggle.checked);
  if (perfectBotsToggle) updateToggleVisual('bots', perfectBotsToggle.checked);
  if (timerToggle) updateToggleVisual('timer', timerToggle.checked);
}

// Attach listeners once the window loads
window.addEventListener('load', () => {
  const perf = document.getElementById('perfect-bots-toggle');
  const assist = document.getElementById('assist-mode-toggle');
  const timer = document.getElementById('timer-toggle');

  if (perf) {
    perf.addEventListener('change', () => updateToggleVisual('bots', perf.checked));
  }
  if (assist) {
    assist.addEventListener('change', () => updateToggleVisual('assist', assist.checked));
  }
  if (timer) {
    timer.addEventListener('change', () => updateToggleVisual('timer', timer.checked));
  }

  updateWaitingSettingsVisual(); // Run once to set initial state
});

// --- PLAY VS BOTS / PRACTICE MATCH SETUP ---
// These are two distinct things: "Play vs Bots" is a normal match (real deal, no
// hints) against bots filling the other seats. "Practice Match" is a scripted
// learning mode — favorable cards plus move-by-move suggestions. They share the
// same "create a private room, then auto fill+start" mechanic, but must never be
// conflated: isPractice controls the favorable deal server-side, and only the
// practice flow should ever set it true.

document.getElementById('play-bots-btn').addEventListener('click', startBotMatch);
document.getElementById('practice-match-btn').addEventListener('click', startAssistMode);

let assistMode = false;
let isBotSession = false;

function startBotMatch() {
  if (roomCode) {
    return;
  }
  const usernameInput = document.getElementById('username-input');
  const username = usernameInput.value.trim();
  if (!username) {
    showError('lobby-error', 'Please enter a username.');
    playSound('error');
    return;
  }
  isBotSession = true;
  socket.emit('create_room', {
    playerName: username,
    token: reconnectToken,
    deviceId: deviceId,
    isPublic: false,
    assistMode: false,
    isPractice: false,
    timerEnabled: true,
  });
}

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
    deviceId: deviceId,
    isPublic: false,
    assistMode: true,
    isPractice: true,
    timerEnabled: false,
  });
  const hasTriedPractice = localStorage.getItem('hasAttemptedPractice');
  if (!hasTriedPractice) {
    htpCurrent = 0;
    renderHtpSlide();
    document.getElementById('htp-overlay').style.display = 'flex';
  }
}

function triggerYourTurn(playerId) {
  if (yourTurnSoundPlayedFor === playerId) return;
  yourTurnSoundPlayedFor = playerId;
  playSound('yourTurn');

  const handContainer = document.getElementById('hand-area')?.parentElement;
  if (!handContainer) return;
  const existing = document.getElementById('your-turn-popup');
  if (existing) existing.remove();

  const popup = document.createElement('div');
  popup.id = 'your-turn-popup';
  popup.textContent = '🎴 Your Turn!';
  popup.style.cssText = `
    position: absolute; bottom: 115%; left: 50%;
    transform: translateX(-50%) translateY(20px) scale(0.85);
    background: linear-gradient(135deg, #4f46e5, #22c55e);
    color: white; padding: 12px 28px; border-radius: 14px;
    font-size: 16px; font-weight: 800; z-index: 1001;
    white-space: nowrap; box-shadow: 0 8px 24px rgba(79,70,229,0.45);
    pointer-events: none; letter-spacing: -0.01em;
    animation: yourTurnPop 0.45s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards;
  `;
  handContainer.style.position = 'relative';
  handContainer.appendChild(popup);
  setTimeout(() => {
    if (popup.parentNode) {
      popup.style.animation = 'yourTurnFadeOut 0.35s ease forwards';
      setTimeout(() => popup.remove(), 350);
    }
  }, 2000);
}

function showTimerStatusToast(message) {
  const existing = document.getElementById('timer-status-toast');
  if (existing) existing.remove();
  const toast = document.createElement('div');
  toast.id = 'timer-status-toast';
  toast.textContent = message;
  toast.style.cssText = `
    position: fixed; top: 18px; left: 50%; transform: translateX(-50%);
    background: var(--footer-bg); color: var(--text-main);
    border: 1px solid rgba(128,128,128,0.25); padding: 9px 20px;
    border-radius: 10px; font-size: 13px; font-weight: 600;
    z-index: 9999; white-space: nowrap;
    box-shadow: 0 4px 16px rgba(0,0,0,0.18);
    animation: timerStatusSlide 2.8s ease forwards; pointer-events: none;
  `;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 2800);
}

// --- SOCKET EVENTS ---

socket.on('connect', () => {
  console.log('Connected to server!');
  if (reconnectToken && getActiveGameSession()) {
    socket.emit('reconnect_player', reconnectToken);
  }
});

socket.on('room_created', ({ code, player, assistMode: serverAssist }) => {
  resetGameUI();
  assistMode = serverAssist;
  roomCode = code;
  myPlayerId = player.id;
  hostId = player.id;
  isRoomPublic = pendingMatchmakingCreate;
  pendingMatchmakingCreate = false;
  document.getElementById('display-room-code').textContent = code;
  document.getElementById('player-count').textContent = 1;
  renderWaitingPlayers([{ id: player.id, name: player.name }]);
  updateStartButton([{ id: player.id, name: player.name }]);
  showScreen('waiting');
  if (isPracticeSession) {
    localStorage.setItem('hasAttemptedPractice', 'true');
    setTimeout(() => {
      socket.emit('fill_and_start', { code, assistMode: true, perfectBotPlays: false, timerEnabled: false });
      isPracticeSession = false;
    }, 400);
  } else if (isBotSession) {
    setTimeout(() => {
      socket.emit('fill_and_start', { code, assistMode: false, perfectBotPlays: false, timerEnabled: true });
      isBotSession = false;
    }, 400);
  }
});

socket.on('join_ack', ({ code, player, isPublic }) => {
  resetGameUI();
  roomCode = code;
  myPlayerId = player.id;
  isRoomPublic = !!isPublic;
  document.getElementById('display-room-code').textContent = code;
  showScreen('waiting');
});

socket.on('player_joined', ({ players, hostId: newHostId }) => {
  hostId = newHostId;
  
  // Update Lobby
  renderWaitingPlayers(players);
  const activePlayers = players.filter(p => p.status !== 'disconnected');
  document.getElementById('player-count').textContent = activePlayers.length;
  updateStartButton(players);

  // Fix the "Undefined" Cards
  if (currentGameState) {
    // Merge the new data into the old state so we don't lose cardCount
    currentGameState.players = currentGameState.players.map(oldP => {
      const newP = players.find(p => p.id === oldP.id);
      if (newP) {
        return {
          ...oldP, // Keep cardCount, passed status, etc.
          name: newP.name, // Update to the new name (or .cyn)
          status: newP.status,
          isBot: newP.isBot
        };
      }
      return oldP;
    });

    renderGame(); 
  }
});

socket.on('find_match_result', ({ found, code, player, hostId: serverHostId }) => {
  if (!found) {
    hideError('lobby-error');
    const username = document.getElementById('username-input').value.trim();
    pendingMatchmakingCreate = true;
    socket.emit('create_room', { 
      playerName: username, 
      token: reconnectToken, 
      deviceId: deviceId, 
      isPublic: true,
      timerEnabled: true,
    });
    return;
  }
  resetGameUI();
  roomCode = code;
  myPlayerId = player.id;
  hostId = (serverHostId !== undefined) ? serverHostId : 0;
  isRoomPublic = true;
  document.getElementById('display-room-code').textContent = code;
  showScreen('waiting'); 
  hideError('lobby-error');
});

socket.on('game_started', ({ hand, currentPlayerIndex, turnOrder: order, players, timerEnabled: te }) => {
  setActiveGameSession(true);
  timerEnabled = te ?? true;
  myHand = hand;
  turnOrder = order;
  currentGameState = { currentPlayerIndex, players, currentPlay: null, currentPlayIsBomb: false, lastSetWinnerId: null };
  showScreen('game');
  renderGame();

  const activePlayerId = order[currentPlayerIndex];
  timerCurrentPlayerId = activePlayerId;
  const isMine = (activePlayerId === myPlayerId);

  if (timerEnabled) {
    updateVisualTimer(true, isMine, 30);
  } else {
    updateVisualTimer(false);
  }

  prevTimerActive = timerEnabled;
  if (isMine) {
    yourTurnSoundPlayedFor = null;
    triggerYourTurn(activePlayerId);
  }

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

socket.on('game_update', ({ hand, currentPlayerIndex, turnOrder: order, currentPlay, currentPlayIsBomb, lastPlays, lastSetWinnerId, players, gameOver, winner, timerEnabled: te, lastTimedOutPlayerId, timerActive, turnRemainingSeconds }) => {
  if (te !== undefined) timerEnabled = te;
  const prevPlayerIndex = currentGameState ? currentGameState.currentPlayerIndex : null;
  const prevPlay = currentGameState ? currentGameState.currentPlay : null;
  const prevTurnOrder = turnOrder.length ? [...turnOrder] : order;
  const tableJustCleared = (prevPlay !== null && currentPlay === null);

  myHand = hand;
  turnOrder = order;
  currentGameState = { currentPlayerIndex, currentPlay, currentPlayIsBomb, lastPlays, lastSetWinnerId, players, gameOver, winner };

  if (gameOver) {
    // Generate a fresh token for the next game
    reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
    localStorage.setItem('reconnectToken', reconnectToken);

    if (!winGameSoundPlayed) {
      winGameSoundPlayed = true;
      playSound('winGame');
    }
    renderGame();
    showTlGameoverBanner(winner);
    prevLastSetWinnerId = lastSetWinnerId;
    prevPlayers = players.map(p => ({ ...p }));

    // Stop timer completely on game end
    updateVisualTimer(false);
    if (turnTimerInterval) {
      clearInterval(turnTimerInterval);
      turnTimerInterval = null;
    }

    // Let the final play sit on screen for a beat before cutting to the summary screen
    if (gameOverTransitionTimer) clearTimeout(gameOverTransitionTimer);
    gameOverTransitionTimer = setTimeout(() => {
      gameOverTransitionTimer = null;
      showGameOverScreen(winner);
    }, GAME_OVER_TRANSITION_DELAY_MS);

    return;
  }

  // ================================================================
  // SOUND LOGIC
  // All sound decisions are made here, in one place, before any render.
  // ================================================================

  const prevPlayerId = prevPlayerIndex !== null ? prevTurnOrder[prevPlayerIndex] : null;
  const wasMyTurn = prevPlayerId === myPlayerId;
  const nowMyTurn = turnOrder[currentPlayerIndex] === myPlayerId;

  // Did the table actually change? (ignores set clears — those are handled separately)
  const tableChanged = currentPlay !== null && (
    !prevPlay ||
    currentPlay.length !== prevPlay.length ||
    currentPlay.some((c, i) => c.value !== prevPlay[i]?.value)
  );

  // --- 1. CARD PLAY SOUNDS ---
  if (tableChanged) {
    if (wasMyTurn) {
      // Your own play confirmed
      playSound(pendingPlayIsBomb ? 'playBomb' : 'playCards');
    } else if (prevPlayerId !== null) {
      // Opponent played
      playSound(currentPlayIsBomb ? 'playBomb' : 'playCards');
    }
  }
  // Always reset pendingPlayIsBomb after processing a state update
  pendingPlayIsBomb = false;

  // --- 2. PASS SOUND (opponents only — your own pass plays on button click) ---
  let playersWhoJustPassed = [];
  if (prevPlayers) {
    players.forEach(p => {
      const old = prevPlayers.find(op => op.id === p.id);
      if (!old) return;
      if (!old.passed && p.passed && p.id !== myPlayerId) {
        playersWhoJustPassed.push(p.id);
      }
    });
  }
  if (playersWhoJustPassed.length > 0) {
    playSound('passSet');
  }

  // --- 3. SET WIN + BOMB DELAY LOGIC ---
  // A set win sound plays when lastSetWinnerId changes OR the table just cleared.
  // Bomb plays get a 1.5s visual delay before we show the set win crown.
  const setWinnerChanged = lastSetWinnerId !== null &&
    (lastSetWinnerId !== prevLastSetWinnerId || tableJustCleared);

  if (tableChanged && currentPlayIsBomb) {
    // Bomb just landed — show pink glow immediately
    bombPlayerId = prevPlayerId;
    bombDelay = true;
    renderGame();

    setTimeout(() => {
      bombDelay = false;
      bombPlayerId = null;

      if (setWinnerChanged) {
        // Bomb cleared a set — show set winner crown after delay
        const now = Date.now();
        if (now - lastWinSetSoundTime > 1000) {
          playSound('winSet');
          lastWinSetSoundTime = now;
        }
        setWinDelay = true;
        renderGame();
        setTimeout(() => { setWinDelay = false; renderGame(); }, 1500);
      } else {
        renderGame();
      }
    }, 1500);

  } else if (setWinnerChanged) {
    // Normal set win (no bomb involved)
    const now = Date.now();
    if (now - lastWinSetSoundTime > 1000) {
      playSound('winSet');
      lastWinSetSoundTime = now;
    }
    setWinDelay = true;
    renderGame();
    setTimeout(() => { setWinDelay = false; renderGame(); }, 1500);

  } else {
    renderGame();
  }

  // ================================================================
  // PASS FLOAT ANIMATIONS (visual only, not sound)
  // ================================================================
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

  // ================================================================
  // ASSIST MODE — request suggestion if it's now my turn
  // ================================================================
  const nowMyTurnFinal = turnOrder[currentPlayerIndex] === myPlayerId;
  if (assistMode && nowMyTurnFinal) {
    setTimeout(() => {
      socket.emit('request_suggestion', { code: roomCode });
    }, 300);
  }

  const activePlayerId = order[currentPlayerIndex];
  if (nowMyTurn && !wasMyTurn) {
    yourTurnSoundPlayedFor = null;
    // If a set just ended, wait for the winSet sound/animation to finish before playing yourTurn
    if (setWinnerChanged) {
      setTimeout(() => triggerYourTurn(activePlayerId), 1600);
    } else {
      triggerYourTurn(activePlayerId);
    }
  }

  prevLastSetWinnerId = lastSetWinnerId;
  prevPlayers = players.map(p => ({ ...p }));

  if (lastTimedOutPlayerId != null) {
    if (lastTimedOutPlayerId === myPlayerId) {
      showTimerPopup('⏱ Ran out of time — auto-played!', '#f59e0b');
    } else {
      const timedOutPlayer = players.find(p => p.id === lastTimedOutPlayerId);
      if (timedOutPlayer) {
        showTimerPopup(`⏱ ${escapeHtml(timedOutPlayer.name)} ran out of time`, '#f59e0b');
      }
    }
  }

// 1. Fallback to prevTimerActive if the server doesn't send timerActive every time
  const nowTimerActive = timerActive !== undefined ? timerActive : (prevTimerActive ?? false);

  // First time or state change
  if (prevTimerActive !== nowTimerActive) {
    showTimerStatusToast(nowTimerActive
      ? '⏳ Turn timer enabled'
      : '⏸ Turn timer paused');
      
    if (!nowTimerActive) {
      updateVisualTimer(false);
      timerCurrentPlayerId = null;
    } else {
      timerCurrentPlayerId = activePlayerId;
      const remaining = turnRemainingSeconds ?? 30;
      updateVisualTimer(true, activePlayerId === myPlayerId, remaining);
    }
  }

  // Normal turn switch OR a new set was won (restarting the timer for the same player)
  else if (nowTimerActive && (activePlayerId !== timerCurrentPlayerId || setWinnerChanged)) {
    timerCurrentPlayerId = activePlayerId;
    
    if (setWinnerChanged) {
      updateVisualTimer(false);
      setTimeout(() => {
        if (timerCurrentPlayerId === activePlayerId) {
          const remaining = turnRemainingSeconds ?? 30;
          updateVisualTimer(true, activePlayerId === myPlayerId, remaining);
        }
      }, 1600); // Waits for the winSet animation to finish
    } else {
      const remaining = turnRemainingSeconds ?? 30;
      updateVisualTimer(true, activePlayerId === myPlayerId, remaining);
    }
  }

  prevTimerActive = nowTimerActive;
});

socket.on('player_left', ({ players }) => {
  showError('waiting-error', 'A player left the room.');
  setTimeout(() => hideError('waiting-error'), 4000);
  renderWaitingPlayers(players);
});

socket.on('bot_replaced_player', ({ originalName, botName }) => {
  const msg = `${originalName} disconnected and was replaced by a bot`;
  showError('game-error', msg);
  setTimeout(() => hideError('game-error'), 5000);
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

socket.on('reconnect_success', ({ code, playerId, hostId: newHostId, hand, currentPlayerIndex, turnOrder: order, currentPlay, currentPlayIsBomb, lastSetWinnerId, players, lastPlays, assistMode: serverAssist, timerActive, activePlayerId, turnRemainingSeconds }) => {
  setActiveGameSession(!!hand);
  roomCode = code;
  myPlayerId = playerId;
  hostId = newHostId;
  assistMode = serverAssist;
  if(hand) {
    myHand = hand;
    turnOrder = order;
    const reconnectLastSetWinnerId = null;
    currentGameState = { currentPlayerIndex, players, currentPlay, currentPlayIsBomb: currentPlayIsBomb || false, lastSetWinnerId: reconnectLastSetWinnerId, lastPlays: lastPlays || {} };
    showScreen('game');
    renderGame();
    suggestedCards = [];
    selectedCards = [];
    if (assistMode && turnOrder?.[currentPlayerIndex] === myPlayerId) {
      setTimeout(() => {
        socket.emit('request_suggestion', { code });
      }, 300);
    }
    const nowActive = timerActive ?? false;
    prevTimerActive = nowActive;
    timerCurrentPlayerId = activePlayerId ?? null;
    if (nowActive && activePlayerId != null) {
      const remaining = turnRemainingSeconds ?? 30;
      updateVisualTimer(true, activePlayerId === myPlayerId, remaining);
    } else {
      updateVisualTimer(false);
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
  goToLobby();
});

socket.on('error', (msg) => {
  const active = document.querySelector('.screen.active');
  const screenId = active ? active.id : '';

  if (screenId === 'screen-game') {
    showHandError(msg); 
    
    pendingPlayIsBomb = false;
    renderGame(); // Re-renders to make sure buttons are in the right state
  } else {
    // Fallback for lobby/waiting errors
    if (screenId === 'screen-lobby') showError('lobby-error', msg);
    else if (screenId === 'screen-waiting') showError('waiting-error', msg);
    playSound('error');
  }
});

// --- ACTIONS ---

function checkName() {
    const input = document.getElementById('username-input');
    const val = input.value.trim();
    
    if (!val) {
        // 1. Scroll to the top so they see the input
        window.scrollTo({ top: 0, behavior: 'smooth' });
        
        // 2. Focus and highlight
        input.focus();
        input.style.outline = "3px solid #ef4444";
        input.style.backgroundColor = "rgba(239, 68, 68, 0.1)";
        
        // 3. Show error near the button
        showError('lobby-error', '⚠️ You must enter a name first!');
        setTimeout(() => hideError('lobby-error'), 3000);
        
        // Reset highlights after a delay
        setTimeout(() => {
            input.style.outline = "";
            input.style.backgroundColor = "";
        }, 2000);
        
        return false;
    }
    return true;
}

document.getElementById('create-btn').addEventListener('click', () => {
  if (checkName()) {
    const username = document.getElementById('username-input').value.trim();
    if (!username) {
      showError('lobby-error', 'Please enter a username.');
      playSound('error');
      return;
    }

    hideError('lobby-error');

    reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
    localStorage.setItem('reconnectToken', reconnectToken);

    // Private rooms only from here — hints, bot strength, and the timer are
    // set from the waiting room once everyone's in, not at creation time.
    socket.emit('create_room', { 
      playerName: username, 
      token: reconnectToken, 
      deviceId: deviceId,
      isPublic: false,
      isPractice: false,
      timerEnabled: true,
    });
  }
});

document.getElementById('find-match-btn').addEventListener('click', () => {
  if (checkName()) {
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
    reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
    localStorage.setItem('reconnectToken', reconnectToken);
    socket.emit('find_match', { playerName: username, token: reconnectToken, deviceId: deviceId });
    setTimeout(() => {
      btn.disabled = false;
      btn.textContent = 'Find Match';
    }, 1000);
  }
});

document.getElementById('join-btn').addEventListener('click', () => {
  if (checkName()) {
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
    socket.emit('join_room', { code, playerName: username, token: reconnectToken, deviceId: deviceId });
  }
});

document.getElementById('start-btn').addEventListener('click', () => {
  const startBtn = document.getElementById('start-btn');
  const settings = {
    assistMode: document.getElementById('assist-mode-toggle').checked,
    perfectBotPlays: document.getElementById('perfect-bots-toggle').checked,
    timerEnabled: document.getElementById('timer-toggle').checked,
  };
  if (startBtn.dataset.mode === 'fill') {
    if (startBtn.dataset.armed === 'true') {
      socket.emit('fill_and_start', { code: roomCode, ...settings });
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
    socket.emit('start_game', { code: roomCode, ...settings });
  }
});

document.getElementById('leave-lobby-btn').addEventListener('click', () => {
  socket.emit('leave_lobby', roomCode);
  goToLobby();
});

document.getElementById('play-btn').addEventListener('click', () => {
  if (selectedCards.length === 0) return;
  const sortedSelected = [...selectedCards].sort((a, b) => a.value - b.value);
  pendingPlayIsBomb = isBombPlay(sortedSelected);
  socket.emit('play_cards', { code: roomCode, cards: sortedSelected });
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
      const isHost = player.id === hostId && !isRoomPublic;
      const iAmHost = myPlayerId === hostId && !isRoomPublic;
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
  const hostSettings = document.getElementById('host-settings');

  if (isRoomPublic) {
    // Public matches auto-start once full — no manual start, no settings panel.
    startBtn.style.display = 'none';
    if (hostSettings) hostSettings.style.display = 'none';
    return;
  }

  if (myPlayerId !== hostId) {
    startBtn.style.display = 'none';
    if (hostSettings) hostSettings.style.display = 'none';
    return;
  }

  if (hostSettings) hostSettings.style.display = 'block';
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
    const isDisconnectedHuman = p.status === 'disconnected' && !p.isBot;

    box.className =
      'other-player-box'
      + (isDisconnectedHuman ? ' disconnected' : '')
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
    const sortedPlay = [...currentPlay].sort((a, b) => a.value - b.value);

    if (currentGameState.gameOver) {
      sortedPlay.forEach(card => {
        const el = makeCardEl(card, false, false);
        el.classList.add('highlight-winner');
        tableArea.appendChild(el);
      });
    } else if (currentPlayIsBomb) {
      sortedPlay.forEach(card => {
        const el = makeCardEl(card, false, false);
        el.classList.add('highlight-bomb');
        tableArea.appendChild(el);
      });
    } else {
      const topValue = Math.max(...currentPlay.map(c => c.value));
      const hue = Math.round(185 - (185 * topValue / 51));
      const borderColor = `hsl(${hue}, 80%, 48%)`;
      const glowColor = `hsla(${hue}, 80%, 48%, 0.6)`;
      sortedPlay.forEach(card => {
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

  const isOpeningMove = currentGameState &&
  currentGameState.currentPlay === null &&
  myHand.some(c => c.rank === '3' && c.suit === 'spades') &&
  currentGameState.players.every(p => p.cardCount === 13);

  myHand.forEach(card => {
    const isSelected = selectedCards.some(c => c.value === card.value);
    const isSuggested = suggestedCards.some(c => c.value === card.value);
    const cardEl = makeCardEl(card, isSelected, !isMyTurn);
    if (isSuggested && isMyTurn && assistMode) {
      cardEl.style.borderBottom = '4px solid #22c55e';
      cardEl.style.boxShadow = '0 4px 12px rgba(34,197,94,0.45)';
    }

    // Starting Card Highlight (Purple)
    // A move is only the "Opening" if the 3 of Spades is still in someone's hand
    if (isOpeningMove && card.rank === '3' && card.suit === 'spades') {
      cardEl.style.borderBottom = '4px solid #8b5cf6'; // Purple highlight
      cardEl.style.boxShadow = '0 4px 12px rgba(139, 92, 246, 0.45)';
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
    
    if (selectedCards.length > 0) {
      // If playing the 3 of spades on turn 1, make the button special
      const playingThree = selectedCards.some(c => c.rank === '3' && c.suit === 'spades');
      if (isOpeningMove && playingThree) {
          playBtn.textContent = "Start Game";
          playBtn.style.background = "var(--accent-blue)";
      } else {
          playBtn.textContent = `Play ${selectedCards.length} card${selectedCards.length !== 1 ? 's' : ''}`;
          playBtn.style.background = ""; // Reset to default
      }
    } else {
      playBtn.textContent = 'Select cards to play';
    }
  } else {
    playBtn.disabled = true;
    playBtn.textContent = 'Wait for turn...';
  }
}

function resetGameUI() {
  // 1. Hide Timer
  document.getElementById('game-timer-container').style.display = 'none';
  clearInterval(turnTimerInterval);
  warningPlayed = false;

  // 2. Clear Table
  const tableArea = document.getElementById('table-area');
  if (tableArea) tableArea.innerHTML = '<span style="font-size:13px;color:var(--text-main);">No cards played yet</span>';

  // 3. Clear assist hint text
  suggestedCards = [];
  const reasonEl = document.getElementById('assist-reason');
  if (reasonEl) reasonEl.style.display = 'none';
  const passBtn = document.getElementById('pass-btn');
  if (passBtn) passBtn.style.boxShadow = '';

  // 4. Reset State
  myHand = [];
  selectedCards = [];
  currentGameState = null;
  timerCurrentPlayerId = null;
  prevTimerActive = null;
  yourTurnSoundPlayedFor = null;
}

function updateVisualTimer(isActive, isMyTurn, duration = 30) {
  const container = document.getElementById('game-timer-container');
  const fill = document.getElementById('game-timer-fill');
  
  clearInterval(turnTimerInterval);
  warningPlayed = false; // Reset warning for the new turn

  if (!isActive) {
    container.style.display = 'none';
    warningPlayed = false;
    return;
  }

  container.style.display = 'block';
  const startPercent = (duration / 30) * 100; // Change width instead of speed
  fill.style.transition = 'none';
  fill.style.width = `${startPercent}%`;
  fill.style.background = isMyTurn ? '#22c55e' : 'var(--accent-blue)';

  fill.offsetHeight; // Trigger reflow
  fill.style.transition = `width ${duration}s linear`;
  fill.style.width = '0%';

  let timeLeft = duration;
  turnTimerInterval = setInterval(() => {
    timeLeft--;
    
    // Play warning at 5 seconds left
    if (timeLeft === 5 && !warningPlayed) {
      playSound('timerWarning');
      warningPlayed = true;
      fill.style.background = '#ef4444'; // Turn bar red for danger zone
      if (isMyTurn) {
        showTimerPopup('⏰ 5 seconds left!', '#ef4444');
      }
    }

    if (timeLeft <= 0) {
      clearInterval(turnTimerInterval);
      container.style.display = 'none';
    }
  }, 1000);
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

function showGameOverScreen(winner) {
  const won = winner?.id === myPlayerId;
  const winnerName = winner?.name ?? winner; // handle both object and legacy string

  const badge = document.getElementById('gameover-badge');
  badge.className = 'gameover-badge ' + (won ? 'badge-win' : 'badge-lose');
  badge.innerHTML = won
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 4H3v2a4 4 0 0 0 4 4M17 4h4v2a4 4 0 0 1-4 4"/></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="6" width="12" height="16" rx="2" transform="rotate(-8 10 14)"/><rect x="8" y="4" width="12" height="16" rx="2"/></svg>`;

  const headline = document.getElementById('gameover-headline');
  headline.textContent = won ? 'You Won!' : 'Game Over';
  headline.className = 'gameover-headline ' + (won ? 'win' : 'lose');

  document.getElementById('gameover-sub').textContent = won
    ? 'You emptied your hand first.'
    : `${winnerName} emptied their hand first.`;

  const players = currentGameState?.players || [];
  const sorted = [...players].sort((a, b) => (a.cardCount ?? 0) - (b.cardCount ?? 0));
  document.getElementById('gameover-stats').innerHTML = sorted.map(p => `
    <div class="gameover-stat-row">
      <span>${escapeHtml(p.name)}${p.id === myPlayerId ? ' (You)' : ''}${p.id === winner?.id ? ' — Winner' : ''}</span>
      <span>${p.cardCount ?? 0} cards left</span>
    </div>
  `).join('');

  showScreen('gameover');
}

document.getElementById('gameover-find-btn').addEventListener('click', () => {
  goToLobby();
  setTimeout(() => {
    const username = document.getElementById('username-input').value.trim();
    if (!username) return;
    const btn = document.getElementById('find-match-btn');
    btn.disabled = true;
    btn.textContent = 'Searching...';
    reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
    localStorage.setItem('reconnectToken', reconnectToken);
    socket.emit('find_match', { playerName: username, token: reconnectToken, deviceId: deviceId });
    setTimeout(() => {
      btn.disabled = false;
      btn.textContent = 'Find Match';
    }, 1000);
  }, 50);
});

document.getElementById('gameover-lobby-btn').addEventListener('click', () => {
  goToLobby();
});

// --- UTILS ---

function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('screen-' + name).classList.add('active');

  const quickRulesBtn = document.getElementById('quick-rules-btn');

  // Quick rules strip only shows on game screen, and the button is only enabled on game screen
  if (name === 'game') {
    const strip = document.getElementById('quick-rules-strip');
    if (strip) strip.style.display = 'block';
    if (quickRulesBtn) quickRulesBtn.disabled = false;
  } else {
    if (quickRulesBtn) quickRulesBtn.disabled = true;
  }

  if (name === 'waiting') updateWaitingSettingsVisual();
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
  if (!cards || cards.length < 4) return false;
  
  // Quad (4 of a kind)
  if (cards.length === 4 && cards.every(c => c.rank === cards[0].rank)) return true;
  
  // 3+ Consecutive Pairs (6, 8, or 10 cards)
  if (cards.length >= 6 && cards.length % 2 === 0) {
    const sorted = [...cards].sort((a, b) => a.value - b.value);
    // Check if every two cards are a pair
    for (let i = 0; i < sorted.length; i += 2) {
      if (sorted[i].rank !== sorted[i + 1].rank) return false;
    }
    // Check if the pairs are consecutive
    for (let i = 0; i < sorted.length - 2; i += 2) {
      if (sorted[i+2].value - sorted[i].value !== 4) return false; // In our value system, next rank is +4
    }
    return true;
  }
  return false;
}

function escapeHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// --- HAND ERROR UI ---
function showHandError(message) {
    const existing = document.getElementById('hand-error-popup');
    if (existing) existing.remove();

    // Target the container of the hand area
    const handContainer = document.getElementById('hand-area').parentElement;
    const errorPopup = document.createElement('div');
    errorPopup.id = 'hand-error-popup';
    
    errorPopup.style.cssText = `
        position: absolute;
        bottom: 115%;
        left: 50%;
        transform: translateX(-50%);
        background: #fee2e2;
        color: #dc2626;
        border: 1px solid #fca5a5;
        padding: 10px 18px;
        border-radius: 12px;
        font-size: 13px;
        font-weight: 700;
        z-index: 1000;
        white-space: nowrap;
        box-shadow: 0 8px 20px rgba(220, 38, 38, 0.25);
        animation: errorPop 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    `;
    
    errorPopup.innerHTML = `⚠️ ${message}`;
    
    handContainer.style.position = 'relative';
    handContainer.appendChild(errorPopup);

    playSound('error');

    setTimeout(() => {
        if (errorPopup) {
            errorPopup.style.opacity = '0';
            errorPopup.style.transition = 'opacity 0.4s ease';
            setTimeout(() => errorPopup.remove(), 400);
        }
    }, 2800);
}

// Add the keyframes once if they don't exist
if (!document.getElementById('hand-error-style')) {
  const style = document.createElement('style');
  style.id = 'hand-error-style';
  style.textContent = `
    @keyframes errorPop {
      0% { transform: translateX(-50%) translateY(15px); opacity: 0; }
      50% { transform: translateX(-48%) translateY(0); } /* Slight shake */
      70% { transform: translateX(-52%) translateY(0); } /* Slight shake */
      100% { transform: translateX(-50%) translateY(0); opacity: 1; }
    }
    @keyframes yourTurnPop {
      0%   { opacity: 0; transform: translateX(-50%) translateY(20px) scale(0.85); }
      40%  { opacity: 1; transform: translateX(-50%) translateY(-6px) scale(1.08); }
      65%  { transform: translateX(-50%) translateY(2px) scale(0.98); }
      80%  { transform: translateX(-50%) translateY(-2px) scale(1.02); }
      100% { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
    }
    @keyframes yourTurnFadeOut {
      0%   { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
      100% { opacity: 0; transform: translateX(-50%) translateY(-12px) scale(0.95); }
    }
    @keyframes timerStatusSlide {
      0%   { opacity: 0; transform: translateX(-50%) translateY(-8px); }
      15%  { opacity: 1; transform: translateX(-50%) translateY(0); }
      80%  { opacity: 1; transform: translateX(-50%) translateY(0); }
      100% { opacity: 0; transform: translateX(-50%) translateY(-8px); }
    }
  `;
  document.head.appendChild(style);
}

function showTimerPopup(message, color = '#f59e0b') {
  const existing = document.getElementById('timer-popup');
  if (existing) existing.remove();

  const handContainer = document.getElementById('hand-area')?.parentElement;
  if (!handContainer) return;

  const popup = document.createElement('div');
  popup.id = 'timer-popup';
  popup.style.cssText = `
    position: absolute;
    bottom: 115%;
    left: 50%;
    transform: translateX(-50%);
    background: ${color === '#ef4444' ? '#fee2e2' : '#fef3c7'};
    color: ${color};
    border: 1px solid ${color};
    padding: 10px 18px;
    border-radius: 12px;
    font-size: 13px;
    font-weight: 700;
    z-index: 1000;
    white-space: nowrap;
    box-shadow: 0 8px 20px rgba(0,0,0,0.15);
    animation: errorPop 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
  `;
  popup.textContent = message;
  handContainer.style.position = 'relative';
  handContainer.appendChild(popup);

  setTimeout(() => {
    if (popup.parentNode) {
      popup.style.opacity = '0';
      popup.style.transition = 'opacity 0.4s ease';
      setTimeout(() => popup.remove(), 400);
    }
  }, 2500);
}

function goToLobby() {
  setActiveGameSession(false);
  reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
  localStorage.setItem('reconnectToken', reconnectToken);
  roomCode = null;
  myPlayerId = null;
  hostId = null;
  myHand = [];
  selectedCards = [];
  currentGameState = null;
  isMyTurn = false;
  assistMode = false;
  prevTimerActive = null;
  yourTurnSoundPlayedFor = null;
  winGameSoundPlayed = false;
  showScreen('lobby');
}