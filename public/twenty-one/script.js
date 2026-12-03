const socket = io("https://servers.tannerplayz.com", {
    path: "/twenty-one/socket.io"
});

// Generate or retrieve a unique device ID
if (!localStorage.getItem('twentyone_device_id')) {
    localStorage.setItem('twentyone_device_id', 'dev_' + Math.random().toString(36).substr(2, 9));
}
const deviceId = localStorage.getItem('twentyone_device_id');

let reconnectToken = localStorage.getItem('twentyone_reconnect_token') || null;
let roomCode = null;
let myPlayerId = null;
let hostId = null;

const SAW_DISTANCE_TO_DEATH = 10;
const CHAIR_MAX_CHARGES = 16;
const BOMB_TOTAL_WIRES = 14;
const BOMB_STRIKES_TO_LOSE = 2;
const DEAL_STEP_DELAY_MS = 350;
const STANDARD_BASE_TIME_MS = 30000;
const BLITZ_BASE_TIME_MS = 45000;
const KILLER_VOTE_TIME_MS = 20000;
const REMATCH_WINDOW_MS = 90000;

let currentPlayers = [];
let lastBet = null;
let lastTargetNumber = null;
let trumpToastQueue = [];
let trumpToastActive = false;
let lastMyHandLength = 0;
let lastOpponentHandLength = 0;
let pendingRoundReset = false;
let dealAnimationToken = 0;
let trumpPlayLocked = false;
let lastMyHand = [];
let lastOpponentHand = [];
let isDealingCards = false;
let pendingDealAnimation = false;
let killerBarPinnedOpen = false;
let killerBarAutoCollapseTimer = null;
let lastMyTrumpCount = 0;
let lastWiresRemaining = {};
let lastGameStateData = null;
let lastMyTableTrumps = [];
let lastOpponentTableTrumps = [];
let matchRoundsPlayed = 0;
let closestCallFraction = 0;
let closestCallLabel = 'N/A';
let opponentClosestCallFraction = 0;
let opponentClosestCallLabel = 'N/A';
let roundEndBannerTimer = null;
let gameOverScreenTimer = null;
let isRoomPublic = false;
let pendingMatchmakingCreate = false;
let pendingBotAutoStart = false;
let killerVoteCountdownInterval = null;
let killerVoteDeadline = null;
let forfeitAnimationPending = false;
let rematchDisableTimer = null;
let lastForfeitedName = null;
let lastForfeitByPlayerId = null;
let lastForfeitByName = null;
let killerPickContext = null;
let pendingBotKillerType = 'saw';
let pendingBotRematch = false;
let botRematchReady = false;
let pendingKillerBarIntro = false;
let killerBarBusyUntil = 0;
let seenTrumpCount = 0;
let wasMyTurnLastRender = false;
let trumpHoldStreak = 0;
let pendingAutoScroll = false;
let trumpFlashQueue = [];
let trumpFlashActive = false;
let trumpFabDisplayedCount = 0;
let lastOpponentTrumpCount = null;
let isTutorialSession = false;
let lastTutorialStepId = null;
let tutorialHighlightedEls = [];
let lastRoundEndRevealKey = null;

const TIMING = {
    actionPause: 650,               // minimum pause after you hit/stand before buttons re-enable
    suspensePause: 1400,            // "and the winner is..." hold before cards flip
    roundEndBannerDelay: 4700,      // delay after a round ends before the banner + killer bar show
    roundBannerHold: 4000,          // how long the round banner stays up — must match the CSS below
    killerBarHold: 7000,            // how long the killer bar stays expanded after a round
    gameOverDelay: 2600,            // delay after the round banner before the game-over screen
    killerBarOpenMs: 320,           // delay before playing flourish animations, so the bar is visibly open first
    killerIntroDealDelayMs: 2200,   // how long we hold dealing at game start, seperate from killerBarHold
};

let isActionCooldown = false;
let actionCooldownTimer = null;

function syncGameWidth() {
    const root = document.getElementById('game-root');
    if (!root) return;
    document.documentElement.style.setProperty('--game-width', `${root.getBoundingClientRect().width}px`);
}
window.addEventListener('resize', syncGameWidth);
window.addEventListener('load', syncGameWidth);
syncGameWidth();

const isTouchDevice = !window.matchMedia('(hover: hover) and (pointer: fine)').matches;

const USERNAME_STORAGE_KEY = 'twentyone_last_username';
window.addEventListener('load', () => {
    const usernameInput = document.getElementById('username-input');
    const savedName = localStorage.getItem(USERNAME_STORAGE_KEY);
    if (savedName) usernameInput.value = savedName;
    usernameInput.addEventListener('input', () => {
        localStorage.setItem(USERNAME_STORAGE_KEY, usernameInput.value.trim());
    });
});

// --- SOUND EFFECTS ---
const SOUND_FILES = {
    // UI
    click: 'sounds/click.mp3',
    invalid: 'sounds/invalid.mp3',
    toggle: 'sounds/toggle.mp3',
    screenTransition: 'sounds/screen-transition.mp3',

    // Core gameplay
    cardDeal: 'sounds/card-deal.mp3',
    cardHit: 'sounds/card-hit.mp3',
    bust: 'sounds/bust.mp3',
    stand: 'sounds/stand.mp3',
    targetChange: 'sounds/target-change.mp3',
    betChange: 'sounds/bet-change.mp3',
    yourTurn: 'sounds/your-turn.mp3',

    // Trumps
    trumpGrant: 'sounds/trump-grant.mp3',
    trumpPlay: 'sounds/trump-play.mp3',
    trumpFail: 'sounds/trump-fail.mp3',
    tableTrumpLand: 'sounds/table-trump-land.mp3',
    trumpRemoved: 'sounds/trump-removed.mp3',
    drawerOpen: 'sounds/drawer-open.mp3',
    drawerClose: 'sounds/drawer-close.mp3',

    // Saw
    sawIdle: 'sounds/saw-idle.mp3',
    sawTick: 'sounds/saw-tick.mp3',
    sawNearDeath: 'sounds/saw-near-death.mp3',

    // Chair
    chairSpark: 'sounds/chair-spark.mp3',
    chairShock: 'sounds/chair-shock.mp3',
    chairOverload: 'sounds/chair-overload.mp3',

    // Bomb
    wireSnip: 'sounds/wire-snip.mp3',
    wireGood: 'sounds/wire-good.mp3',
    wireBad: 'sounds/wire-bad.mp3',
    bombFinalStrike: 'sounds/bomb-final-strike.mp3',

    // Match flow
    gameStart: 'sounds/game-start.mp3',
    ambience: 'sounds/ambience.mp3',
    killerReveal: 'sounds/killer-reveal.mp3',
    roundSuspense: 'sounds/round-suspense.mp3',
    victory: 'sounds/victory.mp3',
    defeat: 'sounds/defeat.mp3',
    forfeit: 'sounds/forfeit.mp3',
    reconnect: 'sounds/reconnect.mp3',

    // Timer
    timerLow: 'sounds/timer-low.mp3',
    timerExpired: 'sounds/timer-expired.mp3',

    // Tutorial
    tutorialTextBlip: 'sounds/tutorial-text-blip.mp3',
    tutorialStepReady: 'sounds/tutorial-step-ready.mp3',
    tutorialHighlight: 'sounds/tutorial-highlight.mp3',
};

let audioUnlocked = false;
const soundElements = {};

function initSounds() {
    Object.entries(SOUND_FILES).forEach(([key, src]) => {
        const audio = new Audio(src);
        audio.preload = 'auto';
        soundElements[key] = audio;
    });
}
initSounds();

function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    Object.values(soundElements).forEach(audio => {
        audio.play().then(() => {
            audio.pause();
            audio.currentTime = 0;
        }).catch(() => {});
    });
}
document.addEventListener('click', unlockAudio, { once: true });
document.addEventListener('touchstart', unlockAudio, { once: true });

function playSound(key, { volume = 1, loop = false } = {}) {
    const template = soundElements[key];
    if (!template) return null;
    const instance = template.cloneNode();
    instance.volume = volume;
    instance.loop = loop;
    instance.play().catch(() => {});
    return instance;
}

// --- SCREEN MANAGEMENT ---

function showScreen(name) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById(`screen-${name}`).classList.add('active');
    if (name === 'lobby') resetFindMatchButton();
}

function showError(elId, message) {
    const el = document.getElementById(elId);
    el.textContent = message;
    el.classList.add('visible');
}

function hideError(elId) {
    const el = document.getElementById(elId);
    el.classList.remove('visible');
}

// --- WAITING ROOM RENDERING ---

function renderWaitingPlayers(players) {
    const list = document.getElementById('player-list');
    list.innerHTML = '';
    players.forEach(p => {
        const slot = document.createElement('div');
        slot.className = 'player-slot';
        slot.innerHTML = `
            <div class="avatar">${p.name.charAt(0).toUpperCase()}</div>
            <span class="player-name ${p.isBot ? 'bot-name' : ''}">${escapeHtml(p.name)}</span>
            ${(p.id === hostId && !isRoomPublic) ? '<span class="host-badge">Host</span>' : ''}
        `;
        list.appendChild(slot);
    });
    document.getElementById('player-count').textContent = players.length;
}

function updateStartButton(players) {
    const startBtn = document.getElementById('start-btn');
    const hostSettings = document.getElementById('host-settings');
    const voteSection = document.getElementById('killer-vote-section');
    const waitingMsg = document.getElementById('waiting-for-opponent');
    const isHost = myPlayerId === hostId;

    if (isRoomPublic) {
        startBtn.style.display = 'none';
        if (hostSettings) hostSettings.style.display = 'none';

        if (players.length === 2) {
            if (voteSection) voteSection.style.display = 'block';
            if (waitingMsg) waitingMsg.style.display = 'none';
            startKillerVoteCountdownIfNeeded();
        } else {
            if (voteSection) voteSection.style.display = 'none';
            if (waitingMsg) waitingMsg.style.display = 'block';
            stopKillerVoteCountdown();
        }
        return;
    }

    stopKillerVoteCountdown();
    if (voteSection) voteSection.style.display = 'none';
    if (waitingMsg) waitingMsg.style.display = 'none';

    if (!isHost) {
        startBtn.style.display = 'none';
        if (hostSettings) hostSettings.style.display = 'none';
        return;
    }
    if (hostSettings) hostSettings.style.display = 'block';
    startBtn.style.display = 'block';
    if (players.length === 2) {
        startBtn.disabled = false;
        startBtn.textContent = 'Start game';
        startBtn.dataset.mode = 'start';
    } else if (players.length === 1) {
        startBtn.disabled = false;
        startBtn.textContent = 'Start vs Bot';
        startBtn.dataset.mode = 'fill';
    } else {
        startBtn.disabled = true;
        startBtn.textContent = 'Start game (need 2 players)';
    }
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

function getPlayerName(id) {
    const p = currentPlayers.find(pl => pl.id === id);
    return p ? p.name : 'Unknown';
}

// --- TOGGLE LOGIC ---

function updateToggleVisual(prefix, isChecked) {
    const track = document.getElementById(`${prefix}-track`);
    const thumb = document.getElementById(`${prefix}-thumb`);
    if (!track || !thumb) return;

    if (isChecked) {
        track.style.background = "#4f46e5";
        thumb.style.transform = "translateX(22px)";
    } else {
        track.style.background = "#1b1c3a";
        thumb.style.transform = "translateX(0)";
    }
}

function syncKillerChoiceButtons() {
    const select = document.getElementById('killer-select');
    document.querySelectorAll('.killer-choice').forEach(b => {
        b.classList.toggle('selected', b.dataset.killer === select.value);
        b.setAttribute('aria-pressed', b.dataset.killer === select.value ? 'true' : 'false');
    });
}

document.querySelectorAll('.killer-choice').forEach(btn => {
    btn.addEventListener('click', () => {
        const select = document.getElementById('killer-select');
        select.value = btn.dataset.killer;
        select.dispatchEvent(new Event('change'));
        syncKillerChoiceButtons();
    });
});
syncKillerChoiceButtons();

function syncModeChipVisual(cb) {
    const chip = cb.closest('.mode-chip');
    if (chip) chip.classList.toggle('selected', cb.checked);
}

window.addEventListener('load', () => {
    const perf = document.getElementById('perfect-bots-toggle');
    const timer = document.getElementById('timer-toggle');

    if (perf) {
        perf.addEventListener('change', () => updateToggleVisual('bots', perf.checked));
        updateToggleVisual('bots', perf.checked);
    }
    if (timer) {
        timer.addEventListener('change', () => updateToggleVisual('timer', timer.checked));
        updateToggleVisual('timer', timer.checked);
    }
});

window.addEventListener('load', () => {
    const sawMarker = document.getElementById('saw-marker');
    if (sawMarker) sawMarker.addEventListener('click', triggerSawSpin);

    const chairIcon = document.getElementById('chair-label-icon');
    if (chairIcon) chairIcon.addEventListener('click', triggerChairJolt);

    const bombIcon = document.getElementById('bomb-label-icon');
    if (bombIcon) bombIcon.addEventListener('click', triggerBombWobble);
});

// --- LOBBY EVENT LISTENERS ---

document.getElementById('how-to-play-btn').addEventListener('click', () => {
    document.getElementById('htp-overlay').classList.add('open');
});
document.getElementById('htp-close').addEventListener('click', () => {
    document.getElementById('htp-overlay').classList.remove('open');
});
document.getElementById('htp-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'htp-overlay') document.getElementById('htp-overlay').classList.remove('open');
});

function openQuickRules() {
    document.getElementById('qr-strip-overlay').classList.add('open');
}
function closeQuickRules() {
    document.getElementById('qr-strip-overlay').classList.remove('open');
}
document.getElementById('quick-rules-lobby-btn').addEventListener('click', openQuickRules);
document.getElementById('quick-rules-game-btn').addEventListener('click', openQuickRules);
document.getElementById('qr-strip-close').addEventListener('click', closeQuickRules);
document.getElementById('qr-strip-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'qr-strip-overlay') closeQuickRules();
});

document.getElementById('create-btn').addEventListener('click', () => {
    const username = document.getElementById('username-input').value.trim();
    if (!username) {
        showError('lobby-error', 'Please enter a username.');
        return;
    }
    hideError('lobby-error');
    if (roomCode) socket.emit('leave_lobby', roomCode);

    reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
    localStorage.setItem('twentyone_reconnect_token', reconnectToken);

    pendingMatchmakingCreate = false;

    socket.emit('create_room', {
        playerName: username,
        token: reconnectToken,
        deviceId: deviceId,
        isPublic: false,
        perfectBotPlays: false,
        timerEnabled: true,
    });
});

document.getElementById('find-match-btn').addEventListener('click', () => {
    const username = document.getElementById('username-input').value.trim();
    if (!username) {
        showError('lobby-error', 'Please enter a username');
        return;
    }
    hideError('lobby-error');

    reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
    localStorage.setItem('twentyone_reconnect_token', reconnectToken);

    const btn = document.getElementById('find-match-btn');
    btn.disabled = true;
    btn.textContent = 'Searching...';
    socket.emit('find_match', {
        playerName: username,
        token: reconnectToken,
        deviceId: deviceId,
    });
});

document.getElementById('join-btn').addEventListener('click', () => {
    const username = document.getElementById('username-input').value.trim();
    const code = document.getElementById('join-code-input').value.trim().toUpperCase();
    if (!username) {
        showError('lobby-error', 'Please enter a username.');
        return;
    }
    if (code.length !== 4) {
        showError('lobby-error', 'Please enter a valid 4-letter room code.');
        return;
    }
    hideError('lobby-error');
    socket.emit('join_room', {
        code,
        playerName: username,
        token: reconnectToken,
        deviceId: deviceId,
    });
});

function getSelectedGameModes() {
    return Array.from(document.querySelectorAll('.game-mode-checkbox:checked')).map(cb => cb.value);
}

document.querySelectorAll('.game-mode-checkbox').forEach(cb => {
    cb.addEventListener('change', () => syncModeChipVisual(cb));
});

document.getElementById('start-btn').addEventListener('click', () => {
    const startBtn = document.getElementById('start-btn');
    const gameModes = getSelectedGameModes();
    const killerType = document.getElementById('killer-select').value;
    const initialBet = 1;
    const perfectBotPlays = document.getElementById('perfect-bots-toggle').checked;
    const timerEnabled = document.getElementById('timer-toggle').checked;

    if (startBtn.dataset.mode === 'fill') {
        socket.emit('fill_and_start', {
            code: roomCode,
            gameModes,
            killerType,
            initialBet,
            perfectBotPlays,
            timerEnabled,
        });
    } else {
        socket.emit('start_game', {
            code: roomCode,
            gameModes,
            killerType,
            initialBet,
            perfectBotPlays,
            timerEnabled,
        });
    };
});

document.getElementById('leave-lobby-btn').addEventListener('click', () => {
    socket.emit('leave_lobby', roomCode);
    roomCode = null;
    myPlayerId = null;
    showScreen('lobby');
});

function startBotGameNow(killerType) {
    const username = document.getElementById('username-input').value.trim();

    if (roomCode) {
        socket.emit('leave_lobby', roomCode);
    }

    reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
    localStorage.setItem('twentyone_reconnect_token', reconnectToken);
    pendingMatchmakingCreate = false;
    pendingBotAutoStart = true;
    pendingBotKillerType = killerType;
    roomCode = null;
    myPlayerId = null;

    socket.emit('create_room', {
        playerName: username,
        token: reconnectToken,
        deviceId: deviceId,
        isPublic: false,
        perfectBotPlays: false,
        timerEnabled: true,
    });
}

document.getElementById('play-bot-btn').addEventListener('click', () => {
    const username = document.getElementById('username-input').value.trim();
    if (!username) {
        showError('lobby-error', 'Please enter a username.');
        return;
    }
    hideError('lobby-error');
    openKillerPickModal('fresh');
});

document.getElementById('tutorial-basics-btn').addEventListener('click', () => {
    const username = document.getElementById('username-input').value.trim();
    if (!username) {
        showError('lobby-error', 'Please enter a username.');
        return;
    }
    hideError('lobby-error');
    document.getElementById('tutorial-pick-backdrop').classList.add('open');
    document.getElementById('tutorial-pick-modal').classList.add('open');
});

document.getElementById('tutorial-pick-basics').addEventListener('click', () => {
    document.getElementById('tutorial-pick-backdrop').classList.remove('open');
    document.getElementById('tutorial-pick-modal').classList.remove('open');
    const username = document.getElementById('username-input').value.trim();
    isTutorialSession = true;
    socket.emit('start_tutorial', { playerName: username, tutorialType: 'basics' });
});

document.getElementById('tutorial-pick-killers').addEventListener('click', () => {
    document.getElementById('tutorial-pick-backdrop').classList.remove('open');
    document.getElementById('tutorial-pick-modal').classList.remove('open');
    const username = document.getElementById('username-input').value.trim();
    isTutorialSession = true;
    socket.emit('start_tutorial', { playerName: username, tutorialType: 'killers' });
});

document.getElementById('tutorial-pick-backdrop').addEventListener('click', () => {
    document.getElementById('tutorial-pick-backdrop').classList.remove('open');
    document.getElementById('tutorial-pick-modal').classList.remove('open');
});

document.getElementById('tutorial-next-btn').addEventListener('click', () => {
    if (lastGameStateData && lastGameStateData.isTutorial && lastGameStateData.tutorialStep
        && lastGameStateData.tutorialStep.holdFinalReveal && lastGameStateData.gameOver) {
        transitionToGameOver(lastGameStateData);
        return;
    }
    socket.emit('tutorial_next', { code: roomCode });
});

document.getElementById('tutorial-card-header').addEventListener('click', () => {
    const body = document.getElementById('tutorial-card-body');
    const icon = document.getElementById('tutorial-collapse-icon');
    body.classList.toggle('collapsed');
    icon.classList.toggle('collapsed');
});

document.getElementById('tutorial-exit-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    socket.emit('leave_lobby', roomCode);
    roomCode = null;
    myPlayerId = null;
    isTutorialSession = false;
    lastTutorialStepId = null;
    resetTutorialTypewriter();
    applyTutorialHighlights([], null);
    showScreen('lobby');
});

let tutorialTypewriterTimer = null;
let lastTutorialDisplayedText = null;
let tutorialPendingJob = null;

function typeTutorialText(text, isOutcome, onComplete, opts) {
    const { pauseMs = 900, skipCurrent = false } = opts || {};
    const el = document.getElementById('tutorial-instruction-text');
    if (!el) { if (onComplete) onComplete(); return; }

    if (text === lastTutorialDisplayedText) {
        if (onComplete) onComplete();
        return;
    }

    if (tutorialTypewriterTimer) {
        if (skipCurrent) {
            clearTimeout(tutorialTypewriterTimer);
            tutorialTypewriterTimer = null;
            tutorialPendingJob = null;
            if (lastTutorialDisplayedText) el.textContent = lastTutorialDisplayedText;
            tutorialTypewriterTimer = setTimeout(() => startTypingTutorialText(text, isOutcome, onComplete), pauseMs);
        } else {
            tutorialPendingJob = { text, isOutcome, onComplete: onComplete || null, pauseMs };
        }
        return;
    }

    startTypingTutorialText(text, isOutcome, onComplete);
}

function startTypingTutorialText(text, isOutcome, onComplete) {
    const el = document.getElementById('tutorial-instruction-text');
    lastTutorialDisplayedText = text;
    el.classList.toggle('tutorial-text-outcome', !!isOutcome);
    el.textContent = '';
    if (!text) { if (onComplete) onComplete(); return; }

    let i = 0;
    function typeNext() {
        i++;
        el.textContent = text.slice(0, i);
        if (i >= text.length) {
            tutorialTypewriterTimer = null;
            if (onComplete) onComplete();
            if (tutorialPendingJob !== null) {
                const job = tutorialPendingJob;
                tutorialPendingJob = null;
                tutorialTypewriterTimer = setTimeout(() => startTypingTutorialText(job.text, job.isOutcome, job.onComplete), job.pauseMs);
            }
            return;
        }
        const prevChar = text[i - 1];
        let delay = 20;
        if ('.!?'.includes(prevChar)) delay = 480;
        else if (',;:'.includes(prevChar)) delay = 160;
        tutorialTypewriterTimer = setTimeout(typeNext, delay);
    }
    tutorialTypewriterTimer = setTimeout(typeNext, 450);
}

function resetTutorialTypewriter() {
    if (tutorialTypewriterTimer) {
        clearTimeout(tutorialTypewriterTimer);
        tutorialTypewriterTimer = null;
    }
    lastTutorialDisplayedText = null;
    tutorialPendingJob = null;
}

function setTutorialCardAttachment(attached) {
    const matchInfoBar = document.getElementById('match-info-bar');
    if (matchInfoBar) matchInfoBar.classList.toggle('tutorial-attached', attached);
}

function applyTutorialHighlights(elementIds = [], buttonId = null) {
    tutorialHighlightedEls.forEach(el => el.classList.remove('tutorial-spotlight'));
    tutorialHighlightedEls = [];
    elementIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.classList.add('tutorial-spotlight');
            tutorialHighlightedEls.push(el);
        }
    });

    const hitBtn = document.getElementById('hit-btn');
    const standBtn = document.getElementById('stand-btn');
    if (hitBtn) hitBtn.classList.toggle('tutorial-button-highlight', buttonId === 'hit');
    if (standBtn) standBtn.classList.toggle('tutorial-button-highlight', buttonId === 'stand');
}

document.querySelectorAll('.killer-ban-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.killer-ban-btn').forEach(b => b.disabled = true);
        btn.classList.add('banned');
        const killerNames = { saw: 'The Saw', chair: 'The Chair', bomb: 'The Bomb' };
        document.getElementById('killer-vote-status').textContent = `You banned ${killerNames[btn.dataset.killer]}. Waiting for opponent...`;
        socket.emit('ban_killer', { code: roomCode, killerType: btn.dataset.killer });
    });
});

socket.on('killer_vote_opponent_ready', () => {
    const status = document.getElementById('killer-vote-status');
    if (status && !status.textContent.includes('Waiting for opponent')) {
        status.textContent = 'Opponent has voted — waiting on you.';
    }
});

socket.on('killer_vote_resolved', ({ killerType, timedOut, bans }) => {
    stopKillerVoteCountdown();
    const killerNames = { saw: 'The Saw', chair: 'The Chair', bomb: 'The Bomb' };
    const status = document.getElementById('killer-vote-status');
    if (status && bans) {
        const banLines = bans.map(b => {
            const who = b.playerId === myPlayerId ? 'You' : escapeHtml(b.name);
            const what = b.killerType ? (killerNames[b.killerType] || b.killerType) : 'nothing (timed out)';
            return `${who} banned ${what}`;
        }).join('<br>');
        status.innerHTML = `${banLines}<br><strong>Killer chosen: ${killerNames[killerType] || killerType}</strong> — starting...`;
    }
});

// --- GAME SCREEN RENDERING ---

let lastDeckSize = null;

function renderNextCardSlot(nextCardHighlight, deckHasCards) {
    const el = document.getElementById('next-card-slot');
    if (!el) return;
    el.classList.remove('spotlight-highlight', 'lowlight-highlight', 'empty-deck');
    if (!deckHasCards) {
        el.classList.add('empty-deck');
        el.textContent = '–';
        return;
    }
    el.textContent = '';
    if (nextCardHighlight) {
        el.classList.add(nextCardHighlight.mode === 'lowest' ? 'lowlight-highlight' : 'spotlight-highlight');
    }
}

function animateNextCardDraw(callback) {
    const el = document.getElementById('next-card-slot');
    if (!el) { callback(); return; }
    el.classList.add('consuming');
    setTimeout(() => {
        el.classList.remove('consuming');
        callback();
        el.classList.add('refilling');
        setTimeout(() => el.classList.remove('refilling'), 350);
    }, 300);
}

function syncCardHighlight(el, card) {
    el.classList.remove('spotlight-highlight', 'lowlight-highlight');
    if (card.highlightedBy) {
        el.classList.add(card.highlightMode === 'lowest' ? 'lowlight-highlight' : 'spotlight-highlight');
    }
}

function createCardElement(card) {
    const div = document.createElement('div');
    if (card.value === undefined) {
        div.className = 'card hidden-card';
    } else if (card.hidden) {
        div.className = 'card own-hidden';
        div.textContent = card.value;
        div.dataset.v = card.value;
    } else {
        div.className = 'card';
        div.textContent = card.value;
        div.dataset.v = card.value;
    }
    syncCardHighlight(div, card);
    return div;
}

function createFlipCardElement(card) {
    const outer = document.createElement('div');
    outer.className = 'card flip-card';
    outer.innerHTML = `
        <div class="flip-card-inner">
            <div class="flip-card-back"></div>
            <div class="flip-card-front">${card.value}</div>
        </div>
    `;
    syncCardHighlight(outer, card);
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            outer.classList.add('revealing');
        });
    });
    return outer;
}

function createLoserCardElement() {
    const outer = document.createElement('div');
    outer.className = 'card flip-card';
    outer.innerHTML = `
        <div class="flip-card-inner">
            <div class="flip-card-back"></div>
            <div class="flip-card-front loser-card-front">L</div>
        </div>
    `;
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            outer.classList.add('revealing');
        });
    });
    return outer;
}

function cardsEqual(a, b) {
    if (!a || !b) return false;
    return a.value === b.value && !!a.hidden === !!b.hidden;
}

function renderHandDiff(containerId, oldHand, newHand, highlightIndex = null) {
    const container = document.getElementById(containerId);
    const token = dealAnimationToken;
    const oldLen = oldHand.length;
    const newLen = newHand.length;
    const existingEls = [...container.children];

    // Cards removed off the end (Return / Remove trumps)
    for (let i = oldLen - 1; i >= newLen; i--) {
        const el = existingEls[i];
        if (!el) continue;
        el.classList.add('card-exit');
        setTimeout(() => {
            if (dealAnimationToken !== token) return;
            el.remove();
        }, 300);
    }

    // Cards that changed value in place (Exchange / Mulligan)
    for (let i = 0; i < Math.min(oldLen, newLen); i++) {
        if (!cardsEqual(oldHand[i], newHand[i])) {
            const oldEl = existingEls[i];
            if (oldEl) oldEl.classList.add('card-exit');
            setTimeout(() => {
                if (dealAnimationToken !== token) return;
                const newEl = createCardElement(newHand[i]);
                newEl.classList.add('new-card');
                if (i === highlightIndex) newEl.classList.add('trump-highlight');
                if (oldEl && oldEl.parentElement === container) {
                    container.replaceChild(newEl, oldEl);
                } else {
                    container.appendChild(newEl);
                }
                scheduleTransientClassCleanup(newEl, i === highlightIndex ? ['new-card', 'trump-highlight'] : ['new-card']);
            }, 300);
        } else {
            if (i === highlightIndex && existingEls[i]) {
                existingEls[i].classList.remove('trump-highlight');
                void existingEls[i].offsetWidth;
                existingEls[i].classList.add('trump-highlight');
            }
            if (existingEls[i]) syncCardHighlight(existingEls[i], newHand[i]);
        }
    }

    // Brand new cards appended at the end (Hit)
    for (let i = oldLen; i < newLen; i++) {
        const el = createCardElement(newHand[i]);
        el.classList.add('new-card');
        el.classList.add('card-drawn-glow');
        if (i === highlightIndex) el.classList.add('trump-highlight');
        container.appendChild(el);
        scheduleTransientClassCleanup(el, i === highlightIndex ? ['new-card', 'card-drawn-glow', 'trump-highlight'] : ['new-card', 'card-drawn-glow']);
    }
}

function showOpponentLoserCardIfMissing() {
    if (!document.querySelector('#opponent-hand .loser-card-front')) {
        document.getElementById('opponent-hand').appendChild(createLoserCardElement());
    }
}

function renderHand(containerId, hand, newCount = 0, revealHidden = false) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    hand.forEach((card, index) => {
        if (revealHidden && card.hidden) {
            container.appendChild(createFlipCardElement(card));
            return;
        }
        const el = createCardElement(card);
        if (index >= hand.length - newCount) {
            el.classList.add('new-card', 'card-drawn-glow');
            scheduleTransientClassCleanup(el, ['new-card', 'card-drawn-glow']);
        }
        container.appendChild(el);
    });
}

function animateHandReset(containerId, newHand) {
    const container = document.getElementById(containerId);
    const token = dealAnimationToken;
    const existingCards = [...container.children];
    existingCards.forEach(el => el.classList.add('card-exit'));
    const exitDelay = existingCards.length ? 300 : 0;
    setTimeout(() => {
        if (dealAnimationToken !== token) return;
        container.innerHTML = '';
        newHand.forEach(card => {
            const el = createCardElement(card);
            el.classList.add('new-card', 'card-drawn-glow');
            container.appendChild(el);
            scheduleTransientClassCleanup(el, ['new-card', 'card-drawn-glow']);
        });
    }, exitDelay);
}

const DEATH_ICONS = {
    saw: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="miter" stroke-linecap="round"><path d="M12 1L15.06 4.61L19.78 4.22L19.39 8.94L23 12L19.39 15.06L19.78 19.78L15.06 19.39L12 23L8.94 19.39L4.22 19.78L4.61 15.06L1 12L4.61 8.94L4.22 4.22L8.94 4.61Z"/><circle cx="12" cy="12" r="2.3"/></svg>`,
    chair: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M13 3L6 13h5l-1 8 7-11h-5z" fill="currentColor" stroke="none"/></svg>`,
    bomb: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"><circle cx="11" cy="14.5" r="7"/><path d="M11 7.5c1.3-2.5 3.9-4.3 7-5"/><path d="M18.2 0.4l0.9 1.3 1.3 0.9-1.3 0.9-0.9 1.3-0.9-1.3-1.3-0.9 1.3-0.9z" fill="currentColor" stroke="none"/></svg>`,
    win: `<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M12 1.5l2.9 6.9 7.6.7-5.7 5 1.7 7.4-6.5-3.9-6.5 3.9 1.7-7.4-5.7-5 7.6-.7z"/></svg>`,
};

const KILLER_ART = {
    saw: `<svg class="ico-saw" viewBox="0 0 40 40" aria-hidden="true"><polygon points="37.0,20.0 32.1,23.2 34.7,28.5 28.8,28.8 28.5,34.7 23.2,32.1 20.0,37.0 16.8,32.1 11.5,34.7 11.2,28.8 5.3,28.5 7.9,23.2 3.0,20.0 7.9,16.8 5.3,11.5 11.2,11.2 11.5,5.3 16.8,7.9 20.0,3.0 23.2,7.9 28.5,5.3 28.8,11.2 34.7,11.5 32.1,16.8" fill="#c7d2fe" stroke="#4f46e5" stroke-width="1.5"/><circle cx="20" cy="20" r="4" fill="#1e1b4b"/></svg>`,
    chair: `<svg viewBox="0 0 48 48" aria-hidden="true" style="overflow:visible"><g class="ico-chair"><path d="M17 7 Q24 1 31 7" fill="none" stroke="#c7d2fe" stroke-width="2.5" stroke-linecap="round"/><rect x="15" y="7" width="18" height="21" rx="3" fill="#312e81" stroke="#c7d2fe" stroke-width="2"/><path d="M15 14 H33 M15 21 H33" stroke="#a5b4fc" stroke-width="1.6"/><rect x="10" y="27" width="28" height="5" rx="2" fill="#312e81" stroke="#c7d2fe" stroke-width="2"/><path d="M9 21 H16 M32 21 H39 M11 21 V27 M37 21 V27 M13 32 V44 M35 32 V44 M13 40 H35" fill="none" stroke="#c7d2fe" stroke-width="2.5" stroke-linecap="round"/></g><path class="ico-bolt" d="M8 3 L4 10 H8 L5 16" fill="none" stroke="#eab308" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path class="ico-bolt ico-bolt2" d="M40 3 L44 10 H40 L43 16" fill="none" stroke="#eab308" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    bomb: `<svg viewBox="0 0 48 48" aria-hidden="true" style="overflow:visible"><circle cx="21" cy="28" r="14" fill="#2e2a6b" stroke="#fca5a5" stroke-width="2"/><path d="M14 22 Q17 18 21 17.5" fill="none" stroke="#a5b4fc" stroke-width="2" stroke-linecap="round"/><line x1="28.4" y1="19.9" x2="33.1" y2="14.7" stroke="#fca5a5" stroke-width="6.5"/><path d="M33.1 14.7 Q36 7 42.5 5.5" fill="none" stroke="#e7c3c8" stroke-width="2" stroke-linecap="round"/><circle class="ico-spark" cx="42.5" cy="5.5" r="3" fill="#f59e0b"/><circle class="ico-ember" cx="42.5" cy="5.5" r="1.2" fill="#fde68a" style="--ex:6px;--ey:-7px"/><circle class="ico-ember" cx="42.5" cy="5.5" r="1.2" fill="#fde68a" style="--ex:-5px;--ey:-8px;animation-delay:.15s"/><circle class="ico-ember" cx="42.5" cy="5.5" r="1" fill="#f59e0b" style="--ex:7px;--ey:3px;animation-delay:.3s"/></svg>`,
    win: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5l2.9 6.9 7.6.7-5.7 5 1.7 7.4-6.5-3.9-6.5 3.9 1.7-7.4-5.7-5 7.6-.7z" fill="#c7d2fe" stroke="#4f46e5" stroke-width="1"/></svg>`,
};

const TRUMP_ICONS = {
    two_card:   `<rect x="5" y="3" width="14" height="18" rx="2.2"/><text x="12" y="15.5" font-size="10" font-weight="800" fill="currentColor" stroke="none" text-anchor="middle">2</text>`,
    three_card: `<rect x="5" y="3" width="14" height="18" rx="2.2"/><text x="12" y="15.5" font-size="10" font-weight="800" fill="currentColor" stroke="none" text-anchor="middle">3</text>`,
    four_card:  `<rect x="5" y="3" width="14" height="18" rx="2.2"/><text x="12" y="15.5" font-size="10" font-weight="800" fill="currentColor" stroke="none" text-anchor="middle">4</text>`,
    five_card:  `<rect x="5" y="3" width="14" height="18" rx="2.2"/><text x="12" y="15.5" font-size="10" font-weight="800" fill="currentColor" stroke="none" text-anchor="middle">5</text>`,
    six_card:   `<rect x="5" y="3" width="14" height="18" rx="2.2"/><text x="12" y="15.5" font-size="10" font-weight="800" fill="currentColor" stroke="none" text-anchor="middle">6</text>`,
    seven_card: `<rect x="5" y="3" width="14" height="18" rx="2.2"/><text x="12" y="15.5" font-size="10" font-weight="800" fill="currentColor" stroke="none" text-anchor="middle">7</text>`,

    one_up: `<path d="M6 15l6-6 6 6"/>`,
    two_up: `<path d="M6 15l6-6 6 6"/><path d="M6 9l6-6 6 6"/>`,
    shield: `<path d="M12 3 19 6V11C19 16 15.5 19.5 12 21C8.5 19.5 5 16 5 11V6L12 3Z"/><path d="M9 10l3 3 3-3"/>`,
    shield_plus: `<path d="M12 3 19 6V11C19 16 15.5 19.5 12 21C8.5 19.5 5 16 5 11V6L12 3Z"/><path d="M9 11l3 3 3-3"/><path d="M12 6.5v3M10.5 8h3" stroke-width="1.4"/>`,
    bloodshed: `<path d="M12 3c4 5 6 8.5 6 11.5A6 6 0 1 1 6 14.5C6 11.5 8 8 12 3z"/>`,

    go_for_seventeen:    `<circle cx="12" cy="10.5" r="6.5"/><circle cx="12" cy="10.5" r="3.2"/><circle cx="12" cy="10.5" r="0.7" fill="currentColor" stroke="none"/><text x="12" y="21.5" font-size="6" font-weight="800" fill="currentColor" stroke="none" text-anchor="middle">17</text>`,
    go_for_twenty_four:  `<circle cx="12" cy="10.5" r="6.5"/><circle cx="12" cy="10.5" r="3.2"/><circle cx="12" cy="10.5" r="0.7" fill="currentColor" stroke="none"/><text x="12" y="21.5" font-size="6" font-weight="800" fill="currentColor" stroke="none" text-anchor="middle">24</text>`,
    go_for_twenty_seven: `<circle cx="12" cy="10.5" r="6.5"/><circle cx="12" cy="10.5" r="3.2"/><circle cx="12" cy="10.5" r="0.7" fill="currentColor" stroke="none"/><text x="12" y="21.5" font-size="6" font-weight="800" fill="currentColor" stroke="none" text-anchor="middle">27</text>`,

    return: `<path d="M4 12a8 8 0 1 0 3-6.3"/><path d="M4 4v5h5"/>`,
    remove: `<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 9l6 6M15 9l-6 6"/>`,
    exchange: `<path d="M4 8h12"/><path d="M13 4l4 4-4 4"/><path d="M20 16H8"/><path d="M11 12l-4 4 4 4"/>`,
    hush: `<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16" stroke-width="2"/>`,
    perfect_draw: `<path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.7 7-6.3-3.8-6.3 3.8 1.7-7L2 9.2l7.1-.6z"/>`,
    refresh: `<g transform="translate(1.5,1.5) scale(0.875)"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></g>`,
    disservice: `<rect x="3" y="4" width="10" height="14" rx="2"/><path d="M15 11h6M18 8l3 3-3 3"/>`,
    misdeal: `<rect x="3" y="5" width="10" height="14" rx="2" transform="rotate(-12 8 12)"/><rect x="11" y="5" width="10" height="14" rx="2" transform="rotate(12 16 12)"/>`,
    mulligan: `<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="8.5" cy="8.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.1" fill="currentColor" stroke="none"/>`,

    destroy: `<path d="M12 2l1.8 5.3L19 6l-3 4.5L21 13l-5.5.7L17 19l-5-3-5 3 1.5-5.3L3 13l5-2.5L5 6l5.2 1.3z"/>`,
    snatch: `<path d="M12 3v11"/><path d="M7 10l5 5 5-5"/><path d="M4 19h16"/>`,
    reincarnation: `<path d="M17 2l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>`,

    charity: `<path d="M12 19c-2.8-2-7.5-5.6-7.5-9.6C4.5 6.4 6.6 4.5 9.1 4.5c1.3 0 2.4.6 2.9 1.5.5-.9 1.6-1.5 2.9-1.5 2.5 0 4.6 1.9 4.6 4.9 0 4-4.7 7.6-7.5 9.6z"/>`,
    friendship: `<circle cx="9" cy="8" r="2.6"/><path d="M4 19c0-3 2-5 5-5s5 2 5 5"/><circle cx="16.2" cy="9" r="2.2"/><path d="M12.6 19c.3-2.6 2-4.4 4.5-4.4s4.2 1.8 4.5 4.4"/>`,
    spotlight: `<path d="M9.3 3h5.4l1.8 3.2H7.5z"/><path d="M10.4 6.2h3.2l2.6 11.8H7.8z"/><path d="M12 1v1.2"/><path d="M8.3 2.6l.9 1.2"/><path d="M15.7 2.6l-.9 1.2"/>`,
    lowlight: `<path d="M9.3 3h5.4l1.8 3.2H7.5z" stroke-dasharray="2 1.4" opacity="0.65"/><path d="M10.4 6.2h3.2l2.6 11.8H7.8z" stroke-dasharray="2.5 2" opacity="0.55"/>`,
    underhand: `<path d="M4 15h16"/><path d="M12 15V6"/><path d="M8 10l4-4 4 4"/>`,
    second_chance: `<path d="M12 3 18.5 5.7V10.2C18.5 14.7 15.5 17.8 12 19C8.5 17.8 5.5 14.7 5.5 10.2V5.7L12 3Z"/><path d="M14.6 9.2a3 3 0 1 0 .5 3.4"/><path d="M14.4 8v1.4h-1.4"/>`,
    bless: `<path d="M12 2l1.6 5.6L19 9l-5.4 1.4L12 16l-1.6-5.6L5 9l5.4-1.4z"/>`,
};

function trumpCardInnerHtml(trump) {
    if (trump.symbol) {
        return `<span class="trump-icon trump-icon-text">${escapeHtml(trump.symbol)}</span>`;
    }
    const icon = TRUMP_ICONS[trump.id] || '';
    return `<span class="trump-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icon}</svg></span>`;
}

const trumpDescPopover = document.getElementById('trump-desc-popover');

function positionTrumpDesc(div) {
    const desc = div.dataset.trumpDesc;
    if (desc === undefined) return;
    const title = div.dataset.trumpTitle;
    trumpDescPopover.innerHTML = title
        ? `<span class="trump-desc-title">${escapeHtml(title)}</span>${escapeHtml(desc)}`
        : escapeHtml(desc);
    trumpDescPopover.classList.add('visible');

    const cardRect = div.getBoundingClientRect();
    const popRect = trumpDescPopover.getBoundingClientRect();
    const margin = 8;

    let left = cardRect.left + cardRect.width / 2 - popRect.width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - popRect.width - margin));

    let top = cardRect.top - popRect.height - 6;
    if (top < margin) top = cardRect.bottom + 6;

    trumpDescPopover.style.left = `${left}px`;
    trumpDescPopover.style.top = `${top}px`;
}

function hideTrumpDesc() {
    trumpDescPopover.classList.remove('visible');
}

function attachExpandToggle(div) {
    div.addEventListener('mouseenter', () => positionTrumpDesc(div));
    div.addEventListener('mouseleave', () => hideTrumpDesc());
    div.addEventListener('click', () => {
        triggerBump(div);
        const wasExpanded = div.classList.contains('expanded');
        document.querySelectorAll('.trump-card.expanded').forEach(c => c.classList.remove('expanded'));
        if (!wasExpanded) {
            div.classList.add('expanded');
            positionTrumpDesc(div);
        } else {
            hideTrumpDesc();
        }
    });
}

function playTrumpCard(div, index) {
    if (trumpPlayLocked) return;
    trumpPlayLocked = true;
    div.classList.add('playing');
    setTimeout(() => {
        socket.emit('play_trump', { code: roomCode, trumpIndex: index });
    }, 500);
}

function attachTrumpInteraction(div, index, canPlay) {
    if (isTouchDevice) {
        attachExpandToggle(div);
        div.addEventListener('dblclick', () => {
            if (!canPlay) return;
            playTrumpCard(div, index);
        });
    } else {
        div.addEventListener('mouseenter', () => positionTrumpDesc(div));
        div.addEventListener('mouseleave', () => hideTrumpDesc());
        div.addEventListener('click', () => {
            if (div.classList.contains('expanded')) {
                if (!canPlay) return;
                playTrumpCard(div, index);
            } else {
                triggerBump(div);
                document.querySelectorAll('.trump-card.expanded').forEach(c => c.classList.remove('expanded'));
                div.classList.add('expanded');
                positionTrumpDesc(div);
            }
        });
    }
}

function renderTrumpHand(containerId, trumps, canPlay, newCount = 0) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    if (trumps.length === 0) {
        container.innerHTML = '<p class="trump-empty-text">No Trump Cards</p>';
        return;
    }
    trumps.forEach((trump, index) => {
        const div = document.createElement('div');
        div.className = 'trump-card' + (canPlay ? '' : ' disabled');
        if (index >= trumps.length - newCount) {
            div.classList.add('trump-new');
        }
        if (containerId === 'my-trumps' && index >= seenTrumpCount) {
            div.classList.add('trump-unseen');
        }             
        div.innerHTML = trumpCardInnerHtml(trump)
            + (containerId === 'my-trumps'
                ? `<span class="trump-card-label">${escapeHtml(trump.symbol ? trump.symbol : trump.name)}</span>`
                : '');
        div.dataset.trumpTitle = trump.symbol ? '' : trump.name;
        div.dataset.trumpDesc = trump.symbol ? "Hidden (Cipher mode) — revealed once someone plays it." : trump.description;
        attachTrumpInteraction(div, index, canPlay);
        container.appendChild(div);
    });
}

function createTableTrumpElement(trump) {
    const div = document.createElement('div');
    div.className = 'trump-card table-trump mini';
    div.innerHTML = trumpCardInnerHtml(trump);
    div.dataset.trumpTitle = trump.symbol ? '' : trump.name;
    div.dataset.trumpDesc = trump.symbol ? "Hidden (Cipher mode) — revealed once someone plays it." : trump.description;
    attachExpandToggle(div);
    return div;
}

function renderTableTrumps(containerId, trumps) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    trumps.forEach(trump => {
        container.appendChild(createTableTrumpElement(trump));
    });
}

function tableTrumpsEqual(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}

function renderTableTrumpsDiff(containerId, oldTrumps, newTrumps) {
    const container = document.getElementById(containerId);
    const token = dealAnimationToken;
    const oldLen = oldTrumps.length;
    const newLen = newTrumps.length;
    const existingEls = [...container.children];

    for (let i = oldLen - 1; i >= newLen; i--) {
        const el = existingEls[i];
        if (!el) continue;
        el.classList.add('trump-exit');
        setTimeout(() => {
            if (dealAnimationToken !== token) return;
            el.remove();
        }, 300);
    }

    for (let i = 0; i < Math.min(oldLen, newLen); i++) {
        if (!tableTrumpsEqual(oldTrumps[i], newTrumps[i])) {
            const oldEl = existingEls[i];
            if (oldEl) oldEl.classList.add('trump-exit');
            setTimeout(() => {
                if (dealAnimationToken !== token) return;
                const newEl = createTableTrumpElement(newTrumps[i]);
                newEl.classList.add('trump-new', 'trump-landed-glow');
                if (oldEl && oldEl.parentElement === container) {
                    container.replaceChild(newEl, oldEl);
                } else {
                    container.appendChild(newEl);
                }
            }, 300);
        }
    }

    for (let i = oldLen; i < newLen; i++) {
        const el = createTableTrumpElement(newTrumps[i]);
        el.classList.add('trump-new', 'trump-landed-glow');
        container.appendChild(el);
    }
}

function flySnatchedCard(sourceEl) {
    const fab = document.getElementById('trumps-fab');
    if (!sourceEl || !fab) return;
    const startRect = sourceEl.getBoundingClientRect();
    const endRect = fab.getBoundingClientRect();

    const ghost = sourceEl.cloneNode(true);
    ghost.classList.remove('trump-exit');
    ghost.style.position = 'fixed';
    ghost.style.left = `${startRect.left}px`;
    ghost.style.top = `${startRect.top}px`;
    ghost.style.width = `${startRect.width}px`;
    ghost.style.height = `${startRect.height}px`;
    ghost.style.margin = '0';
    ghost.style.zIndex = '2000';
    ghost.style.pointerEvents = 'none';
    ghost.style.transition = 'transform 0.55s cubic-bezier(0.3, 0, 0.4, 1), opacity 0.55s ease-in';
    document.body.appendChild(ghost);

    const dx = (endRect.left + endRect.width / 2) - (startRect.left + startRect.width / 2);
    const dy = (endRect.top + endRect.height / 2) - (startRect.top + startRect.height / 2);

    requestAnimationFrame(() => {
        ghost.style.transform = `translate(${dx}px, ${dy}px) scale(0.35)`;
        ghost.style.opacity = '0.2';
    });

    setTimeout(() => {
        ghost.remove();
        fab.classList.remove('fab-pulse');
        void fab.offsetWidth;
        fab.classList.add('fab-pulse');
        setTimeout(() => fab.classList.remove('fab-pulse'), 400);
    }, 550);
}

function queueTrumpFlash(trump) {
    trumpFlashQueue.push(trump);
    processTrumpFlashQueue();
}

function processTrumpFlashQueue() {
    if (trumpFlashActive || trumpFlashQueue.length === 0) return;
    trumpFlashActive = true;
    const trump = trumpFlashQueue.shift();
    showTrumpFlashReveal(trump);
    pulseTrumpVignette();
    setTrumpFabCount(trumpFabDisplayedCount + 1);
    setTimeout(() => {
        document.getElementById('trump-flash-reveal').classList.remove('show');
        setTimeout(() => {
            trumpFlashActive = false;
            processTrumpFlashQueue();
        }, 250);
    }, 1300);
}

function showTrumpFlashReveal(trump) {
    const icon = document.getElementById('trump-flash-icon');
    const label = document.getElementById('trump-flash-label');
    const el = document.getElementById('trump-flash-reveal');
    icon.innerHTML = trumpCardInnerHtml(trump);
    label.textContent = trump.symbol ? 'New Trump' : trump.name;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
}

function pulseTrumpVignette() {
    const el = document.getElementById('trump-vignette-pulse');
    if (!el) return;
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
}

function updateTrumpHoardPulse(trumps, isMyTurn) {
    const fab = document.getElementById('trumps-fab');
    if (!fab) return;
    if (isMyTurn && !wasMyTurnLastRender) {
        trumpHoldStreak = trumps.length >= 3 ? trumpHoldStreak + 1 : 0;
    } else if (trumps.length < 3) {
        trumpHoldStreak = 0;
    }
    wasMyTurnLastRender = isMyTurn;
    fab.classList.toggle('hoard-pulse', trumpHoldStreak >= 2);
}

function syncOpponentTrumpCount(data, oppId) {
    if (typeof data.opponentTrumpCount !== 'number') return;
    const badge = document.getElementById('opponent-trump-badge');
    if (lastOpponentTrumpCount !== null && data.opponentTrumpCount > lastOpponentTrumpCount) {
        if (badge) {
            badge.classList.remove('badge-bump');
            void badge.offsetWidth;
            badge.classList.add('badge-bump');
        }
    }
    lastOpponentTrumpCount = data.opponentTrumpCount;
    if (badge) badge.textContent = `${data.opponentTrumpCount} Trump${data.opponentTrumpCount === 1 ? '' : 's'}`;
}

function setTrumpFabCount(count) {
    trumpFabDisplayedCount = count;
    const countEl = document.getElementById('trumps-fab-count');
    const fab = document.getElementById('trumps-fab');
    if (!countEl || !fab) return;
    countEl.textContent = count ? `${count}` : '';
    fab.classList.toggle('empty', count === 0);
    countEl.classList.remove('count-bump');
    void countEl.offsetWidth;
    countEl.classList.add('count-bump');
}

function showTrumpImpactBanner(text) {
    const el = document.getElementById('trump-impact-banner');
    if (!el) return;
    el.textContent = text;
    el.className = 'round-banner trump-goFor';
    void el.offsetWidth;
    el.classList.add('visible');
}

function animateDealSequence(data, isMyTurn, preDealTrumpCount = 0) {
    pendingDealAnimation = false;
    const myHandEl = document.getElementById('my-hand');
    const oppHandEl = document.getElementById('opponent-hand');
    const myTrumpsEl = document.getElementById('my-trumps');
    const myToken = dealAnimationToken;
    isDealingCards = true;

    const existingCards = [...myHandEl.children, ...oppHandEl.children];
    existingCards.forEach(el => el.classList.add('card-exit'));
    const exitDelay = existingCards.length ? 300 : 0;

    setTimeout(() => {
        if (myToken !== dealAnimationToken) { isDealingCards = false; return; }
        myHandEl.innerHTML = '';
        oppHandEl.innerHTML = '';
        myTrumpsEl.innerHTML = '';

        const steps = data.dealSequence;
        let i = 0;

        function playNextStep() {
            if (myToken !== dealAnimationToken) { isDealingCards = false; return; }
            if (i >= steps.length) {
                lastMyHandLength = data.hand.length;
                lastOpponentHandLength = data.opponentHand.length;
                isDealingCards = false;
                refreshActionButtons();
                renderTrumpHand('my-trumps', data.trumps, isMyTurn, 0);
                if (pendingAutoScroll) {
                    pendingAutoScroll = false;
                    scrollToGameStart();
                }
                return;
            }
            const step = steps[i];
            i++;

            const isMe = step.playerId === myPlayerId;
            const handContainerId = isMe ? 'my-hand' : 'opponent-hand';

            if (step.type === 'hidden' || step.type === 'shown') {
                const sourceHand = isMe ? data.hand : data.opponentHand;
                const card = step.type === 'hidden' ? sourceHand[0] : sourceHand[1];
                const el = createCardElement(card);
                el.classList.add('new-card');
                document.getElementById(handContainerId).appendChild(el);
                scheduleTransientClassCleanup(el, ['new-card']);
            } else if (step.type === 'trump' && isMe) {
                const newlyDealt = data.trumps.slice(preDealTrumpCount);
                renderTrumpHand('my-trumps', data.trumps, false, data.trumps.length);
                lastMyTrumpCount = data.trumps.length;
                newlyDealt.forEach(t => queueTrumpFlash(t));
            }

            setTimeout(playNextStep, DEAL_STEP_DELAY_MS);
        }

        playNextStep();
    }, exitDelay);
}

function forceFinishDeal() {
    if (!isDealingCards || !lastGameStateData) return;
    const data = lastGameStateData;
    const activePlayerId = data.turnOrder[data.currentPlayerIndex];
    const isMyTurn = activePlayerId === myPlayerId && !data.gameOver;

    renderHand('my-hand', data.hand, 0);
    renderHand('opponent-hand', data.opponentHand, 0);
    renderTrumpHand('my-trumps', data.trumps, isMyTurn, 0);
    lastMyHand = data.hand;
    lastOpponentHand = data.opponentHand;
    lastMyHandLength = data.hand.length;
    lastOpponentHandLength = data.opponentHand.length;
    lastMyTrumpCount = data.trumps.length;
    setTrumpFabCount(data.trumps.length);
    trumpFlashQueue = [];
    pendingDealAnimation = false;

    dealAnimationToken++;
    isDealingCards = false;
    refreshActionButtons();
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        forceFinishDeal();
    }
});

function buildWirePoints(height, amplitude, frequency, steps, phase, tiltDir, tiltAmount) {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const y = t * height;
        const squiggle = Math.sin(t * frequency * Math.PI * 2 + phase) * amplitude;
        const tilt = tiltDir * tiltAmount * t;
        pts.push([squiggle + tilt, y]);
    }
    return pts;
}

function wirePointsToPath(pts, centerX) {
    if (pts.length === 0) return '';
    let d = `M ${centerX + pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
        const [x, y] = pts[i];
        const [px, py] = pts[i - 1];
        const mx = (px + x) / 2, my = (py + y) / 2;
        d += ` Q ${centerX + px} ${py} ${centerX + mx} ${my}`;
    }
    const last = pts[pts.length - 1];
    d += ` L ${centerX + last[0]} ${last[1]}`;
    return d;
}

function createSvgPath(d, width, color, extraClass) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', color);
    p.setAttribute('stroke-width', width);
    p.setAttribute('stroke-linecap', 'butt');
    if (extraClass) p.setAttribute('class', extraClass);
    return p;
}

function createWireTerminal(cx, cy, r, color) {
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', cx);
    c.setAttribute('cy', cy);
    c.setAttribute('r', r);
    c.setAttribute('fill', color);
    return c;
}

function addWireFrayedEnd(svg, cx, cy, dirAngle, color, strandLen, strandWidth) {
    const offsets = [-36, -12, 12, 36];
    const lens = [strandLen * 0.8, strandLen, strandLen * 0.95, strandLen * 0.75];
    offsets.forEach((offDeg, idx) => {
        const ang = dirAngle + offDeg * Math.PI / 180;
        const len = lens[idx];
        const x2 = cx + Math.cos(ang) * len;
        const y2 = cy + Math.sin(ang) * len;
        const tick = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        tick.setAttribute('x1', cx);
        tick.setAttribute('y1', cy);
        tick.setAttribute('x2', x2);
        tick.setAttribute('y2', y2);
        tick.setAttribute('stroke', color);
        tick.setAttribute('stroke-width', strandWidth);
        tick.setAttribute('stroke-linecap', 'round');
        svg.appendChild(tick);
    });
}

function wireAngleOf(p1, p2) {
    return Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
}

function shadeRgb(rgb, factor) {
    return rgb.map(c => Math.min(255, Math.max(0, Math.round(c * factor))));
}
function rgbToHex(rgb) {
    return '#' + rgb.map(c => c.toString(16).padStart(2, '0')).join('');
}

const WIRE_COLORS = {
    normal: { outer: [180, 83, 9], inner: [251, 191, 36] },
    bad: { outer: [185, 28, 28], inner: [248, 113, 113] },
    good: { outer: [22, 163, 74], inner: [74, 222, 128] },
};

function wireShadeFactor(i) {
    return 0.72 + ((i * 53) % 100) / 100 * 0.28;
}

// 1.0 = no visible outline. Set to e.g. 0.90 to add a thin rim.
const WIRE_OUTLINE_RATIO = 1.0;

function drawWireSegment(svg, pts, centerX, outerW, outerColor, innerColor, coreClass) {
    const d = wirePointsToPath(pts, centerX);
    if (WIRE_OUTLINE_RATIO >= 1) {
        svg.appendChild(createSvgPath(d, outerW, innerColor, coreClass));
    } else {
        svg.appendChild(createSvgPath(d, outerW, outerColor));
        svg.appendChild(createSvgPath(d, outerW * WIRE_OUTLINE_RATIO, innerColor, coreClass));
    }
}

function renderWirePanel(containerId, wires, cutIndex = null, badSetIndices = [], intensity = 0, withFlourish = true) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    container.style.setProperty('--bomb-intensity', intensity.toFixed(2));
    const badSet = new Set(badSetIndices);

    const viewW = 10;
    const viewH = 36;
    const outerFactor = 0.62;
    let cutCellEl = null;

    wires.forEach((status, i) => {
        const cell = document.createElement('div');
        cell.className = 'wire-cell';

        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', `0 0 ${viewW} ${viewH}`);
        svg.setAttribute('width', '100%');
        svg.setAttribute('height', '100%');

        const centerX = viewW / 2;
        const amplitude = viewW * 0.14;
        const tiltAmount = viewW * 0.55;
        const phase = (i % 5) * 1.3;
        const tiltDir = i % 2 === 0 ? 1 : -1;
        const factor = wireShadeFactor(i);
        const outerW = viewW * outerFactor;
        const pts = buildWirePoints(viewH, amplitude, 1.1, 24, phase, tiltDir, tiltAmount);

        if (status === 'bad' || status === 'good') {
            const base = WIRE_COLORS[status];
            const outerColor = rgbToHex(shadeRgb(base.outer, factor));
            const innerColor = rgbToHex(shadeRgb(base.inner, factor));
            svg.style.color = innerColor;

            const gapStart = Math.floor(pts.length * 0.38);
            const gapEnd = Math.ceil(pts.length * 0.62);
            const topPts = pts.slice(0, gapStart + 1);
            const botPts = pts.slice(gapEnd);

            drawWireSegment(svg, topPts, centerX, outerW, outerColor, innerColor);
            drawWireSegment(svg, botPts, centerX, outerW, outerColor, innerColor);

            const first = pts[0], last = pts[pts.length - 1];
            svg.appendChild(createWireTerminal(centerX + first[0], first[1], viewW * 0.09, innerColor));
            svg.appendChild(createWireTerminal(centerX + last[0], last[1], viewW * 0.09, innerColor));

            const topEnd = topPts[topPts.length - 1];
            const botStart = botPts[0];
            const gapPixelHeight = botStart[1] - topEnd[1];
            const strandLen = Math.max(1.5, gapPixelHeight * 0.4);
            const strandWidth = Math.max(0.6, outerW * 0.14);

            const topPrev = topPts[topPts.length - 2];
            addWireFrayedEnd(svg, centerX + topEnd[0], topEnd[1], wireAngleOf(topPrev, topEnd), innerColor, strandLen, strandWidth);

            const botNext = botPts[1];
            addWireFrayedEnd(svg, centerX + botStart[0], botStart[1], wireAngleOf(botNext, botStart), innerColor, strandLen, strandWidth);

            if (withFlourish && i === cutIndex) {
                svg.classList.add('blink');
            }
        } else {
            const base = WIRE_COLORS.normal;
            const outerColor = rgbToHex(shadeRgb(base.outer, factor));
            const innerColor = rgbToHex(shadeRgb(base.inner, factor));

            let coreCls = 'wire-core';
            if (withFlourish && badSet.has(i)) coreCls += ' tease-bad';
            else if (withFlourish && cutIndex !== null) coreCls += ' tease-good';

            drawWireSegment(svg, pts, centerX, outerW, outerColor, innerColor, coreCls);

            const first = pts[0], last = pts[pts.length - 1];
            svg.appendChild(createWireTerminal(centerX + first[0], first[1], viewW * 0.09, innerColor));
            svg.appendChild(createWireTerminal(centerX + last[0], last[1], viewW * 0.09, innerColor));
        }

        cell.appendChild(svg);
        container.appendChild(cell);
        if (withFlourish && i === cutIndex) cutCellEl = cell;
    });

    if (cutCellEl) {
        const cellRect = cutCellEl.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const xPct = containerRect.width > 0 ? (cellRect.left + cellRect.width / 2 - containerRect.left) / containerRect.width : 0.5;
        spawnParticles(container, xPct, 0.85, '#f59e0b', 8, 'game-ember', true);
    }
}

function standingTagHtml(isStanding, isTurn, bothStood) {
    if (!isStanding) return '';
    if (bothStood) return '<span class="standing-tag both-stood">Round Over</span>';
    if (isTurn) return '';
    return '<span class="standing-tag">Standing</span>';
}

function triggerBump(el) {
    if (!el) return;
    el.classList.remove('bump-pulse');
    void el.offsetWidth;
    el.classList.add('bump-pulse');
}

function scheduleTransientClassCleanup(el, classNames, durationMs = 1850) {
    if (!el) return;
    setTimeout(() => {
        classNames.forEach(c => el.classList.remove(c));
    }, durationMs);
}

function spawnParticles(container, xPct, yPct, color, count, cls, riseOnly = false) {
    const rect = container.getBoundingClientRect();
    const x = rect.width * xPct;
    const y = rect.height * yPct;
    for (let i = 0; i < count; i++) {
        const p = document.createElement('div');
        p.className = cls;
        if (riseOnly) {
            p.style.setProperty('--dx', ((Math.random() - 0.5) * 20) + 'px');
        } else {
            const angle = Math.random() * Math.PI * 2;
            const dist = 20 + Math.random() * 30;
            p.style.setProperty('--dx', Math.cos(angle) * dist + 'px');
            p.style.setProperty('--dy', Math.sin(angle) * dist + 'px');
        }
        p.style.left = x + 'px';
        p.style.top = y + 'px';
        p.style.background = color;
        p.style.boxShadow = '0 0 6px ' + color;
        container.appendChild(p);
        p.addEventListener('animationend', () => p.remove());
    }
}

let sawIntroRAF = null;

function playSawIntroSweep(durationMs) {
    const marker = document.getElementById('saw-marker');
    const track = marker ? marker.parentElement : null;
    if (!marker || !track) return;
    if (sawIntroRAF) cancelAnimationFrame(sawIntroRAF);

    const trackWidth = track.getBoundingClientRect().width;
    const maxOffsetPx = trackWidth * 0.28;
    const cycleMs = 1900;
    const rampMs = 350;
    const startTime = performance.now();

    marker.classList.add('intro-sweep');

    function frame(now) {
        const elapsed = now - startTime;
        const raw = Math.sin((elapsed / cycleMs) * Math.PI * 2);
        let envelope = 1;
        if (elapsed < rampMs) envelope = elapsed / rampMs;
        else if (elapsed > durationMs - rampMs) envelope = Math.max(0, (durationMs - elapsed) / rampMs);
        marker.style.setProperty('--saw-intro-offset', `${raw * maxOffsetPx * envelope}px`);

        if (elapsed < durationMs) {
            sawIntroRAF = requestAnimationFrame(frame);
        } else {
            marker.style.removeProperty('--saw-intro-offset');
            marker.classList.remove('intro-sweep');
            sawIntroRAF = null;
        }
    }
    sawIntroRAF = requestAnimationFrame(frame);
}

function triggerSawSpin() {
    const sawMarker = document.getElementById('saw-marker');
    if (!sawMarker) return;
    sawMarker.classList.remove('spin-click');
    void sawMarker.offsetWidth;
    sawMarker.classList.add('spin-click');

    const track = sawMarker.parentElement;
    if (track) {
        const markerRect = sawMarker.getBoundingClientRect();
        const trackRect = track.getBoundingClientRect();
        const xPct = trackRect.width > 0 ? (markerRect.left + markerRect.width / 2 - trackRect.left) / trackRect.width : 0.5;
        spawnParticles(track, xPct, 0.5, '#f87171', 10, 'game-particle');
    }
}

function triggerChairJolt() {
    const chairIcon = document.getElementById('chair-label-icon');
    if (!chairIcon) return;
    chairIcon.classList.remove('jolt-click');
    void chairIcon.offsetWidth;
    chairIcon.classList.add('jolt-click');
}

function triggerBombWobble() {
    const bombIcon = document.getElementById('bomb-label-icon');
    if (!bombIcon) return;
    bombIcon.classList.remove('wobble-click');
    void bombIcon.offsetWidth;
    bombIcon.classList.add('wobble-click');
}

function playKillerIntroAnimation(killerType, durationMs) {
    if (killerType === 'saw') {
        playSawIntroSweep(durationMs);
    } else if (killerType === 'chair') {
        ['chair-voltage-panel-me', 'chair-voltage-panel-opp'].forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            el.classList.add('intro-surge');
            setTimeout(() => el.classList.remove('intro-surge'), durationMs);
        });
    } else if (killerType === 'bomb') {
        ['bomb-wire-panel-me', 'bomb-wire-panel-opp'].forEach(id => {
            const el = document.getElementById(id);
            if (!el) return;
            const backing = el.closest('.wire-backing');
            if (backing) {
                backing.classList.add('intro-arm-sweep');
                setTimeout(() => backing.classList.remove('intro-arm-sweep'), durationMs);
            }
            const cores = el.querySelectorAll('.wire-core');
            cores.forEach(c => c.classList.add('intro-arm'));
            setTimeout(() => cores.forEach(c => c.classList.remove('intro-arm')), durationMs);
        });
    }
}

function showTrumpToast(text, isFail = false) {
    const el = document.getElementById('trump-toast');
    el.textContent = text;
    el.classList.remove('visible', 'toast-fail');
    void el.offsetWidth;
    el.classList.add('visible');
    if (isFail) el.classList.add('toast-fail');
}

function queueInfoToast(text) {
    trumpToastQueue.push({ text, isFail: false });
    processTrumpToastQueue();
}

const ERROR_MESSAGES = {
    not_your_turn: "It's not your turn.",
    has_loser_card: "You already have a losing card this round — you can only stand.",
    busted: "You've already busted — you can only stand.",
    no_cards_left: "No cards left in the deck.",
    round_transitioning: "Hang on — the next round is starting.",
    invalid_guess: "Enter a valid guess.",
    invalid_trump_index: "That trump card isn't available.",
};

function friendlyErrorMessage(raw) {
    return ERROR_MESSAGES[raw] || raw;
}

function showGameError(message) {
    const el = document.getElementById('game-error-toast');
    if (!el) return;
    el.textContent = message;
    el.classList.remove('visible');
    void el.offsetWidth;
    el.classList.add('visible');
}

function showRoundBanner(roundEndInfo) {
    const el = document.getElementById('round-banner');
    const displayRoundNumber = Math.max(1, roundEndInfo.roundNumber - 1);
    let text, cls;
    if (roundEndInfo.tie) {
        text = `Round ${displayRoundNumber} — Tied!`;
        cls = 'tie';
    } else if (roundEndInfo.loserId === myPlayerId) {
        text = `Round ${displayRoundNumber} — You Lost`;
        cls = 'lose';
    } else {
        text = `Round ${displayRoundNumber} — You Won`;
        cls = 'win';
    }
    el.textContent = text;
    el.className = 'round-banner';
    void el.offsetWidth;
    el.classList.add('visible', cls);

    const killerBar = document.getElementById('killer-status-bar');
    const blessSaved = !!(roundEndInfo.killerResult && roundEndInfo.killerResult.blessSaved);
    killerBar.classList.remove('pulse', 'bless-pulse');
    void killerBar.offsetWidth;
    killerBar.classList.add(blessSaved ? 'bless-pulse' : 'pulse');
}

function startActionCooldown(duration) {
    isActionCooldown = true;
    refreshActionButtons();
    if (actionCooldownTimer) clearTimeout(actionCooldownTimer);
    actionCooldownTimer = setTimeout(() => {
        isActionCooldown = false;
        actionCooldownTimer = null;
        refreshActionButtons();
    }, duration);
}

function startKillerVoteCountdownIfNeeded() {
    if (killerVoteCountdownInterval) return;
    killerVoteDeadline = Date.now() + KILLER_VOTE_TIME_MS;
    tickKillerVoteCountdown();
    killerVoteCountdownInterval = setInterval(tickKillerVoteCountdown, 1000);
}

function tickKillerVoteCountdown() {
    const timerEl = document.getElementById('killer-vote-timer');
    const secondsLeft = Math.max(0, Math.ceil((killerVoteDeadline - Date.now()) / 1000));
    if (timerEl) timerEl.textContent = secondsLeft > 0 ? `${secondsLeft}s left to vote` : "Time's up — resolving...";
    if (secondsLeft <= 0) stopKillerVoteCountdown();
}

function stopKillerVoteCountdown() {
    if (killerVoteCountdownInterval) {
        clearInterval(killerVoteCountdownInterval);
        killerVoteCountdownInterval = null;
    }
    const timerEl = document.getElementById('killer-vote-timer');
    if (timerEl) timerEl.textContent = '';
}

function refreshActionButtons() {
    const data = lastGameStateData;
    if (!data) return;
    const activePlayerId = data.turnOrder[data.currentPlayerIndex];
    const isMyTurn = activePlayerId === myPlayerId && !data.gameOver;
    const isRoundEndNow = !!(data.roundEndInfo && data.opponentHandRevealed);
    const isTransitioningNow = pendingDealAnimation || isDealingCards || isRoundEndNow || isActionCooldown;
    const tutorialAllowsHit = !data.isTutorial || (data.tutorialStep && data.tutorialStep.allowedActions.includes('hit'));
    const tutorialAllowsStand = !data.isTutorial || (data.tutorialStep && data.tutorialStep.allowedActions.includes('stand'));
    document.getElementById('hit-btn').disabled = !isMyTurn || data.hasLoserCard || isTransitioningNow || !tutorialAllowsHit;
    document.getElementById('stand-btn').disabled = !isMyTurn || isTransitioningNow || !tutorialAllowsStand;
    document.getElementById('guess-input').disabled = !isMyTurn || isTransitioningNow;
    document.getElementById('guess-btn').disabled = !isMyTurn || isTransitioningNow;
    document.getElementById('forfeit-btn').classList.toggle('forfeit-tutorial-disabled', !!data.isTutorial);
}

function showRoundSuspense(onReveal) {
    const overlay = document.getElementById('round-suspense-overlay');
    const oppHand = document.getElementById('opponent-hand');
    const token = dealAnimationToken;

    overlay.classList.remove('show');
    void overlay.offsetWidth;
    overlay.classList.add('show');

    oppHand.classList.remove('suspense-pulse');
    void oppHand.offsetWidth;
    oppHand.classList.add('suspense-pulse');

    setTimeout(() => {
        overlay.classList.remove('show');
        oppHand.classList.remove('suspense-pulse');
        if (dealAnimationToken !== token) return;
        onReveal();
    }, TIMING.suspensePause);
}

function queueTrumpToasts(plays) {
    trumpToastQueue.push(...plays.map(p => {
        const name = p.trump.symbol ? p.trump.symbol : p.trump.name;
        let text = `${getPlayerName(p.playerId)} played ${name}`;
        if (p.success === false) text += ' — no effect';
        else if (p.wasExact === false) text += ' — closest available';
        return { text, isFail: p.success === false };
    }));
    processTrumpToastQueue();
}

function processTrumpToastQueue() {
    if (trumpToastActive || trumpToastQueue.length === 0) return;
    trumpToastActive = true;
    const { text, isFail } = trumpToastQueue.shift();
    showTrumpToast(text, isFail);
    setTimeout(() => {
        trumpToastActive = false;
        processTrumpToastQueue();
    }, 2500);
}

function updateTimerBar(fillEl, remainingSeconds, totalSeconds, animate) {
    if (!fillEl) return;
    const pct = Math.max(0, Math.min(100, (remainingSeconds / totalSeconds) * 100));
    fillEl.style.transition = animate ? 'none' : 'width 0.3s ease';
    fillEl.style.width = `${pct}%`;
    void fillEl.offsetWidth;
    fillEl.classList.toggle('critical', remainingSeconds <= totalSeconds * 0.15);
    fillEl.classList.toggle('low', remainingSeconds > totalSeconds * 0.15 && remainingSeconds <= totalSeconds * 0.35);
    if (animate) {
        fillEl.style.transition = `width ${Math.max(remainingSeconds, 0.1)}s linear`;
        requestAnimationFrame(() => {
            fillEl.style.width = '0%';
        });
    }
}

function lerp(a, b, t) { return a + (b - a) * t; }

function lerpRgb(c1, c2, t) {
    return [
        Math.round(lerp(c1[0], c2[0], t)),
        Math.round(lerp(c1[1], c2[1], t)),
        Math.round(lerp(c1[2], c2[2], t)),
    ];
}

const CHAIR_COLOR_TOP_LOW = [199, 210, 254];
const CHAIR_COLOR_TOP_HIGH = [252, 165, 165];
const CHAIR_COLOR_BOTTOM_LOW = [99, 102, 241];
const CHAIR_COLOR_BOTTOM_HIGH = [198, 47, 58];

function renderVoltagePanel(containerId, charges, intensity = 0) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    container.style.setProperty('--chair-intensity', intensity.toFixed(2));

    const t = Math.max(0, Math.min(1, intensity));
    const topColor = lerpRgb(CHAIR_COLOR_TOP_LOW, CHAIR_COLOR_TOP_HIGH, t);
    const bottomColor = lerpRgb(CHAIR_COLOR_BOTTOM_LOW, CHAIR_COLOR_BOTTOM_HIGH, t);
    const glowSize = 6 + t * 14;
    const glowAlpha = (0.6 + t * 0.3).toFixed(2);

    const background = `linear-gradient(180deg, rgb(${topColor.join(',')}), rgb(${bottomColor.join(',')}))`;
    const boxShadow = `0 0 ${glowSize}px rgba(${topColor.join(',')}, ${glowAlpha})`;

    for (let i = 0; i < CHAIR_MAX_CHARGES; i++) {
        const segment = document.createElement('div');
        if (i < charges) {
            segment.className = 'voltage-segment charged';
            segment.style.background = background;
            segment.style.boxShadow = boxShadow;
        } else {
            segment.className = 'voltage-segment';
        }
        container.appendChild(segment);
    }
}

function triggerChairShock(containerId) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.classList.remove('shock');
    void el.offsetWidth;
    el.classList.add('shock');
    spawnParticles(el, 0.5, 0.3, '#fde68a', 10, 'game-particle');
}

function renderStrikeTrack(containerId, strikes) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    for (let i = 0; i < BOMB_STRIKES_TO_LOSE; i++) {
        const slot = document.createElement('div');
        let cls = 'strike-slot';
        if (i < strikes) cls += ' triggered';
        if (i === BOMB_STRIKES_TO_LOSE - 1) cls += ' final-strike';
        slot.className = cls;
        slot.innerHTML = '<span class="strike-slot-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg></span>';
        container.appendChild(slot);
    }
}

function setHandValueHtml(elId, html, changed) {
    const el = document.getElementById(elId);
    el.innerHTML = html;
    if (changed) {
        const numEl = el.querySelector('.hand-value-num');
        if (numEl) {
            numEl.classList.remove('value-punch');
            void numEl.offsetWidth;
            numEl.classList.add('value-punch');
        }
    }
}

function applyRoundOutcomeGlow(data, myId, oppId) {
    const info = data.roundEndInfo;
    if (!info) return;
    let myClass, oppClass;
    if (info.tie) {
        myClass = 'outcome-tie';
        oppClass = 'outcome-tie';
    } else if (info.loserId === myId) {
        myClass = 'outcome-lose';
        oppClass = 'outcome-win';
    } else {
        myClass = 'outcome-win';
        oppClass = 'outcome-lose';
    }
    const myNumEl = document.querySelector('#my-hand-value .hand-value-num');
    const oppNumEl = document.querySelector('#opponent-hand-value .hand-value-num');
    [[myNumEl, myClass], [oppNumEl, oppClass]].forEach(([el, cls]) => {
        if (!el) return;
        el.classList.remove('outcome-win', 'outcome-lose', 'outcome-tie', 'outcome-reveal');
        void el.offsetWidth;
        el.classList.add(cls, 'outcome-reveal');
    });
}

function clearRoundOutcomeGlow() {
    document.querySelectorAll('.hand-value-num.outcome-win, .hand-value-num.outcome-lose, .hand-value-num.outcome-tie')
        .forEach(el => el.classList.remove('outcome-win', 'outcome-lose', 'outcome-tie', 'outcome-reveal'));
}

const KILLER_GLOW_COLORS = {
    saw: '129,140,248',
    chair: '129,140,248',
    bomb: '129,140,248',
};

const DANGER_COLORS = {
    saw: '198,47,58',
    chair: '198,47,58',
    bomb: '198,47,58',
};

function computeMyDangerFraction(data, myId) {
    const killerType = data.matchConfig.killerType;
    if (killerType === 'saw') {
        const isFirst = data.turnOrder[0] === myId;
        const position = data.killerState.position;
        const myDistance = isFirst ? position + SAW_DISTANCE_TO_DEATH : SAW_DISTANCE_TO_DEATH - position;
        return Math.max(0, Math.min(1, 1 - myDistance / SAW_DISTANCE_TO_DEATH));
    }
    if (killerType === 'chair') {
        return Math.max(0, Math.min(1, data.killerState.charges[myId] / CHAIR_MAX_CHARGES));
    }
    if (killerType === 'bomb') {
        const strikes = data.killerState.strikes[myId];
        const wiresLeft = data.killerState.wires[myId].filter(w => w === null).length;
        const strikeDanger = strikes / BOMB_STRIKES_TO_LOSE;
        const wireDanger = 1 - (wiresLeft / BOMB_TOTAL_WIRES);
        return Math.max(0, Math.min(1, strikeDanger * 0.7 + wireDanger * 0.3));
    }
    return 0;
}

function getDangerDetail(data, myId) {
    const fraction = computeMyDangerFraction(data, myId);
    const killerType = data.matchConfig.killerType;
    let label;
    if (killerType === 'saw') {
        const isFirst = data.turnOrder[0] === myId;
        const position = data.killerState.position;
        const myDistance = isFirst ? position + SAW_DISTANCE_TO_DEATH : SAW_DISTANCE_TO_DEATH - position;
        label = `${myDistance} space${myDistance === 1 ? '' : 's'} from the saw`;
    } else if (killerType === 'chair') {
        const charges = data.killerState.charges[myId];
        label = `${charges}/${CHAIR_MAX_CHARGES} charges`;
    } else if (killerType === 'bomb') {
        const wiresLeft = data.killerState.wires[myId].filter(w => w === null).length;
        label = wiresLeft > 0 ? `${wiresLeft} wire${wiresLeft === 1 ? '' : 's'} left` : 'No wires left';
    } else {
        label = 'N/A';
    }
    return { fraction, label };
}

function updateDangerVignette(data, myId, oppId) {
    const { fraction, label } = getDangerDetail(data, myId);
    if (fraction >= closestCallFraction) {
        closestCallFraction = fraction;
        closestCallLabel = label;
    }
    if (oppId) {
        const oppDetail = getDangerDetail(data, oppId);
        if (oppDetail.fraction >= opponentClosestCallFraction) {
            opponentClosestCallFraction = oppDetail.fraction;
            opponentClosestCallLabel = oppDetail.label;
        }
    }
    const vignette = document.getElementById('danger-vignette');
    if (!vignette) return;
    vignette.style.setProperty('--danger', fraction.toFixed(2));
    vignette.style.setProperty('--danger-color-rgb', DANGER_COLORS[data.matchConfig.killerType] || DANGER_COLORS.saw);
    vignette.classList.toggle('pulse-fast', fraction > 0.75);
}

function renderKillerBar(data, myId, oppId, withFlourish = true) {
    updateDangerVignette(data, myId, oppId);
    document.getElementById('killer-status-bar').style.setProperty('--killer-glow-rgb', KILLER_GLOW_COLORS[data.matchConfig.killerType] || KILLER_GLOW_COLORS.saw);
    document.getElementById('killer-saw').style.display = 'none';
    document.getElementById('killer-chair').style.display = 'none';
    document.getElementById('killer-bomb').style.display = 'none';

    const killerType = data.matchConfig.killerType;
    const [p0, p1] = data.turnOrder;

    if (killerType === 'saw') {
        document.getElementById('killer-saw').style.display = 'block';
        const position = data.killerState.position;
        const percent = ((position + SAW_DISTANCE_TO_DEATH) / (SAW_DISTANCE_TO_DEATH * 2)) * 100;
        document.getElementById('saw-marker').style.left = `calc(${percent}% - ${percent * 0.26}px + 13px)`;

        const distLeft = position + SAW_DISTANCE_TO_DEATH;
        const distRight = SAW_DISTANCE_TO_DEATH - position;

        const closestDistance = Math.min(distLeft, distRight);
        const sawIntensity = Math.max(0, Math.min(1, 1 - closestDistance / SAW_DISTANCE_TO_DEATH));
        document.getElementById('killer-saw').style.setProperty('--saw-intensity', sawIntensity.toFixed(2));

        const dangerLeftEl = document.getElementById('saw-danger-left');
        const dangerRightEl = document.getElementById('saw-danger-right');
        dangerLeftEl.textContent = `${distLeft} to death`;
        dangerRightEl.textContent = `${distRight} to death`;
        dangerLeftEl.classList.toggle('critical', distLeft <= 3);
        dangerRightEl.classList.toggle('critical', distRight <= 3);

        document.getElementById('saw-label-left').textContent =
            `${getPlayerName(p0)}${p0 === myId ? ' (You)' : ''}`;
        document.getElementById('saw-label-right').textContent =
            `${getPlayerName(p1)}${p1 === myId ? ' (You)' : ''}`;
    } else if (killerType === 'chair') {
        document.getElementById('killer-chair').style.display = 'block';
        const myCharges = data.killerState.charges[myId];
        const oppCharges = data.killerState.charges[oppId];

        document.getElementById('chair-name-me').textContent = 'You';
        document.getElementById('chair-name-opp').textContent = getPlayerName(oppId);
        document.getElementById('chair-name-opp').title = getPlayerName(oppId);

        const countMeEl = document.getElementById('chair-count-me');
        countMeEl.textContent = `${myCharges}/${CHAIR_MAX_CHARGES}`;
        countMeEl.classList.toggle('danger', myCharges >= CHAIR_MAX_CHARGES * 0.7);

        const countOppEl = document.getElementById('chair-count-opp');
        countOppEl.textContent = `${oppCharges}/${CHAIR_MAX_CHARGES}`;
        countOppEl.classList.toggle('danger', oppCharges >= CHAIR_MAX_CHARGES * 0.7);

        renderVoltagePanel('chair-voltage-panel-me', myCharges, computeMyDangerFraction(data, myId));
        renderVoltagePanel('chair-voltage-panel-opp', oppCharges, computeMyDangerFraction(data, oppId));

        const kr = data.roundEndInfo && data.roundEndInfo.killerResult;
        if (withFlourish && kr && data.roundEndInfo.loserId === myId) triggerChairShock('chair-voltage-panel-me');
        if (withFlourish && kr && data.roundEndInfo.loserId === oppId) triggerChairShock('chair-voltage-panel-opp');
    } else if (killerType === 'bomb') {
        document.getElementById('killer-bomb').style.display = 'block';
        document.getElementById('bomb-name-me').textContent = 'You';
        document.getElementById('bomb-name-opp').textContent = getPlayerName(oppId);
        document.getElementById('bomb-name-opp').title = getPlayerName(oppId);

        const wiresArrMe = data.killerState.wires[myId];
        const wiresArrOpp = data.killerState.wires[oppId];
        const wiresMe = wiresArrMe.filter(w => w === null).length;
        const wiresOpp = wiresArrOpp.filter(w => w === null).length;

        const wireLabelMe = document.getElementById('bomb-wires-me');
        wireLabelMe.textContent = wiresMe > 0 ? `${wiresMe} wires left` : 'No wires left!';
        wireLabelMe.classList.toggle('danger', wiresMe === 0);

        const wireLabelOpp = document.getElementById('bomb-wires-opp');
        wireLabelOpp.textContent = wiresOpp > 0 ? `${wiresOpp} wires left` : 'No wires left!';
        wireLabelOpp.classList.toggle('danger', wiresOpp === 0);

        const kr = data.roundEndInfo && data.roundEndInfo.killerResult;
        const cutIndexMe = (kr && data.roundEndInfo.loserId === myId) ? kr.cutIndex : null;
        const cutIndexOpp = (kr && data.roundEndInfo.loserId === oppId) ? kr.cutIndex : null;
        const badSetMe = (kr && data.roundEndInfo.loserId === myId) ? (kr.badSetIndices || []) : [];
        const badSetOpp = (kr && data.roundEndInfo.loserId === oppId) ? (kr.badSetIndices || []) : [];

        renderWirePanel('bomb-wire-panel-me', wiresArrMe, cutIndexMe, badSetMe, computeMyDangerFraction(data, myId), withFlourish);
        renderWirePanel('bomb-wire-panel-opp', wiresArrOpp, cutIndexOpp, badSetOpp, computeMyDangerFraction(data, oppId), withFlourish);
        renderStrikeTrack('bomb-strike-track-me', data.killerState.strikes[myId]);
        renderStrikeTrack('bomb-strike-track-opp', data.killerState.strikes[oppId]);
    }
}

function revealKillerBarIntro(killerType) {
    killerBarBusyUntil = Date.now() + TIMING.killerIntroDealDelayMs;
    const killerContent = document.getElementById('killer-bar-content');
    const killerIcon = document.getElementById('killer-bar-icon');
    const killerBar = document.getElementById('killer-status-bar');

    killerContent.classList.remove('collapsed');
    killerIcon.classList.remove('collapsed');

    playKillerIntroAnimation(killerType, TIMING.killerIntroDealDelayMs);

    setTimeout(() => {
        killerBar.classList.remove('pulse', 'bless-pulse');
        void killerBar.offsetWidth;
        killerBar.classList.add('pulse');

        if (killerType === 'saw') triggerSawSpin();
        else if (killerType === 'chair') triggerChairJolt();
        else if (killerType === 'bomb') triggerBombWobble();
    }, TIMING.killerBarOpenMs);

    if (killerBarAutoCollapseTimer) clearTimeout(killerBarAutoCollapseTimer);
    killerBarAutoCollapseTimer = setTimeout(() => {
        if (killerBarPinnedOpen) return;
        killerContent.classList.add('collapsed');
        killerIcon.classList.add('collapsed');
        killerBarAutoCollapseTimer = null;
    }, TIMING.killerBarHold);
}

function scrollToGameStart() {
    const target = document.getElementById('killer-status-bar');
    if (!target) return;
    const stickyGroup = document.getElementById('sticky-header-group');
    const headerHeight = stickyGroup ? stickyGroup.getBoundingClientRect().height : 0;
    const targetTop = target.getBoundingClientRect().top + window.scrollY - headerHeight - 12;
    window.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
}

function showGameOverScreen(data) {
    const won = data.winner && data.winner.id === myPlayerId;
    const badge = document.getElementById('gameover-badge');
    const killerType = data.matchConfig.killerType;
    const badgeIconKey = won ? 'win' : killerType;
    badge.className = 'gameover-badge badge-' + badgeIconKey;
    badge.innerHTML = KILLER_ART[badgeIconKey] || '';
    document.getElementById('gameover-plaque').classList.toggle('plaque-dead', !won && !data.isTutorial);
    void badge.offsetWidth;
    badge.classList.add('pop');
    if (data.gameOver && !data.winner) {
        console.warn('[GameOver] gameOver=true but winner is missing', data);
    }

    const headline = document.getElementById('gameover-headline');
    const sub = document.getElementById('gameover-sub');
    if (data.isTutorial) {
        headline.textContent = 'Lesson Complete';
        headline.className = 'gameover-headline win';
        sub.textContent = data.tutorialType === 'killers'
            ? "You've seen how all three killers finish the job. Same rule every time — keep losing, and the bet decides how fast it happens."
            : "That's the tutorial. You know how to play — go find out if you're any good at it.";
    } else {
        headline.textContent = won ? 'You Survived' : 'You Died';
        headline.className = 'gameover-headline ' + (won ? 'win' : 'lose');
        sub.textContent = lastForfeitedName
            ? `${lastForfeitedName} disconnected and didn't return.`
            : lastForfeitByPlayerId !== null
                ? (lastForfeitByPlayerId === myPlayerId ? 'You forfeited the match.' : `${lastForfeitByName} forfeited the match.`)
                : (data.winner
                    ? `${won ? 'You' : getPlayerName(data.winner.id)} outlasted the killer.`
                    : 'The match has ended.');
    }

    const killerLabel = { saw: 'The Saw', chair: 'The Chair', bomb: 'The Bomb' }[data.matchConfig.killerType] || data.matchConfig.killerType;
    const closestCallToShow = won ? closestCallLabel : opponentClosestCallLabel;
    const closestCallRowLabel = won ? 'Closest Call' : "Opponent's Closest Call";
    document.getElementById('gameover-stats').innerHTML = `
        <div class="gameover-stat-row"><span>Rounds Played</span><span>${matchRoundsPlayed}</span></div>
        <div class="gameover-stat-row"><span>Killer</span><span>${killerLabel}</span></div>
        <div class="gameover-stat-row"><span>${closestCallRowLabel}</span><span>${closestCallToShow}</span></div>
    `;

    const rematchBtn = document.getElementById('gameover-rematch-btn');
    if (rematchDisableTimer) { clearTimeout(rematchDisableTimer); rematchDisableTimer = null; }
    if (data.isTutorial) {
        rematchBtn.style.display = 'none';
    } else {
        rematchBtn.style.display = (myPlayerId === hostId) ? 'block' : 'none';
        if (lastForfeitedName) {
            rematchBtn.disabled = true;
            rematchBtn.textContent = 'Opponent disconnected';
        } else {
            rematchBtn.disabled = false;
            rematchBtn.textContent = 'Rematch';
            rematchDisableTimer = setTimeout(() => {
                rematchBtn.disabled = true;
                rematchBtn.textContent = 'Rematch unavailable';
            }, REMATCH_WINDOW_MS);
        }
    }

    showScreen('gameover');
}

function playDeathFlash(cls, iconKey, withShake, callback) {
    const overlay = document.getElementById('death-flash-overlay');
    const iconWrap = document.getElementById('death-icon-wrap');
    const iconEl = document.getElementById('death-icon');
    const blast = document.getElementById('death-flash-blast');
    if (!overlay) { callback(); return; }

    overlay.className = 'death-flash-overlay ' + cls;
    if (iconEl) iconEl.innerHTML = DEATH_ICONS[iconKey] || '';
    if (iconWrap) iconWrap.className = 'death-icon-wrap reveal loop-' + iconKey;

    if (withShake && blast) {
        blast.classList.remove('show');
        void blast.offsetWidth;
        blast.classList.add('show');
        const root = document.getElementById('game-root');
        if (root) {
            root.classList.remove('shake');
            void root.offsetWidth;
            root.classList.add('shake');
        }
    }

    setTimeout(() => {
        overlay.className = 'death-flash-overlay';
        if (iconWrap) iconWrap.className = 'death-icon-wrap';
        if (blast) blast.classList.remove('show');
        callback();
    }, 5000);
}

function transitionToGameOver(data) {
    const won = data.winner && data.winner.id === myPlayerId;
    const killerType = data.matchConfig.killerType;
    const cls = won ? 'show-win' : (killerType === 'bomb' ? 'show-bomb' : (killerType === 'chair' ? 'show-chair' : 'show-saw'));
    const iconKey = won ? 'win' : killerType;
    const withShake = !won && killerType === 'bomb';
    playDeathFlash(cls, iconKey, withShake, () => showGameOverScreen(data));
}

document.getElementById('gameover-rematch-btn').addEventListener('click', () => {
    if (botRematchReady) {
        openKillerPickModal('rematch');
        return;
    }
    const oppIsBot = lastGameStateData && lastGameStateData.players.some(p => p.id !== myPlayerId && p.isBot);
    pendingBotRematch = oppIsBot;
    socket.emit('rematch', { code: roomCode });
});

document.getElementById('gameover-lobby-btn').addEventListener('click', () => {
    roomCode = null;
    myPlayerId = null;
    botRematchReady = false;
    showScreen('lobby');
});

function renderGameState(data) {
    currentPlayers = data.players;

    const tutorialCard = document.getElementById('tutorial-instruction-card');
    const tutorialCardBody = document.getElementById('tutorial-card-body');
    const tutorialCollapseIcon = document.getElementById('tutorial-collapse-icon');
    if (data.tutorialComplete) {
        tutorialCard.style.display = 'block';
        setTutorialCardAttachment(true);
        if (lastTutorialStepId !== 'complete') {
            tutorialCardBody.classList.remove('collapsed');
            tutorialCollapseIcon.classList.remove('collapsed');
            tutorialCard.classList.remove('step-pulse');
            void tutorialCard.offsetWidth;
            tutorialCard.classList.add('step-pulse');
            resetTutorialTypewriter();
        }
        lastTutorialStepId = 'complete';
        document.getElementById('tutorial-step-count').textContent = 'Tutorial complete!';
        typeTutorialText("That's the basics. You know how to play, how to lose, and what happens when you do. The Chair and the Bomb work the same way as the Saw — different meter, same ending if you're careless. Go on, try it for real — or wait for me to walk you through the others.");
        document.getElementById('tutorial-next-btn').style.display = 'none';
        applyTutorialHighlights([], null);
    } else if (data.isTutorial && data.tutorialStep) {
        tutorialCard.style.display = 'block';
        setTutorialCardAttachment(true);
        const stepChanged = lastTutorialStepId !== data.tutorialStep.id;
        if (stepChanged) {
            tutorialCardBody.classList.remove('collapsed');
            tutorialCollapseIcon.classList.remove('collapsed');
            tutorialCard.classList.remove('step-pulse');
            void tutorialCard.offsetWidth;
            tutorialCard.classList.add('step-pulse');
            resetTutorialTypewriter();
        }
        lastTutorialStepId = data.tutorialStep.id;
        document.getElementById('tutorial-step-count').textContent = `Step ${data.tutorialStep.stepNumber} of ${data.tutorialStep.totalSteps}`;

        if (stepChanged && data.tutorialStep.requiresAction === 'killer_bar_opened' && !data.tutorialAwaitingNext) {
            const killerContentEl = document.getElementById('killer-bar-content');
            const willBeOpen = data.tutorialKillerIntro || (killerContentEl && !killerContentEl.classList.contains('collapsed'));
            if (willBeOpen) {
                socket.emit('tutorial_ui_action', { code: roomCode, action: 'killer_bar_opened' });
            }
        }

        const isOutcomeText = data.tutorialAwaitingNext && !!data.tutorialStep.successMessage;
        const displayText = isOutcomeText ? data.tutorialStep.successMessage : data.tutorialStep.instruction;
        const showNextBtn = (data.tutorialStep.requiresAction === null && !data.tutorialStep.noManualAdvance) || data.tutorialAwaitingNext;
        const nextBtnEl = document.getElementById('tutorial-next-btn');
        nextBtnEl.textContent = (data.tutorialStep.holdFinalReveal && data.gameOver) ? 'Finish' : 'Next';

        const isPlayerTriggeredSwap = isOutcomeText && !!data.tutorialStep.requiresAction;

        const isRevealing = !!(data.roundEndInfo && !data.tutorialAwaitingNext);
        if (isRevealing) {
            tutorialCardBody.classList.add('collapsed');
            tutorialCollapseIcon.classList.add('collapsed');
            nextBtnEl.style.display = 'none';
        } else {
            tutorialCardBody.classList.remove('collapsed');
            tutorialCollapseIcon.classList.remove('collapsed');
            nextBtnEl.style.display = 'none';
            typeTutorialText(displayText, isOutcomeText, () => {
                nextBtnEl.style.display = showNextBtn ? 'block' : 'none';
            }, {
                pauseMs: isPlayerTriggeredSwap ? 350 : 2800,
                skipCurrent: isPlayerTriggeredSwap,
            });
        }

        applyTutorialHighlights(
            data.tutorialStep.highlightElements || [],
            data.tutorialAwaitingNext ? null : (data.tutorialStep.highlightButton || null)
        );
    } else {
        tutorialCard.style.display = 'none';
        setTutorialCardAttachment(false);
        lastTutorialStepId = null;
        resetTutorialTypewriter();
        applyTutorialHighlights([], null);
    }

    lastGameStateData = data;
    trumpPlayLocked = false;

    const isRoundEnd = !!(data.roundEndInfo && data.opponentHandRevealed);
    let isNewRoundEndReveal = false;

    if (pendingRoundReset && !isRoundEnd) {
        lastMyHandLength = 0;
        lastOpponentHandLength = 0;
        lastMyHand = [];
        lastOpponentHand = [];
        lastMyTableTrumps = [];
        lastOpponentTableTrumps = [];
        pendingRoundReset = false;
    }
    const oppId = data.turnOrder.find(id => id !== myPlayerId);
    syncOpponentTrumpCount(data, oppId);

    let refreshResetPlayerId = null;
    let misdealResetPlayerId = null;
    let myHandValueChanged = false;
    let oppHandValueChanged = false;

    if (data.lastTrumpPlays && data.lastTrumpPlays.length > 0) {
        const relevantPlays = data.lastTrumpPlays.filter(p => p.playerId !== myPlayerId || p.success === false || p.wasExact === false);
        if (relevantPlays.length > 0) queueTrumpToasts(relevantPlays);

        const mySnatch = data.lastTrumpPlays.find(p => p.playerId === myPlayerId && p.trump.id === 'snatch' && p.success !== false);
        if (mySnatch) {
            const oppTableEl = document.getElementById('opponent-table-trumps');
            if (oppTableEl && oppTableEl.lastElementChild) {
                flySnatchedCard(oppTableEl.lastElementChild);
            }
        }

        const refreshPlay = data.lastTrumpPlays.find(p => p.trump.id === 'refresh' && p.success !== false);
        if (refreshPlay) refreshResetPlayerId = refreshPlay.playerId;

        const misdealPlay = data.lastTrumpPlays.find(p => p.trump.id === 'misdeal' && p.success !== false);
        if (misdealPlay) misdealResetPlayerId = misdealPlay.playerId === myPlayerId ? oppId : myPlayerId;
    }

    if (data.secondChanceEvents && data.secondChanceEvents.length > 0) {
        data.secondChanceEvents.forEach(ev => {
            const who = ev.savedPlayerId === myPlayerId ? 'You' : getPlayerName(ev.savedPlayerId);
            queueInfoToast(`Second Chance! ${who} would've busted on ${ev.cardValue} — shuffled back.`);
            if (ev.cardValue === null) return;
            const containerId = ev.savedPlayerId === myPlayerId ? 'my-hand' : 'opponent-hand';
            const container = document.getElementById(containerId);
            if (!container) return;
            const ghost = createCardElement({ value: ev.cardValue, hidden: false });
            ghost.classList.add('new-card', 'card-drawn-glow');
            container.appendChild(ghost);
            setTimeout(() => {
                ghost.classList.add('card-exit');
                setTimeout(() => ghost.remove(), 300);
            }, 600);
        });
    }

    const targetChanged = lastTargetNumber !== null && data.targetNumber !== lastTargetNumber;
    const targetEl = document.getElementById('target-number');
    if (targetChanged) {
        targetEl.classList.remove('flash');
        void targetEl.offsetWidth;
        targetEl.classList.add('flash');
    }
    targetEl.textContent = data.targetNumber;
    lastTargetNumber = data.targetNumber;

    const betEl = document.getElementById('current-bet');
    if (lastBet !== null && data.bet !== lastBet) {
        betEl.classList.remove('flash');
        void betEl.offsetWidth;
        betEl.classList.add('flash');
        if (data.isTutorial) {
            betEl.classList.remove('tutorial-spotlight');
            void betEl.offsetWidth;
            betEl.classList.add('tutorial-spotlight');
            setTimeout(() => betEl.classList.remove('tutorial-spotlight'), 2400);
        }
    }
    betEl.textContent = data.bet;
    lastBet = data.bet;

    const activePlayerId = data.turnOrder[data.currentPlayerIndex];
    const isMyTurn = activePlayerId === myPlayerId && !data.gameOver;
    document.getElementById('turn-indicator').textContent =
        activePlayerId === myPlayerId ? "Your turn" : `${getPlayerName(activePlayerId)}'s turn`;

    const activePlayerObj = data.players.find(p => p.id === activePlayerId);
    const isBotTurn = !!(activePlayerObj && activePlayerObj.isBot);

    const isBlitzMode = data.matchConfig.gameModes.includes('blitz');
    const tutorialTimerShowing = data.isTutorial && data.tutorialTimerActive;
    const showTimer = tutorialTimerShowing || (data.timerEnabled && data.timerActive && !data.gameOver && !data.roundEndInfo && !isBotTurn);
    const timerStandardEl = document.getElementById('timer-bar-standard');
    const timerBlitzEl = document.getElementById('timer-bar-blitz');

    if (!showTimer) {
        timerStandardEl.style.display = 'none';
        timerBlitzEl.style.display = 'none';
    } else if (tutorialTimerShowing) {
        timerBlitzEl.style.display = 'none';
        timerStandardEl.style.display = 'block';
        updateTimerBar(document.getElementById('timer-bar-standard-fill'), data.tutorialTimerRemainingSeconds, data.tutorialTimerDurationSeconds, true);
    } else if (isBlitzMode) {
        timerStandardEl.style.display = 'none';
        timerBlitzEl.style.display = 'flex';
        document.getElementById('blitz-timer-label-opp').textContent = getPlayerName(oppId);

        const myBankMs = data.blitzTimeRemaining[myPlayerId] ?? BLITZ_BASE_TIME_MS;
        const oppBankMs = data.blitzTimeRemaining[oppId] ?? BLITZ_BASE_TIME_MS;
        const myFill = document.getElementById('timer-bar-blitz-me');
        const oppFill = document.getElementById('timer-bar-blitz-opp');
        myFill.parentElement.style.display = 'block';
        oppFill.parentElement.style.display = 'block';

        if (activePlayerId === myPlayerId) {
            updateTimerBar(myFill, data.turnRemainingSeconds, BLITZ_BASE_TIME_MS / 1000, true);
            updateTimerBar(oppFill, oppBankMs / 1000, BLITZ_BASE_TIME_MS / 1000, false);
        } else {
            updateTimerBar(oppFill, data.turnRemainingSeconds, BLITZ_BASE_TIME_MS / 1000, !isBotTurn);
            updateTimerBar(myFill, myBankMs / 1000, BLITZ_BASE_TIME_MS / 1000, false);
        }
    } else {
        timerBlitzEl.style.display = 'none';
        timerStandardEl.style.display = 'block';
        updateTimerBar(document.getElementById('timer-bar-standard-fill'), data.turnRemainingSeconds, (STANDARD_BASE_TIME_MS / 1000) - 0.5, !isBotTurn);
    }

    const isTransitioning = !!data.dealSequence || pendingDealAnimation || isDealingCards || isRoundEnd || isActionCooldown;
    refreshActionButtons();

    const isMindReader = data.matchConfig.gameModes.includes('mind_reader');
    const guessRow = document.getElementById('guess-row');
    guessRow.style.display = isMindReader ? 'flex' : 'none';
    document.getElementById('guess-input').max = data.targetNumber - 1;

    if (!isRoundEnd) {
        renderKillerBar(data, myPlayerId, oppId);
        if (pendingKillerBarIntro) {
            pendingKillerBarIntro = false;
            revealKillerBarIntro(data.matchConfig.killerType);
        }
        if (data.tutorialKillerIntro) {
            revealKillerBarIntro(data.matchConfig.killerType);
        }
    }

    document.getElementById('opponent-name-text').textContent = getPlayerName(oppId);
    const oppPlayerObj = data.players.find(p => p.id === oppId);
    const oppBadge = document.getElementById('opponent-disconnected-badge');
    if (oppBadge) oppBadge.style.display = (oppPlayerObj && oppPlayerObj.status === 'disconnected') ? 'inline-block' : 'none';

    if (data.dealSequence) {
        dealAnimationToken++;
        pendingDealAnimation = true;
        clearRoundOutcomeGlow();
        lastRoundEndRevealKey = null;
        renderNextCardSlot(data.nextCardHighlight, data.deckSize > 0);
        renderTableTrumps('my-table-trumps', data.tableTrumps);
        renderTableTrumps('opponent-table-trumps', data.opponentTableTrumps);
        lastMyTableTrumps = data.tableTrumps;
        lastOpponentTableTrumps = data.opponentTableTrumps;
        lastOpponentTrumpCount = typeof data.opponentTrumpCount === 'number' ? data.opponentTrumpCount : lastOpponentTrumpCount;   // ADD
        const preDealTrumpCount = lastMyTrumpCount;
        lastMyTrumpCount = data.trumps.length;

        const waitMs = Math.max(0, killerBarBusyUntil - Date.now());
        const token = dealAnimationToken;
        if (waitMs > 0) {
            setTimeout(() => {
                if (dealAnimationToken !== token) { pendingDealAnimation = false; return; }
                animateDealSequence(data, isMyTurn, preDealTrumpCount);
            }, waitMs);
        } else {
            animateDealSequence(data, isMyTurn, preDealTrumpCount);
        }

        myHandValueChanged = true;
        oppHandValueChanged = true;
        lastMyHand = data.hand;
        lastOpponentHand = data.opponentHand;
        lastMyHandLength = data.hand.length;
        lastOpponentHandLength = data.opponentHand.length;
    } else {
        const deckShrank = lastDeckSize !== null && data.deckSize < lastDeckSize;
        if (deckShrank) {
            animateNextCardDraw(() => renderNextCardSlot(data.nextCardHighlight, data.deckSize > 0));
        } else {
            renderNextCardSlot(data.nextCardHighlight, data.deckSize > 0);
        }
        lastDeckSize = data.deckSize;

        const myTrumpNewCount = Math.max(0, data.trumps.length - lastMyTrumpCount);
        if (myTrumpNewCount > 0) {
            const newTrumps = data.trumps.slice(-myTrumpNewCount);
            newTrumps.forEach(t => queueTrumpFlash(t));
        } else if (trumpFlashQueue.length === 0 && !trumpFlashActive && !pendingDealAnimation && !isDealingCards) {
            setTrumpFabCount(data.trumps.length);
        }
        updateTrumpHoardPulse(data.trumps, isMyTurn);
        renderTrumpHand('my-trumps', data.trumps, isMyTurn && !isTransitioning, myTrumpNewCount);
        lastMyTrumpCount = data.trumps.length;
        if (JSON.stringify(data.tableTrumps) !== JSON.stringify(lastMyTableTrumps)) {
            renderTableTrumpsDiff('my-table-trumps', lastMyTableTrumps, data.tableTrumps);
        }
        if (JSON.stringify(data.opponentTableTrumps) !== JSON.stringify(lastOpponentTableTrumps)) {
            renderTableTrumpsDiff('opponent-table-trumps', lastOpponentTableTrumps, data.opponentTableTrumps);
        }
        lastMyTableTrumps = data.tableTrumps;
        lastOpponentTableTrumps = data.opponentTableTrumps;
        const oppHandForRender = isRoundEnd ? data.opponentHandRevealed : data.opponentHand;

        if (isRoundEnd) {
            const revealKey = JSON.stringify(data.roundEndInfo) + '|' + JSON.stringify(data.opponentHandRevealed);
            if (revealKey !== lastRoundEndRevealKey) {
                lastRoundEndRevealKey = revealKey;
                isNewRoundEndReveal = true;
                showRoundSuspense(() => {
                    const oppUnderhandCount = (data.roundEndInfo.underhandDraws || []).filter(d => d.targetId === oppId).length;
                    renderHand('opponent-hand', oppHandForRender, oppUnderhandCount, true);
                    if (data.opponentHasLoserCard) {
                        document.getElementById('opponent-hand').appendChild(createLoserCardElement());
                    }
                    (data.roundEndInfo.underhandDraws || []).forEach(d => {
                        const who = d.targetId === myPlayerId ? 'You' : getPlayerName(d.targetId);
                        queueInfoToast(`Underhand: ${who} drew a ${d.card.value}.`);
                    });

                    const revealedTotal = data.opponentHandRevealed.reduce((sum, c) => sum + c.value, 0);
                    setHandValueHtml('opponent-hand-value',
                        `Total: <span class="hand-value-num">${revealedTotal}</span>${targetFrac}${standingTagHtml(data.opponentStanding, activePlayerId === oppId, bothStood)}`,
                        true);

                    applyRoundOutcomeGlow(data, myPlayerId, oppId);
                });
            }
        } else if (refreshResetPlayerId === oppId || misdealResetPlayerId === oppId) {
            animateHandReset('opponent-hand', oppHandForRender);
        } else if (JSON.stringify(oppHandForRender) !== JSON.stringify(lastOpponentHand)) {
            renderHandDiff('opponent-hand', lastOpponentHand, oppHandForRender, data.opponentHighlightIndex ?? null);
            oppHandValueChanged = true;
        }

        const myChanged = JSON.stringify(data.hand) !== JSON.stringify(lastMyHand);
        myHandValueChanged = myChanged;
        const myHandReset = refreshResetPlayerId === myPlayerId || misdealResetPlayerId === myPlayerId;
        if (myHandReset) {
            animateHandReset('my-hand', data.hand);
        } else if (myChanged) {
            renderHandDiff('my-hand', lastMyHand, data.hand, data.myHighlightIndex ?? null);
        }
        if (data.hasLoserCard) {
            showMyLoserCardIfMissing(myChanged);
        }
        if (data.isTutorial && data.opponentHasLoserCard) {
            showOpponentLoserCardIfMissing();
        }

        lastMyHand = data.hand;
        lastOpponentHand = oppHandForRender;
        lastMyHandLength = data.hand.length;
        lastOpponentHandLength = data.opponentHand.length;
    }

    const bothStood = data.consecutiveStands >= 2;

    const targetFrac = `<span class="target-frac"> / <span class="target-num${targetChanged ? ' target-flash' : ''}">${data.targetNumber}</span></span>`;

    const alreadyRevealedThisRoundEnd = isRoundEnd && !isNewRoundEndReveal;

    if (!alreadyRevealedThisRoundEnd) {
        setHandValueHtml('my-hand-value',
            `Total: <span class="hand-value-num">${data.handValue}</span>${targetFrac}${standingTagHtml(data.standing, isMyTurn, bothStood)}`,
            myHandValueChanged);

        const oppValueText = isRoundEnd
            ? '?'
            : (data.opponentHiddenCount > 0 ? `${data.opponentVisibleValue} + ?` : `${data.opponentVisibleValue}`);
        setHandValueHtml('opponent-hand-value',
            `Total: <span class="hand-value-num">${oppValueText}</span>${targetFrac}${standingTagHtml(data.opponentStanding, activePlayerId === oppId, bothStood)}`,
            oppHandValueChanged);
    }
    const finishRound = () => {
        if (data.roundEndInfo) {
            pendingRoundReset = true;
            if (roundEndBannerTimer) { clearTimeout(roundEndBannerTimer); roundEndBannerTimer = null; }
            if (gameOverScreenTimer) { clearTimeout(gameOverScreenTimer); gameOverScreenTimer = null; }
            if (data.roundEndInfo.killerResult && data.roundEndInfo.killerResult.blessSaved) {
                const who = data.roundEndInfo.loserId === myPlayerId ? 'you' : getPlayerName(data.roundEndInfo.loserId);
                queueInfoToast(`Bless saved ${who} from the killing blow!`);
            }
            showRoundBanner(data.roundEndInfo);
            renderKillerBar(data, myPlayerId, oppId, false);
            killerBarBusyUntil = Date.now() + TIMING.killerBarOpenMs + TIMING.killerBarHold;
            matchRoundsPlayed = Math.max(0, data.roundEndInfo.roundNumber - 1);

            const killerContent = document.getElementById('killer-bar-content');
            const killerIcon = document.getElementById('killer-bar-icon');
            killerContent.classList.remove('collapsed');
            killerIcon.classList.remove('collapsed');

            setTimeout(() => {
                renderKillerBar(data, myPlayerId, oppId, true);
                const killerType = data.matchConfig.killerType;
                if (killerType === 'saw') triggerSawSpin();
                else if (killerType === 'chair') triggerChairJolt();
                else if (killerType === 'bomb') triggerBombWobble();
            }, TIMING.killerBarOpenMs);

            if (killerBarAutoCollapseTimer) clearTimeout(killerBarAutoCollapseTimer);
            killerBarAutoCollapseTimer = setTimeout(() => {
                if (killerBarPinnedOpen) return;
                killerContent.classList.add('collapsed');
                killerIcon.classList.add('collapsed');
                killerBarAutoCollapseTimer = null;
            }, TIMING.killerBarHold);

            const holdForTutorialFinish = !!(data.isTutorial && data.tutorialStep && data.tutorialStep.holdFinalReveal);

            if (data.gameOver && !holdForTutorialFinish) {
                gameOverScreenTimer = setTimeout(() => {
                    gameOverScreenTimer = null;
                    transitionToGameOver(data);
                }, TIMING.gameOverDelay);
            }
        } else if (data.gameOver) {
            const holdForTutorialFinish = !!(data.isTutorial && data.tutorialStep && data.tutorialStep.holdFinalReveal);
            if (forfeitAnimationPending) {
                forfeitAnimationPending = false;
                const killerContent = document.getElementById('killer-bar-content');
                const killerIcon = document.getElementById('killer-bar-icon');
                killerContent.classList.remove('collapsed');
                killerIcon.classList.remove('collapsed');
                if (killerBarAutoCollapseTimer) { clearTimeout(killerBarAutoCollapseTimer); killerBarAutoCollapseTimer = null; }
                const killerBar = document.getElementById('killer-status-bar');
                killerBar.classList.remove('pulse', 'bless-pulse');
                void killerBar.offsetWidth;
                killerBar.classList.add('pulse');
                if (!holdForTutorialFinish) {
                    setTimeout(() => transitionToGameOver(data), 3200);
                }
            } else if (!holdForTutorialFinish) {
                transitionToGameOver(data);
            }
        }
    };

    if (isRoundEnd) {
        if (isNewRoundEndReveal) {
            roundEndBannerTimer = setTimeout(() => {
                roundEndBannerTimer = null;
                finishRound();
            }, TIMING.roundEndBannerDelay);
        }
    } else {
        finishRound();
    }
}

function submitGuess() {
    const input = document.getElementById('guess-input');
    const guess = parseInt(input.value, 10);
    if (!Number.isFinite(guess) || guess <= 0 || guess >= (lastGameStateData?.targetNumber ?? 21)) return;
    socket.emit('guess_total', { code: roomCode, guess });
    input.value = '';
}

document.getElementById('guess-btn').addEventListener('click', submitGuess);
document.getElementById('guess-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitGuess();
});

['my-hand', 'opponent-hand'].forEach(id => {
    document.getElementById(id).addEventListener('click', (e) => {
        const cardEl = e.target.closest('.card');
        if (cardEl) triggerBump(cardEl);
    });
});

document.getElementById('hit-btn').addEventListener('click', () => {
    startActionCooldown(TIMING.actionPause);
    socket.emit('hit', roomCode);
});

document.getElementById('stand-btn').addEventListener('click', () => {
    startActionCooldown(TIMING.actionPause);
    socket.emit('stand', roomCode);
});

document.addEventListener('click', (e) => {
    if (!e.target.closest('.trump-card')) {
        document.querySelectorAll('.trump-card.expanded').forEach(c => c.classList.remove('expanded'));
        hideTrumpDesc();
    }
});

document.getElementById('trumps-fab').addEventListener('click', () => {
    document.getElementById('trumps-drawer').classList.add('open');
    document.getElementById('trumps-drawer-backdrop').classList.add('open');
    seenTrumpCount = lastMyTrumpCount;
    document.querySelectorAll('#my-trumps .trump-card.trump-unseen').forEach(el => el.classList.remove('trump-unseen'));
});

function closeTrumpsDrawer() {
    document.getElementById('trumps-drawer').classList.remove('open');
    document.getElementById('trumps-drawer-backdrop').classList.remove('open');
}

document.getElementById('trumps-drawer-close').addEventListener('click', closeTrumpsDrawer);
document.getElementById('trumps-drawer-backdrop').addEventListener('click', closeTrumpsDrawer);

document.getElementById('killer-bar-toggle').addEventListener('click', () => {
    const contentEl = document.getElementById('killer-bar-content');
    const iconEl = document.getElementById('killer-bar-icon');
    const isNowCollapsed = contentEl.classList.toggle('collapsed');
    iconEl.classList.toggle('collapsed');
    killerBarPinnedOpen = !isNowCollapsed;
    if (killerBarAutoCollapseTimer) {
        clearTimeout(killerBarAutoCollapseTimer);
        killerBarAutoCollapseTimer = null;
    }
    if (!isNowCollapsed && lastGameStateData && lastGameStateData.isTutorial && lastGameStateData.tutorialStep
        && lastGameStateData.tutorialStep.requiresAction === 'killer_bar_opened' && !lastGameStateData.tutorialAwaitingNext) {
        socket.emit('tutorial_ui_action', { code: roomCode, action: 'killer_bar_opened' });
    }
});

document.getElementById('forfeit-btn').addEventListener('click', () => {
    if (!roomCode || !lastGameStateData || lastGameStateData.gameOver || lastGameStateData.isTutorial) return;
    document.getElementById('forfeit-confirm-backdrop').classList.add('open');
    document.getElementById('forfeit-confirm-modal').classList.add('open');
});

document.getElementById('forfeit-cancel-btn').addEventListener('click', () => {
    document.getElementById('forfeit-confirm-backdrop').classList.remove('open');
    document.getElementById('forfeit-confirm-modal').classList.remove('open');
});

document.getElementById('forfeit-confirm-backdrop').addEventListener('click', () => {
    document.getElementById('forfeit-confirm-backdrop').classList.remove('open');
    document.getElementById('forfeit-confirm-modal').classList.remove('open');
});

document.getElementById('forfeit-confirm-btn').addEventListener('click', () => {
    document.getElementById('forfeit-confirm-backdrop').classList.remove('open');
    document.getElementById('forfeit-confirm-modal').classList.remove('open');
    socket.emit('forfeit_match', { code: roomCode });
});

function openKillerPickModal(context) {
    killerPickContext = context;
    document.getElementById('killer-pick-backdrop').classList.add('open');
    document.getElementById('killer-pick-modal').classList.add('open');
}

function closeKillerPickModal() {
    document.getElementById('killer-pick-backdrop').classList.remove('open');
    document.getElementById('killer-pick-modal').classList.remove('open');
    killerPickContext = null;
}

document.querySelectorAll('.killer-pick-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const killerType = btn.dataset.killer;
        const context = killerPickContext;
        closeKillerPickModal();
        if (context === 'fresh') {
            startBotGameNow(killerType);
        } else if (context === 'rematch') {
            socket.emit('start_game', {
                code: roomCode,
                gameModes: [],
                killerType,
                initialBet: 1,
                perfectBotPlays: false,
                timerEnabled: true,
            });
        }
    });
});

document.getElementById('killer-pick-backdrop').addEventListener('click', () => closeKillerPickModal());

// --- SOCKET EVENT ---

socket.on('connect', () => {
    console.log('Connected to server!');
    if (reconnectToken) {
        socket.emit('reconnect_player', reconnectToken);
    }
});

socket.on('room_created', ({ code, player }) => {
    isRoomPublic = pendingMatchmakingCreate;
    pendingMatchmakingCreate = false;
    roomCode = code;
    myPlayerId = player.id;
    hostId = player.id;
    document.getElementById('display-room-code').textContent = code;
    renderWaitingPlayers([{ id: player.id, name: player.name }]);
    updateStartButton([{ id: player.id, name: player.name }]);
    showScreen('waiting');

    if (pendingBotAutoStart) {
        pendingBotAutoStart = false;
        socket.emit('fill_and_start', {
            code: roomCode,
            gameModes: [],
            killerType: pendingBotKillerType,
            initialBet: 1,
            perfectBotPlays: false,
            timerEnabled: true,
        });
    }
});

socket.on('join_ack', ({ code, player, isPublic }) => {
    isRoomPublic = !!isPublic;
    roomCode = code;
    myPlayerId = player.id;
    document.getElementById('display-room-code').textContent = code;
    showScreen('waiting');
});

socket.on('player_joined', ({ players, hostId: newHostId }) => {
    hostId = newHostId;
    renderWaitingPlayers(players);
    updateStartButton(players);
});

socket.on('reconnect_success', (data) => {
    roomCode = data.code;
    myPlayerId = data.playerId;
    hostId = data.hostId;
    isRoomPublic = !!data.isPublic;
    dealAnimationToken++;
    isDealingCards = false;
    pendingDealAnimation = false;
    trumpFlashQueue = [];
    trumpFlashActive = false;
    lastMyHand = [];
    lastOpponentHand = [];
    lastMyHandLength = 0;
    lastOpponentHandLength = 0;
    lastMyTableTrumps = [];
    lastOpponentTableTrumps = [];
    lastMyTrumpCount = data.trumps ? data.trumps.length : 0;
    seenTrumpCount = lastMyTrumpCount;
    trumpFabDisplayedCount = lastMyTrumpCount;
    lastOpponentTrumpCount = typeof data.opponentTrumpCount === 'number' ? data.opponentTrumpCount : null;
    lastDeckSize = null;
    lastTargetNumber = null;
    lastBet = null;
    lastForfeitedName = null;
    matchRoundsPlayed = Math.max(0, (data.roundNumber ?? 1) - 1);
    closestCallFraction = 0;
    closestCallLabel = 'N/A';
    opponentClosestCallFraction = 0;
    opponentClosestCallLabel = 'N/A';

    showScreen('game');

    renderGameState({
        ...data,
        gameOver: false,
        winner: null,
        roundEndInfo: null,
        dealSequence: null,
        lastTrumpPlays: [],
        secondChanceEvents: [],
        consecutiveStands: 0,
        standAgainNotice: null,
    });

    if (data.roundTransitioning) {
        document.getElementById('hit-btn').disabled = true;
        document.getElementById('stand-btn').disabled = true;
        document.getElementById('guess-input').disabled = true;
        document.getElementById('guess-btn').disabled = true;
        document.getElementById('turn-indicator').textContent = 'Waiting for the round results...';
    }
});

socket.on('reconnect_failed', ({ reason } = {}) => {
    reconnectToken = null;
    localStorage.removeItem('twentyone_reconnect_token');
    roomCode = null;
    myPlayerId = null;
    showScreen('lobby');
    if (reason === 'game_over') {
        showError('lobby-error', 'Your last match ended while you were disconnected.');
    }
});

socket.on('find_match_result', ({ found, code, player, hostId: serverHostId }) => {
    if (!found) {
        const username = document.getElementById('username-input').value.trim();
        reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
        localStorage.setItem('twentyone_reconnect_token', reconnectToken);
        pendingMatchmakingCreate = true;
        socket.emit('create_room', {
            playerName: username,
            token: reconnectToken,
            deviceId: deviceId,
            isPublic: true,
            perfectBotPlays: false,
            timerEnabled: true,
        });
        return;
    }
    isRoomPublic = true;
    roomCode = code;
    myPlayerId = player.id;
    hostId = serverHostId;
    document.getElementById('display-room-code').textContent = code;
    showScreen('waiting');
});

socket.on('game_started', (data) => {
    if (data.code && data.tutorialPlayerId !== undefined) {
        roomCode = data.code;
        myPlayerId = data.tutorialPlayerId;
        hostId = data.tutorialPlayerId;
    }
    const banner = document.getElementById('round-banner');
    banner.classList.remove('visible', 'win', 'lose', 'tie');
    banner.textContent = '';
    if (roundEndBannerTimer) { clearTimeout(roundEndBannerTimer); roundEndBannerTimer = null; }
    if (gameOverScreenTimer) { clearTimeout(gameOverScreenTimer); gameOverScreenTimer = null; }
    matchRoundsPlayed = 0;
    closestCallFraction = 0;
    closestCallLabel = 'N/A';
    opponentClosestCallFraction = 0;
    opponentClosestCallLabel = 'N/A';
    lastForfeitedName = null;
    lastForfeitByPlayerId = null;
    lastForfeitByName = null;
    forfeitAnimationPending = false;
    trumpToastQueue = [];
    trumpToastActive = false;
    document.getElementById('trump-toast').classList.remove('visible', 'toast-fail');
    botRematchReady = false;
    pendingKillerBarIntro = !isTutorialSession;
    isTutorialSession = false;
    pendingAutoScroll = true;
    seenTrumpCount = 0;
    lastOpponentTrumpCount = null;
    document.getElementById('opponent-trump-badge').textContent = '';
    lastMyTrumpCount = 0;
    trumpFlashQueue = [];
    trumpFlashActive = false;
    setTrumpFabCount(0);
    showScreen('game');
});

socket.on('rematch_ready', (data) => {
    if (rematchDisableTimer) { clearTimeout(rematchDisableTimer); rematchDisableTimer = null; }
    hostId = data.hostId;
    document.querySelectorAll('.killer-ban-btn').forEach(b => { b.disabled = false; b.classList.remove('banned'); });
    const voteStatus = document.getElementById('killer-vote-status');
    if (voteStatus) voteStatus.textContent = '';
    renderWaitingPlayers(data.players);
    updateStartButton(data.players);
    if (data.lastMatchConfig) {
        const killerSelect = document.getElementById('killer-select');
        if (killerSelect) killerSelect.value = data.lastMatchConfig.killerType;
        syncKillerChoiceButtons();
        document.querySelectorAll('.game-mode-checkbox').forEach(cb => {
            cb.checked = data.lastMatchConfig.gameModes.includes(cb.value);
            syncModeChipVisual(cb);
        });
    }
    document.getElementById('display-room-code').textContent = data.code;
    if (pendingBotRematch) {
        pendingBotRematch = false;
        botRematchReady = true;
        openKillerPickModal('rematch');
    } else {
        showScreen('waiting');
    }
});

socket.on('match_forfeited', ({ forfeitedByPlayerId, forfeitedByName }) => {
    lastForfeitByPlayerId = forfeitedByPlayerId;
    lastForfeitByName = forfeitedByName;
    forfeitAnimationPending = true;
    dealAnimationToken++;
    if (isDealingCards) forceFinishDeal();
    trumpFlashQueue = [];
    trumpFlashActive = false;
    document.getElementById('trump-flash-reveal').classList.remove('show');
    const iForfeited = forfeitedByPlayerId === myPlayerId;
    const el = document.getElementById('round-banner');
    el.textContent = iForfeited ? 'You Forfeited' : `${forfeitedByName} Forfeited`;
    el.className = 'round-banner';
    void el.offsetWidth;
    el.classList.add('visible', iForfeited ? 'lose' : 'win');
});

socket.on('opponent_forfeited', ({ disconnectedPlayerName }) => {
    lastForfeitedName = disconnectedPlayerName;
    forfeitAnimationPending = true;
    dealAnimationToken++;
    if (isDealingCards) forceFinishDeal();
    trumpFlashQueue = [];
    trumpFlashActive = false;
    document.getElementById('trump-flash-reveal').classList.remove('show');
    const el = document.getElementById('round-banner');
    el.textContent = 'Your opponent disconnected';
    el.className = 'round-banner';
    void el.offsetWidth;
    el.classList.add('visible', 'lose');
});

socket.on('game_update', (data) => {
    renderGameState(data);
});

function getVisibleErrorId() {
    if (document.getElementById('screen-waiting').classList.contains('active')) {
        return 'waiting-error';
    }
    return 'lobby-error';
}

function resetFindMatchButton() {
    const btn = document.getElementById('find-match-btn');
    if (btn) {
        btn.disabled = false;
        btn.textContent = 'Find match';
    }
}

socket.on('error', (message) => {
    trumpPlayLocked = false;
    resetFindMatchButton();
    if (document.getElementById('screen-game').classList.contains('active')) {
        showGameError(friendlyErrorMessage(message));
    } else {
        showError(getVisibleErrorId(), friendlyErrorMessage(message));
    }
});