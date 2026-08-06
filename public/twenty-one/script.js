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

let currentPlayers = [];
let lastBet = null;
let trumpToastQueue = [];
let trumpToastActive = false;
let lastMyHandLength = 0;
let lastOpponentHandLength = 0;

// --- SCREEN MANAGEMENT ---

function showScreen(name) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById(`screen-${name}`).classList.add('active');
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
            ${p.id === hostId ? '<span class="host-badge">Host</span>' : ''}
        `;
        list.appendChild(slot);
    });
    document.getElementById('player-count').textContent = players.length;
}

function updateStartButton(players) {
    const startBtn = document.getElementById('start-btn');
    const hostSettings = document.getElementById('host-settings');
    const isHost = myPlayerId === hostId;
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
        track.style.background = "var(--accent-blue)";
        thumb.style.transform = "translateX(16px)";
    } else {
        track.style.background = "#ccc";
        thumb.style.transform = "translateX(0)";
    }
}

function syncModeChipVisual(cb) {
    const chip = cb.closest('.mode-chip');
    if (chip) chip.classList.toggle('selected', cb.checked);
}

function updateLobbySettingsUI() {
    const publicToggle = document.getElementById('public-toggle');
    const perfectBotsToggle = document.getElementById('perfect-bots-toggle');
    const timerToggle = document.getElementById('timer-toggle');

    const botsContainer = document.getElementById('perfect-bots-container');
    const botsDesc = document.getElementById('bots-desc');
    const timerContainer = document.getElementById('timer-toggle-container');
    const timerDesc = document.getElementById('timer-desc');

    const gameModesWrapper = document.getElementById('game-mode-checkboxes');
    const gameModesLabel = document.getElementById('game-modes-label');
    const gameModeCheckboxes = document.querySelectorAll('.game-mode-checkbox');

    if (!publicToggle) return;

    const isPublic = publicToggle.checked;
    updateToggleVisual('public', isPublic);

    if (isPublic) {
        perfectBotsToggle.disabled = true;
        timerToggle.disabled = true;

        [botsContainer, botsDesc, timerContainer, timerDesc].forEach(el => { if (el) el.style.opacity = "0.5"; });

        perfectBotsToggle.checked = false;
        updateToggleVisual('bots', false);

        timerToggle.checked = true;
        updateToggleVisual('timer', true);

        gameModeCheckboxes.forEach(cb => {
            cb.checked = false;
            cb.disabled = true;
            syncModeChipVisual(cb);
        });
        [gameModesWrapper, gameModesLabel].forEach(el => { if (el) el.style.opacity = "0.5"; });
    } else {
        perfectBotsToggle.disabled = false;
        timerToggle.disabled = false;

        [botsContainer, botsDesc, timerContainer, timerDesc].forEach(el => { if (el) el.style.opacity = "1"; });

        updateToggleVisual('bots', perfectBotsToggle.checked);
        updateToggleVisual('timer', timerToggle.checked);

        gameModeCheckboxes.forEach(cb => { cb.disabled = false; });
        [gameModesWrapper, gameModesLabel].forEach(el => { if (el) el.style.opacity = "1"; });
    }
}

window.addEventListener('load', () => {
    const pub = document.getElementById('public-toggle');
    const perf = document.getElementById('perfect-bots-toggle');
    const timer = document.getElementById('timer-toggle');

    if (pub) pub.addEventListener('change', updateLobbySettingsUI);
    if (perf) perf.addEventListener('change', () => updateToggleVisual('bots', perf.checked));
    if (timer) timer.addEventListener('change', () => updateToggleVisual('timer', timer.checked));

    updateLobbySettingsUI();
});

// --- LOBBY EVENT LISTENERS ---

document.getElementById('create-btn').addEventListener('click', () => {
    const username = document.getElementById('username-input').value.trim();
    if (!username) {
        showError('lobby-error', 'Please enter a username.');
        return;
    }
    hideError('lobby-error');

    reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
    localStorage.setItem('twentyone_reconnect_token', reconnectToken);

    const isPublic = document.getElementById('public-toggle').checked;
    const perfectBotPlays = document.getElementById('perfect-bots-toggle').checked;
    const timerEnabled = document.getElementById('timer-toggle').checked;

    socket.emit('create_room', {
        playerName: username,
        token: reconnectToken,
        deviceId: deviceId,
        isPublic,
        perfectBotPlays,
        timerEnabled,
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

    if (startBtn.dataset.mode === 'fill') {
        socket.emit('fill_and_start', {
            code: roomCode,
            gameModes,
            killerType,
            initialBet,
        });
    } else {
        socket.emit('start_game', {
            code: roomCode,
            gameModes,
            killerType,
            initialBet,
        });
    };
});

document.getElementById('leave-lobby-btn').addEventListener('click', () => {
    socket.emit('leave_lobby', roomCode);
    roomCode = null;
    myPlayerId = null;
    showScreen('lobby');
});

// --- GAME SCREEN RENDERING ---

function createCardElement(card) {
    const div = document.createElement('div');
    if (card.value === undefined) {
        div.className = 'card hidden-card';
    } else if (card.hidden) {
        div.className = 'card own-hidden';
        div.textContent = card.value;
    } else {
        div.className = 'card';
        div.textContent = card.value;
    }
    return div;
}

function renderHand(containerId, hand, newCount = 0) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    hand.forEach((card, index) => {
        const el = createCardElement(card);
        if (index >= hand.length - newCount) {
            el.classList.add('new-card');
        }
        container.appendChild(el);
    });
}

function trumpCardInnerHtml(trump) {
    const name = trump.symbol ? trump.symbol : trump.name;
    const desc = trump.symbol ? "Hidden (Cipher mode) — revealed once someone plays it." : trump.description;
    return `<span class="trump-name">${escapeHtml(name)}</span><span class="trump-desc">${escapeHtml(desc)}</span>`;
}

function attachExpandToggle(div) {
    div.addEventListener('click', () => {
        const wasExpanded = div.classList.contains('expanded');
        document.querySelectorAll('.trump-card.expanded').forEach(c => c.classList.remove('expanded'));
        if (!wasExpanded) div.classList.add('expanded');
    });
}

function renderTrumpHand(containerId, trumps, canPlay) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    trumps.forEach((trump, index) => {
        const div = document.createElement('div');
        div.className = 'trump-card' + (canPlay ? '' : ' disabled');
        div.innerHTML = trumpCardInnerHtml(trump);
        attachExpandToggle(div);
        div.addEventListener('dblclick', () => {
            if (!canPlay) return;
            socket.emit('play_trump', { code: roomCode, trumpIndex: index });
        });
        container.appendChild(div);
    });
}

function renderTableTrumps(containerId, trumps) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    trumps.forEach(trump => {
        const div = document.createElement('div');
        div.className = 'trump-card table-trump';
        div.innerHTML = trumpCardInnerHtml(trump);
        attachExpandToggle(div);
        container.appendChild(div);
    });
}

function standingTagHtml(isStanding, isAtRisk, bothStood) {
    if (!isStanding) return '';
    if (bothStood) return '<span class="standing-tag both-stood">Round Over</span>';
    return isAtRisk
        ? '<span class="standing-tag at-risk">Standing (stand again!)</span>'
        : '<span class="standing-tag">Standing</span>';
}

function showTrumpToast(playerId, trump) {
    const el = document.getElementById('trump-toast');
    const name = trump.symbol ? trump.symbol : trump.name;
    el.textContent = `${getPlayerName(playerId)} played ${name}`;
    el.classList.remove('visible');
    void el.offsetWidth;
    el.classList.add('visible');
}

function showRoundBanner(roundEndInfo) {
    const el = document.getElementById('round-banner');
    let text, cls;
    if (roundEndInfo.tie) {
        text = `Round ${roundEndInfo.roundNumber} — Tied!`;
        cls = 'tie';
    } else if (roundEndInfo.loserId === myPlayerId) {
        text = `Round ${roundEndInfo.roundNumber} — You Lost`;
        cls = 'lose';
    } else {
        text = `Round ${roundEndInfo.roundNumber} — You Won`;
        cls = 'win';
    }
    el.textContent = text;
    el.className = 'round-banner';
    void el.offsetWidth;
    el.classList.add('visible', cls);

    const killerBar = document.getElementById('killer-status-bar');
    killerBar.classList.remove('pulse');
    void killerBar.offsetWidth;
    killerBar.classList.add('pulse');
}

function queueTrumpToasts(plays) {
    trumpToastQueue.push(...plays);
    processTrumpToastQueue();
}

function processTrumpToastQueue() {
    if (trumpToastActive || trumpToastQueue.length === 0) return;
    trumpToastActive = true;
    const { playerId, trump } = trumpToastQueue.shift();
    showTrumpToast(playerId, trump);
    setTimeout(() => {
        trumpToastActive = false;
        processTrumpToastQueue();
    }, 2500);
}

function renderVoltagePanel(containerId, charges) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    const highThreshold = CHAIR_MAX_CHARGES * 0.7;
    for (let i = 0; i < CHAIR_MAX_CHARGES; i++) {
        const segment = document.createElement('div');
        segment.className = i < charges
            ? 'voltage-segment ' + (i < highThreshold ? 'charged-low' : 'charged-high')
            : 'voltage-segment';
        container.appendChild(segment);
    }
}

function renderWirePanel(containerId, wiresRemaining) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    for (let i = 0; i < BOMB_TOTAL_WIRES; i++) {
        const strand = document.createElement('div');
        strand.className = 'wire-strand' + (i < wiresRemaining ? '' : ' cut');
        container.appendChild(strand);
    }
}

function renderStrikeTrack(containerId, strikes) {
    const container = document.getElementById(containerId);
    container.innerHTML = '';
    for (let i = 0; i < BOMB_STRIKES_TO_LOSE; i++) {
        const slot = document.createElement('div');
        slot.className = 'strike-slot' + (i < strikes ? ' triggered' : '');
        container.appendChild(slot);
    }
}

function renderKillerBar(data, myId, oppId) {
    document.getElementById('killer-saw').style.display = 'none';
    document.getElementById('killer-chair').style.display = 'none';
    document.getElementById('killer-bomb').style.display = 'none';

    const killerType = data.matchConfig.killerType;
    const [p0, p1] = data.turnOrder;

    if (killerType === 'saw') {
        document.getElementById('killer-saw').style.display = 'block';
        const position = data.killerState.position;
        const percent = ((position + SAW_DISTANCE_TO_DEATH) / (SAW_DISTANCE_TO_DEATH * 2)) * 100;
        document.getElementById('saw-marker').style.left = `${percent}%`;

        const distLeft = position + SAW_DISTANCE_TO_DEATH;
        const distRight = SAW_DISTANCE_TO_DEATH - position;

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

        renderVoltagePanel('chair-voltage-panel-me', myCharges);
        renderVoltagePanel('chair-voltage-panel-opp', oppCharges);
    } else if (killerType === 'bomb') {
        document.getElementById('killer-bomb').style.display = 'block';
        document.getElementById('bomb-name-me').textContent = 'You';
        document.getElementById('bomb-name-opp').textContent = getPlayerName(oppId);
        document.getElementById('bomb-name-opp').title = getPlayerName(oppId);

        const wiresMe = data.killerState.wiresRemaining[myId];
        const wiresOpp = data.killerState.wiresRemaining[oppId];

        const wireLabelMe = document.getElementById('bomb-wires-me');
        wireLabelMe.textContent = wiresMe > 0 ? `${wiresMe} wires left` : 'No wires left!';
        wireLabelMe.classList.toggle('danger', wiresMe === 0);

        const wireLabelOpp = document.getElementById('bomb-wires-opp');
        wireLabelOpp.textContent = wiresOpp > 0 ? `${wiresOpp} wires left` : 'No wires left!';
        wireLabelOpp.classList.toggle('danger', wiresOpp === 0);

        renderWirePanel('bomb-wire-panel-me', wiresMe);
        renderWirePanel('bomb-wire-panel-opp', wiresOpp);
        renderStrikeTrack('bomb-strike-track-me', data.killerState.strikes[myId]);
        renderStrikeTrack('bomb-strike-track-opp', data.killerState.strikes[oppId]);
    }
}

function renderGameState(data) {
    currentPlayers = data.players;

    if (data.lastTrumpPlays && data.lastTrumpPlays.length > 0) {
        const opponentPlays = data.lastTrumpPlays.filter(p => p.playerId !== myPlayerId);
        if (opponentPlays.length > 0) queueTrumpToasts(opponentPlays);
    }

    if (data.roundEndInfo) {
        showRoundBanner(data.roundEndInfo);
    }

    const oppId = data.turnOrder.find(id => id !== myPlayerId);

    document.getElementById('target-number').textContent = data.targetNumber;

    const betEl = document.getElementById('current-bet');
    if (lastBet !== null && data.bet !== lastBet) {
        betEl.classList.remove('flash');
        void betEl.offsetWidth;
        betEl.classList.add('flash');
    }
    betEl.textContent = data.bet;
    lastBet = data.bet;

    const activePlayerId = data.turnOrder[data.currentPlayerIndex];
    const isMyTurn = activePlayerId === myPlayerId && !data.gameOver;
    document.getElementById('turn-indicator').textContent =
        activePlayerId === myPlayerId ? "Your turn" : `${getPlayerName(activePlayerId)}'s turn`;

    document.getElementById('hit-btn').disabled = !isMyTurn;
    document.getElementById('stand-btn').disabled = !isMyTurn;

    renderKillerBar(data, myPlayerId, oppId);
    renderTrumpHand('my-trumps', data.trumps, isMyTurn);
    renderTableTrumps('my-table-trumps', data.tableTrumps);
    renderTableTrumps('opponent-table-trumps', data.opponentTableTrumps);

    document.getElementById('opponent-hand-label').textContent = getPlayerName(oppId);
    const myNewCount = Math.max(0, data.hand.length - lastMyHandLength);
    const oppNewCount = Math.max(0, data.opponentHand.length - lastOpponentHandLength);
    renderHand('my-hand', data.hand, myNewCount);
    renderHand('opponent-hand', data.opponentHand, oppNewCount);
    lastMyHandLength = data.hand.length;
    lastOpponentHandLength = data.opponentHand.length;

    const bothStood = data.standing && data.opponentStanding;

    document.getElementById('my-hand-value').innerHTML =
        `Total: ${data.handValue}${standingTagHtml(data.standing, data.standing && isMyTurn, bothStood)}`;
    
    const oppValueText = data.opponentHiddenCount > 0
        ? `${data.opponentVisibleValue} + ?`
        : `${data.opponentVisibleValue}`;
    document.getElementById('opponent-hand-value').innerHTML =
        `Total: ${oppValueText}${standingTagHtml(data.opponentStanding, data.opponentStanding && !isMyTurn, bothStood)}`;
}

document.getElementById('hit-btn').addEventListener('click', () => {
    socket.emit('hit', roomCode);
});

document.getElementById('stand-btn').addEventListener('click', () => {
    socket.emit('stand', roomCode);
});

document.addEventListener('click', (e) => {
    if (!e.target.closest('.trump-card')) {
        document.querySelectorAll('.trump-card.expanded').forEach(c => c.classList.remove('expanded'));
    }
});

document.getElementById('my-trumps-toggle').addEventListener('click', () => {
    document.getElementById('my-trumps').classList.toggle('collapsed');
    document.getElementById('my-trumps-icon').classList.toggle('collapsed');
});

// --- SOCKET EVENT ---

socket.on('connect', () => {
    console.log('Connected to server!');
    if (reconnectToken && roomCode) {
        socket.emit('reconnect_player', reconnectToken);
    }
});

socket.on('room_created', ({ code, player }) => {
    roomCode = code;
    myPlayerId = player.id;
    hostId = player.id;
    document.getElementById('display-room-code').textContent = code;
    renderWaitingPlayers([{ id: player.id, name: player.name }]);
    updateStartButton([{ id: player.id, name: player.name }]);
    showScreen('waiting');
});

socket.on('join_ack', ({ code, player }) => {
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

socket.on('find_match_result', ({ found, code, player, hostId: serverHostId }) => {
    if (!found) {
        const username = document.getElementById('username-input').value.trim();
        reconnectToken = Math.random().toString(36).substring(2) + Date.now().toString(36);
        localStorage.setItem('twentyone_reconnect_token', reconnectToken);
        socket.emit('create_room', {
            playerName: username,
            token: reconnectToken,
            deviceId: deviceId,
            isPublic: true,
            timerEnabled: true,
        });
        return;
    }
    roomCode = code;
    myPlayerId = player.id;
    hostId = serverHostId;
    document.getElementById('display-room-code').textContent = code;
    showScreen('waiting');
});

socket.on('game_started', (data) => {
    showScreen('game');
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

socket.on('error', (message) => {
    showError(getVisibleErrorId(), message);
});