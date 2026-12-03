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
let timerPausedForDisconnect = false; // true only while the timer is stopped for a disconnected player
let lastWinSetSoundTime = 0;
let timerCurrentPlayerId = null;
let prevTimerActive = null;
let yourTurnSoundPlayedFor = null;
let winGameSoundPlayed = false;
let gameOverTransitionTimer = null;
const GAME_OVER_TRANSITION_DELAY_MS = 3400;

function showSetWinToast(winnerId, players) {
  if (winnerId === myPlayerId) showToast('YOU WON THE SET', 'banner mine', 1600);
  else showToast(`${(players.find(p => p.id === winnerId)?.name ?? 'Someone').toUpperCase()} LEADS NEXT`, 'banner theirs', 1600);
}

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
function updateToggleVisual(prefix, isChecked) {
  const track = document.getElementById(`${prefix}-track`);
  const thumb = document.getElementById(`${prefix}-thumb`);
  if (!track || !thumb) return;
  track.style.background = isChecked ? '#4f46e5' : '#1b1c3a';
  thumb.style.transform = isChecked ? 'translateX(20px)' : 'translateX(0)';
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

// Small pop-up just above your hand (your turn / errors / timer warnings)
function showHandPop(id, text, kind, ms) {
  const panel = document.getElementById('my-player-card');
  if (!panel) return;
  const old = document.getElementById(id);
  if (old) old.remove();
  const pop = document.createElement('div');
  pop.id = id;
  pop.className = 'tl-pop ' + kind;
  pop.textContent = text;
  panel.appendChild(pop);
  setTimeout(() => {
    pop.classList.add('fade');
    setTimeout(() => pop.remove(), 350);
  }, ms);
}

function triggerYourTurn(playerId) {
  if (yourTurnSoundPlayedFor === playerId) return;
  yourTurnSoundPlayedFor = playerId;
  playSound('yourTurn');
  showHandPop('your-turn-popup', 'YOUR TURN', 'turn', 2000);
}

function showTimerStatusToast(message) {
  showToast(message, 'info', 2600);
}

let toastTimer = null;
function showToast(text, kind, ms = 2200) {
  const el = document.getElementById('tl-toast');
  if (!el) return;
  el.textContent = text;
  el.className = 'tl-toast ' + kind;
  void el.offsetWidth;
  el.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), ms);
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
  timerPausedForDisconnect = false;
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
        showSetWinToast(lastSetWinnerId, players);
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
    showSetWinToast(lastSetWinnerId, players);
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
    const box = document.querySelector(`.tl-seat[data-player-id="${id}"]`);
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
    // The timer always stops on a bot's turn and at game over; that's normal, so no toast.
    // Only announce a real pause (a player disconnected mid-turn) and when it resumes after one.
    const activeIsBot = !!players.find(p => p.id === activePlayerId)?.isBot;
    if (!nowTimerActive && timerEnabled && !gameOver && !activeIsBot) {
      showTimerStatusToast('Turn timer paused — waiting for a player to reconnect');
      timerPausedForDisconnect = true;
    } else if (nowTimerActive && timerPausedForDisconnect) {
      showTimerStatusToast('Turn timer back on');
      timerPausedForDisconnect = false;
    }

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
  showToast(`${originalName} disconnected and was replaced by a bot`, 'info', 4000);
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
  syncHandClasses();
  updateReadout();
  document.getElementById('play-btn').disabled = true;
});

document.getElementById('pass-btn').addEventListener('click', () => {
  socket.emit('pass_turn', roomCode);
  playSound('passSet');
  selectedCards = [];
  suggestedCards = [];
  const passBtn = document.getElementById('pass-btn');
  passBtn.classList.remove('hint-pass');
  passBtn.disabled = true;
  renderHand();
});

// EXIT asks once, then leaves the match. Leaving works like closing the tab:
// the server gives your seat to a bot if you don't come back.
document.getElementById('exit-game-btn').addEventListener('click', () => {
  const btn = document.getElementById('exit-game-btn');
  if (!exitArmed) {
    exitArmed = true;
    btn.textContent = 'LEAVE?';
    setTimeout(() => { exitArmed = false; btn.textContent = 'EXIT'; }, 3000);
    return;
  }
  exitArmed = false;
  btn.textContent = 'EXIT';
  socket.disconnect();
  goToLobby();
  socket.connect();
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
      slot.style.opacity = isDisconnected ? '0.45' : '1';
      slot.innerHTML = `
        <span class="player-name">${escapeHtml(player.name)}${isMe ? ' (you)' : ''}</span>
        ${isDisconnected ? '<span class="reconnecting">Reconnecting...</span>' : ''}
        ${isHost ? '<span class="host-badge">Host</span>' : ''}
        ${iAmHost && !isMe ? `
          <button class="promote-btn" data-id="${player.id}">Host</button>
          <button class="kick-btn" data-id="${player.id}">Kick</button>
        ` : ''}
      `;
    } else {
      slot.classList.add('empty-seat');
      slot.textContent = 'Open seat';
    }
    list.appendChild(slot);
  }

  // Kick and promote ask "Sure?" first
  list.querySelectorAll('.kick-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.armed === 'true') {
        socket.emit('kick_player', { code: roomCode, targetPlayerId: parseInt(btn.dataset.id) });
      } else {
        btn.dataset.armed = 'true';
        btn.textContent = 'Sure?';
        setTimeout(() => { btn.dataset.armed = 'false'; btn.textContent = 'Kick'; }, 3000);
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
        setTimeout(() => { btn.dataset.armed = 'false'; btn.textContent = 'Host'; }, 3000);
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
    startBtn.textContent = 'Fill with bots & start';
    startBtn.dataset.mode = 'fill';
    startBtn.dataset.armed = 'false';
  }
}

let suggestedCards = [];
function highlightSuggestedPlay(play, reason) {
  suggestedCards = play || [];
  suggestionReason = reason || '';
  renderHand();
  document.getElementById('pass-btn').classList.toggle('hint-pass', !play || play.length === 0);
}

// --- PLAY RULES (copied from the server's gameLogic.js; used only for the readout) ---
// The server still checks every play. This just tells you what you've selected.
const TL_RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const rankIdx = c => TL_RANKS.indexOf(c.rank);
const tlSorted = cards => [...cards].sort((a, b) => a.value - b.value);
function tlIsPair(c) { return c.length === 2 && c[0].rank === c[1].rank; }
function tlIsTriple(c) { return c.length === 3 && c.every(x => x.rank === c[0].rank); }
function tlIsSequence(c) {
  if (c.length < 3 || c.some(x => x.rank === '2')) return false;
  const s = tlSorted(c);
  for (let i = 1; i < s.length; i++) if (rankIdx(s[i]) - rankIdx(s[i - 1]) !== 1) return false;
  return true;
}
function tlIsQuad(c) { return c.length === 4 && c.every(x => x.rank === c[0].rank); }
function tlIsConsecPairs(c) {
  if (c.length < 6 || c.length % 2 !== 0) return false;
  const s = tlSorted(c);
  for (let i = 0; i < s.length; i += 2) if (s[i].rank !== s[i + 1].rank) return false;
  for (let i = 2; i < s.length; i += 2) if (rankIdx(s[i]) - rankIdx(s[i - 2]) !== 1) return false;
  return true;
}
function tlBombTier(c) {
  if (c.length >= 8 && tlIsConsecPairs(c)) return 3;
  if (tlIsQuad(c)) return 2;
  if (c.length === 6 && tlIsConsecPairs(c)) return 1;
  return 0;
}
function tlPlayType(c) {
  if (c.length === 1) return 'single';
  if (tlIsPair(c)) return 'pair';
  if (tlIsTriple(c)) return 'triple';
  if (tlIsSequence(c)) return 'sequence';
  if (tlIsQuad(c)) return 'four-of-a-kind';
  if (c.length === 6 && tlIsConsecPairs(c)) return 'three-consecutive-pairs';
  if (c.length >= 8 && tlIsConsecPairs(c)) return 'four-plus-consecutive-pairs';
  return null;
}
const tlTop = c => c.reduce((b, x) => x.value > b.value ? x : b);
function tlBeats(play, current) {
  const t = tlPlayType(play), ct = tlPlayType(current);
  if (!t) return false;
  const pb = tlBombTier(play), cb = tlBombTier(current);
  if (!pb && !cb) {
    if (t !== ct) return false;
    if (t === 'sequence' && play.length !== current.length) return false;
    return tlTop(play).value > tlTop(current).value;
  }
  if (!pb && cb) return false;
  if (pb && !cb) {
    const two = n => current.length === n && current.every(x => x.rank === '2');
    if (pb === 1) return two(1);
    if (pb === 2) return two(1) || two(2);
    return two(1) || two(2) || two(3);
  }
  if (pb !== cb) return pb > cb;
  if (pb === 3 && play.length !== current.length) return play.length > current.length;
  return tlTop(play).value > tlTop(current).value;
}
const SUIT_SYMBOL = { spades: '♠', clubs: '♣', diamonds: '♦', hearts: '♥' };
function describePlay(cards, short = false) {
  const t = tlPlayType(cards);
  const s = tlSorted(cards);
  const r = s[0].rank, top = s[s.length - 1];
  switch (t) {
    case 'single': return `${top.rank}${SUIT_SYMBOL[top.suit]}`;
    case 'pair': return `pair of ${r}s`;
    case 'triple': return `three ${r}s`;
    case 'sequence': return short ? `run to ${top.rank}` : `run of ${cards.length} to ${top.rank}`;
    case 'four-of-a-kind': return `four ${r}s`;
    case 'three-consecutive-pairs': return `3 pairs ${r} to ${top.rank}`;
    case 'four-plus-consecutive-pairs': return `${cards.length / 2} pairs ${r} to ${top.rank}`;
    default: return null;
  }
}
function heatColors(cards) {
  const topValue = Math.max(...cards.map(c => c.value));
  const hue = Math.round(185 - (185 * topValue / 51));
  return { heat: `hsl(${hue}, 85%, 55%)`, glow: `hsla(${hue}, 85%, 55%, 0.45)` };
}

let suggestionReason = '';
let lastTableKey = null;
let exitArmed = false;

function cardMarkup(card) {
  const red = card.suit === 'diamonds' || card.suit === 'hearts';
  return `<div class="tl-card${red ? ' red' : ''}" data-value="${card.value}"><span class="r">${card.rank}</span><span class="s">${SUIT_SYMBOL[card.suit]}</span></div>`;
}

function seatMarkup(p, currentPlayerId) {
  const gs = currentGameState;
  const isDc = p.status === 'disconnected' && !p.isBot;
  const isTurn = !setWinDelay && !bombDelay && !gs.gameOver && p.id === currentPlayerId;
  const low = p.cardCount > 0 && p.cardCount <= 2;
  const last = gs.lastPlays?.[p.id];
  const isLastPlay = last && gs.currentPlay && last.length === gs.currentPlay.length && last.every((c, i) => c.value === gs.currentPlay[i]?.value || gs.currentPlay.some(x => x.value === c.value));
  let tag = '';
  if (gs.gameOver && gs.winner?.id === p.id) tag = '<span class="tl-seat-tag tag-lead">WINNER</span>';
  else if (isDc) tag = '<span class="tl-seat-tag tag-off">OFFLINE</span>';
  else if (p.passed) tag = '<span class="tl-seat-tag tag-passed">PASSED</span>';
  else if (low) tag = `<span class="tl-seat-tag tag-left">${p.cardCount} LEFT</span>`;
  else if (isLastPlay) tag = '<span class="tl-seat-tag tag-last">LAST PLAY</span>';
  else if (gs.lastSetWinnerId === p.id && !gs.currentPlay) tag = '<span class="tl-seat-tag tag-lead">LEADS</span>';
  const backs = Array.from({ length: Math.min(p.cardCount ?? 0, 5) }, () => '<span class="tl-cb"></span>').join('');
  const cls = ['tl-seat',
    isTurn ? 'is-turn' : '', p.passed ? 'is-passed' : '', low ? 'is-low' : '', isDc ? 'is-dc' : '',
    setWinDelay && p.id === gs.lastSetWinnerId ? 'set-winner' : '',
    bombDelay && p.id === bombPlayerId ? 'bomb-player' : ''].filter(Boolean).join(' ');
  return `<div class="${cls}" data-player-id="${p.id}">
      <div class="tl-seat-head"><span class="tl-seat-name">${escapeHtml(p.name)}</span>${tag}</div>
      <div class="tl-seat-cards"><div class="tl-backs">${backs}</div><span class="tl-seat-count">${p.cardCount ?? 0}<span class="tl-seat-count-word"> card${p.cardCount === 1 ? '' : 's'}</span></span></div>
    </div>`;
}

// Long plays overlap like a fanned hand instead of shrinking until unreadable
function fitTableCards() {
  const area = document.getElementById('table-area');
  const n = area.querySelectorAll('.tl-card').length;
  if (!n) return;
  const tmax = parseFloat(getComputedStyle(area).getPropertyValue('--tmax')) || 80;
  const avail = area.clientWidth - 16;
  const fit = (avail + 8) / n - 8;               // width if cards sit side by side
  let w, ov;
  if (fit >= tmax * 0.85 || n === 1) { w = Math.min(tmax, fit); ov = 8; }
  else { w = Math.min(tmax, avail / (1 + (n - 1) * 0.55)); ov = -w * 0.45; }   // overlap 45%
  area.style.setProperty('--tw', `${Math.max(34, w).toFixed(1)}px`);
  area.style.setProperty('--ov', `${ov.toFixed(1)}px`);
}
window.addEventListener('resize', fitTableCards);

function renderTable(currentPlay, currentPlayIsBomb) {
  const gs = currentGameState;
  const felt = document.getElementById('table-felt');
  const area = document.getElementById('table-area');
  const msg = document.getElementById('table-msg');
  const key = currentPlay && currentPlay.length ? currentPlay.map(c => c.value).join(',') : '';
  felt.classList.toggle('is-bomb', !!(currentPlay && currentPlayIsBomb && !gs.gameOver));
  felt.classList.toggle('is-winner', !!gs.gameOver);

  if (key === lastTableKey) {
    area.querySelectorAll('.tl-card').forEach(el => el.classList.toggle('winner-card', !!gs.gameOver));
  } else if (!key) {
    // Table cleared: sweep the old cards off, then show the empty state
    const old = [...area.querySelectorAll('.tl-card:not(.sweeping)')];
    old.forEach(el => el.classList.add('sweeping'));
    setTimeout(() => {
      if (lastTableKey === '') area.innerHTML = '<span class="tl-empty">No cards played yet</span>';
    }, old.length ? 380 : 0);
  } else {
    const sorted = tlSorted(currentPlay);
    const { heat, glow } = heatColors(currentPlay);
    area.innerHTML = sorted.map(cardMarkup).join('');
    area.style.setProperty('--n', sorted.length);
    fitTableCards();
    area.querySelectorAll('.tl-card').forEach(el => {
      if (!currentPlayIsBomb) {
        el.style.setProperty('--heat', heat);
        el.style.setProperty('--heat-glow', glow);
      }
      if (currentPlayIsBomb) el.classList.add('bomb-card');
      if (gs.gameOver) el.classList.add('winner-card');
      el.classList.add(currentPlayIsBomb ? 'slamming' : 'landing');
    });
    if (currentPlayIsBomb && lastTableKey !== null) {
      restartClass(felt, 'quake', 500);
      const fx = document.getElementById('table-fx');
      fxBurst(fx, felt.clientWidth / 2, felt.clientHeight / 2, { count: 40, palette: ['#fca5a5', '#ef4444', '#fde68a', '#f2eee4'], spread: 150, maxSize: 7 });
    }
  }
  lastTableKey = key;

  // Who played what
  if (key) {
    const playerId = Object.keys(gs.lastPlays || {}).find(id => {
      const lp = gs.lastPlays[id];
      return lp && lp.length === currentPlay.length && lp.every(c => currentPlay.some(x => x.value === c.value));
    });
    const who = playerId !== undefined ? (Number(playerId) === myPlayerId || playerId === String(myPlayerId) ? 'You' : (gs.players.find(p => String(p.id) === String(playerId))?.name ?? 'Someone')) : 'Someone';
    const desc = describePlay(currentPlay) ?? `${currentPlay.length} cards`;
    msg.innerHTML = currentPlayIsBomb
      ? `<strong>BOMB!</strong> ${escapeHtml(who)} played ${escapeHtml(desc)}`
      : `${escapeHtml(who)} played <strong>${escapeHtml(desc)}</strong>`;
  } else if (!gs.gameOver) {
    const leader = gs.players.find(p => p.id === gs.lastSetWinnerId);
    msg.textContent = leader ? (leader.id === myPlayerId ? 'You won the set. Lead anything.' : `${leader.name} won the set and leads`) : '';
  }
}

function renderGame() {
  if (!currentGameState) return;
  const gs = currentGameState;
  const { currentPlayerIndex, currentPlay, currentPlayIsBomb, players } = gs;
  const currentPlayerId = setWinDelay ? gs.lastSetWinnerId : turnOrder[currentPlayerIndex];
  isMyTurn = !setWinDelay && !bombDelay && !gs.gameOver && turnOrder[currentPlayerIndex] === myPlayerId;
  if (!isMyTurn) { suggestedCards = []; suggestionReason = ''; }
  document.getElementById('screen-game').classList.toggle('my-turn', isMyTurn);

  // Turn line above your hand
  const statusBar = document.getElementById('status-bar');
  if (gs.gameOver) {
    statusBar.textContent = `${gs.winner?.name ?? 'Someone'} wins!`;
  } else if (isMyTurn) {
    statusBar.textContent = currentPlay && currentPlay.length
      ? `YOUR TURN · BEAT ${(describePlay(currentPlay, true) ?? 'THE TABLE').toUpperCase()} OR PASS`
      : 'YOUR TURN · LEAD ANY PLAY';
  } else {
    const cp = players.find(p => p.id === currentPlayerId);
    statusBar.textContent = setWinDelay ? `${cp?.name ?? ''} WON THE SET` : `${cp?.name ?? ''}'S TURN`;
  }

  const me = players.find(p => p.id === myPlayerId);
  const myCard = document.getElementById('my-player-card');
  myCard.classList.toggle('passed', !!me?.passed);
  myCard.classList.toggle('set-winner', setWinDelay && gs.lastSetWinnerId === myPlayerId);
  myCard.classList.toggle('bomb-player', bombDelay && bombPlayerId === myPlayerId);
  myCard.classList.toggle('active-turn', isMyTurn);

  // Seats: next player on the left, across on top, previous on the right
  const myTurnIndex = turnOrder.indexOf(myPlayerId);
  const around = [1, 2, 3].map(k => players.find(p => p.id === turnOrder[(myTurnIndex + k) % 4]));
  ['seat-left', 'seat-top', 'seat-right'].forEach((id, k) => {
    document.getElementById(id).innerHTML = around[k] ? seatMarkup(around[k], currentPlayerId) : '';
  });

  renderTable(currentPlay, currentPlayIsBomb);
  renderHand();
  document.getElementById('pass-btn').disabled = !isMyTurn || currentPlay === null || currentPlay === undefined;
}

// --- YOUR HAND ---
// Cards fan out (tilt and arc depend on how many you hold). On phones they
// split into two rows (7 + 6) until you're down to 7 or fewer.
let handKey = '';
let dragSelect = null;

function updateReadout() {
  const box = document.getElementById('play-readout');
  const gs = currentGameState;
  const table = gs?.currentPlay && gs.currentPlay.length ? gs.currentPlay : null;
  let html = '', cls = '';
  if (selectedCards.length) {
    const type = tlPlayType(selectedCards);
    if (!type) {
      const sameRankLen2 = selectedCards.length === 2 && Math.abs(rankIdx(selectedCards[0]) - rankIdx(selectedCards[1])) === 1;
      const reason = sameRankLen2 ? 'Runs need at least 3 cards'
        : (selectedCards.length >= 3 && selectedCards.some(c => c.rank === '2')) ? "Runs can't include 2s" : 'Not a legal play';
      html = `<div class="readout-main"><span class="readout-type">${selectedCards.length} CARDS</span><span class="readout-vs">${reason}</span></div>`;
      cls = 'bad';
    } else {
      const name = describePlay(selectedCards).toUpperCase();
      let vs = table ? '' : 'you lead';
      if (table) vs = tlBeats(selectedCards, table) ? `beats ${describePlay(table, true)}` : `doesn't beat ${describePlay(table, true)}`;
      if (!table && isOpeningMove() && !selectedCards.some(c => c.rank === '3' && c.suit === 'spades')) { vs = 'first play needs the 3♠'; cls = 'bad'; }
      if (table && !tlBeats(selectedCards, table)) cls = 'bad';
      html = `<div class="readout-main"><span class="readout-type">${name}</span><span class="readout-vs">${vs}</span></div>`;
    }
  } else if (isMyTurn) {
    html = `<div class="readout-main"><span class="readout-vs">${isOpeningMove() ? 'Start with the 3♠' : table ? `Select cards to beat ${describePlay(table, true)}` : 'Select cards to lead'}</span></div>`;
    cls = 'info';
  }
  if (html && assistMode && isMyTurn && suggestedCards !== null && suggestionReason) {
    html += `<button class="readout-hint" type="button" title="${escapeHtml(suggestionReason)}">HINT</button>`;
  }
  box.innerHTML = html;
  box.className = 'play-readout' + (html ? ' visible ' + cls : '');
  const hint = box.querySelector('.readout-hint');
  if (hint) hint.addEventListener('click', () => {
    selectedCards = myHand.filter(c => suggestedCards.some(s => s.value === c.value));
    if (!suggestedCards.length) showHandPop('hint-pop', 'Hint: pass this turn', 'warn', 2200);
    else showHandPop('hint-pop', suggestionReason, 'warn', 2600);
    renderHand();
  });

  const playBtn = document.getElementById('play-btn');
  const sub = document.getElementById('play-sub');
  playBtn.disabled = !isMyTurn || selectedCards.length === 0;
  if (!isMyTurn) sub.textContent = 'Wait for your turn';
  else if (!selectedCards.length) sub.textContent = 'Select cards';
  else if (isOpeningMove() && selectedCards.some(c => c.rank === '3' && c.suit === 'spades')) sub.textContent = 'Start the game';
  else sub.textContent = describePlay(selectedCards) ?? `${selectedCards.length} cards`;
}

function isOpeningMove() {
  return !!(currentGameState && currentGameState.currentPlay === null &&
    myHand.some(c => c.rank === '3' && c.suit === 'spades') &&
    currentGameState.players.every(p => p.cardCount === 13));
}

function toggleCard(card, forceTo) {
  const i = selectedCards.findIndex(c => c.value === card.value);
  const want = forceTo === undefined ? i === -1 : forceTo;
  if (want && i === -1) { selectedCards.push(card); playSound('selectCard'); }
  else if (!want && i !== -1) { selectedCards.splice(i, 1); playSound('deselectCard'); }
  else return;
  hideError('game-error');
  syncHandClasses();
  updateReadout();
}

function syncHandClasses() {
  document.querySelectorAll('#hand-area .tl-card').forEach(el => {
    const v = Number(el.dataset.value);
    el.classList.toggle('selected', selectedCards.some(c => c.value === v));
    el.classList.toggle('suggested', isMyTurn && assistMode && suggestedCards.some(c => c.value === v));
  });
}

function renderHand() {
  const handArea = document.getElementById('hand-area');
  // drop selections for cards you no longer hold
  selectedCards = selectedCards.filter(c => myHand.some(h => h.value === c.value));
  const isPhone = window.matchMedia('(max-width: 640px)').matches;
  const key = myHand.map(c => c.value).join(',') + (isPhone ? '|p' : '|d');
  if (key !== handKey) {
    handKey = key;
    const n = myHand.length;
    const rows = (isPhone && n > 7) ? [myHand.slice(0, Math.ceil(n / 2)), myHand.slice(Math.ceil(n / 2))] : [myHand];
    handArea.classList.toggle('one-row', rows.length === 1);
    handArea.innerHTML = rows.map(row => {
      const m = row.length;
      const spread = isPhone ? 0 : Math.min(28, m * 2.2);   // total tilt across the fan, in degrees
      return '<div class="hand-row">' + row.map((card, i) => {
        const t = m > 1 ? (i / (m - 1)) * 2 - 1 : 0;      // -1 .. 1 across the fan
        const rot = (t * spread / 2).toFixed(1);
        const y = (isPhone ? 0 : t * t * Math.min(30, m * 2.3)).toFixed(1);
        return cardMarkup(card).replace('<div class="tl-card', `<div style="--rot:${rot}deg;--y:${y}px" class="tl-card`);
      }).join('') + '</div>';
    }).join('');
  }
  handArea.classList.toggle('not-turn', !isMyTurn);
  document.getElementById('hand-count').textContent = `${myHand.length} card${myHand.length === 1 ? '' : 's'}${selectedCards.length ? ` · ${selectedCards.length} selected` : ''}`;
  const caption = document.querySelector('.tl-hand-caption');
  if (caption) caption.textContent = `YOUR HAND · ${myHand.length} CARDS · TAP OR SWIPE TO SELECT`;
  handArea.querySelectorAll('.tl-card').forEach(el => {
    el.classList.toggle('opener', isOpeningMove() && myHand.find(c => c.value === Number(el.dataset.value))?.rank === '3' && myHand.find(c => c.value === Number(el.dataset.value))?.suit === 'spades');
  });
  syncHandClasses();
  updateReadout();
}

// Tap a card to select it, or press and drag across several (swipe-to-select).
// The first card you touch decides whether the drag selects or deselects.
(function setupHandInput() {
  const area = document.getElementById('hand-area');
  const cardAt = (x, y) => document.elementFromPoint(x, y)?.closest('#hand-area .tl-card');
  const cardFor = el => myHand.find(c => c.value === Number(el.dataset.value));
  area.addEventListener('pointerdown', (e) => {
    if (!isMyTurn) return;
    const el = e.target.closest('.tl-card');
    if (!el) return;
    const card = cardFor(el);
    if (!card) return;
    const willSelect = !selectedCards.some(c => c.value === card.value);
    dragSelect = { to: willSelect, seen: new Set([card.value]), moved: false };
    toggleCard(card, willSelect);
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragSelect) return;
    const el = cardAt(e.clientX, e.clientY);
    if (!el) return;
    const card = cardFor(el);
    if (!card || dragSelect.seen.has(card.value)) return;
    dragSelect.seen.add(card.value);
    dragSelect.moved = true;
    if (e.cancelable) e.preventDefault();
    toggleCard(card, dragSelect.to);
  }, { passive: false });
  ['pointerup', 'pointercancel'].forEach(t => window.addEventListener(t, () => { dragSelect = null; }));
  window.addEventListener('resize', () => { handKey = ''; if (currentGameState) renderHand(); });
})();

// --- small effects (shared look with Twenty One) ---
function restartClass(el, cls, ms) {
  if (!el) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  if (ms) setTimeout(() => el.classList.remove(cls), ms);
}
function fxBurst(layer, x, y, { count, palette, spread, minSize = 2, maxSize = 6 }) {
  if (!layer || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = 18 + Math.random() * spread;
    const size = minSize + Math.random() * (maxSize - minSize);
    const c = palette[Math.floor(Math.random() * palette.length)];
    const p = document.createElement('span');
    p.className = 'fx-spark';
    p.style.cssText = `left:${x}px;top:${y}px;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;background:${c};box-shadow:0 0 6px ${c};`
      + `--dx:${(Math.cos(a) * d).toFixed(1)}px;--dy:${(Math.sin(a) * d).toFixed(1)}px;animation:tw-spark ${(0.4 + Math.random() * 0.45).toFixed(2)}s cubic-bezier(.15,.7,.4,1) both`;
    layer.appendChild(p);
    p.addEventListener('animationend', () => p.remove());
  }
}

function resetGameUI() {
  document.getElementById('game-timer-container').style.display = 'none';
  clearInterval(turnTimerInterval);
  timerDeadline = 0;
  warningPlayed = false;
  const area = document.getElementById('table-area');
  if (area) area.innerHTML = '<span class="tl-empty">No cards played yet</span>';
  lastTableKey = null;
  handKey = '';
  suggestedCards = [];
  suggestionReason = '';
  document.getElementById('pass-btn').classList.remove('hint-pass');
  myHand = [];
  selectedCards = [];
  currentGameState = null;
  timerCurrentPlayerId = null;
  prevTimerActive = null;
  yourTurnSoundPlayedFor = null;
}

let timerDeadline = 0;
setInterval(() => {
  const el = document.getElementById('timer-seconds');
  if (!el) return;
  if (!timerDeadline) { el.textContent = ''; return; }
  const secs = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
  el.textContent = `0:${String(secs).padStart(2, '0')}`;
}, 250);

function updateVisualTimer(isActive, isMyTurn, duration = 30) {
  const container = document.getElementById('game-timer-container');
  const fill = document.getElementById('game-timer-fill');
  clearInterval(turnTimerInterval);
  warningPlayed = false;
  if (!isActive) {
    container.style.display = 'none';
    timerDeadline = 0;
    return;
  }
  container.style.display = 'block';
  timerDeadline = Date.now() + duration * 1000;
  fill.style.transition = 'none';
  fill.style.width = `${(duration / 30) * 100}%`;
  fill.style.background = '#818cf8';
  fill.style.boxShadow = '0 0 12px #818cf8';
  fill.offsetHeight;
  fill.style.transition = `width ${duration}s linear`;
  fill.style.width = '0%';

  let timeLeft = duration;
  turnTimerInterval = setInterval(() => {
    timeLeft--;
    if (timeLeft === 5 && !warningPlayed) {
      playSound('timerWarning');
      warningPlayed = true;
      fill.style.background = '#ef4444';
      fill.style.boxShadow = '0 0 12px #ef4444';
      if (isMyTurn) showTimerPopup('5 seconds left!', '#ef4444');
    }
    if (timeLeft <= 0) {
      clearInterval(turnTimerInterval);
      container.style.display = 'none';
      timerDeadline = 0;
    }
  }, 1000);
}

function makeCardEl(card) {
  const wrap = document.createElement('div');
  wrap.innerHTML = cardMarkup(card);
  return wrap.firstElementChild;
}

function showGameOverScreen(winner) {
  const won = winner?.id === myPlayerId;
  const winnerName = winner?.name ?? winner;
  const env = document.getElementById('tl-env');
  env.className = 'tl-env ' + (won ? 'is-open' : 'is-closed');
  void env.offsetWidth;

  const players = currentGameState?.players || [];
  const sorted = [...players].sort((a, b) => (a.cardCount ?? 0) - (b.cardCount ?? 0));
  const rows = sorted.map((p, i) => `
    <div class="tl-row${p.id === myPlayerId ? ' me' : ''}">
      <span><strong>${i + 1}</strong> · ${p.id === myPlayerId ? 'You' : escapeHtml(p.name)}</span>
      <strong>${p.id === winner?.id ? '0 cards' : `${p.cardCount ?? 0} left`}</strong>
    </div>`).join('');

  document.getElementById('gameover-headline').textContent = 'YOU WON!';
  document.getElementById('gameover-sub').textContent = 'You emptied your hand first. The lucky money is yours.';
  document.getElementById('gameover-stats').innerHTML = won ? rows : '';
  document.getElementById('tl-env-sub').textContent = `${winnerName} takes the lì xì`;
  const standings = document.getElementById('gameover-standings');
  standings.innerHTML = won ? '' : rows;
  standings.classList.toggle('visible', !won);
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
  if (name === 'game') window.scrollTo({ top: 0, behavior: 'instant' });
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
  showHandPop('hand-error-popup', message, 'error', 2800);
  playSound('error');
}

function showTimerPopup(message, color = '#f59e0b') {
  showHandPop('timer-popup', message.replace(/^⏱\s*|^⏰\s*/, ''), color === '#ef4444' ? 'error' : 'warn', 2500);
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