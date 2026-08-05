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
    const isHost = myPlayerId === hostId;
    if (!isHost) {
        startBtn.style.display = 'none';
        return;
    }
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
        deviceId: deviceId
    });
});

document.getElementById('start-btn').addEventListener('click', () => {
    const startBtn = document.getElementById('start-btn');
    const gameModes = [];
    const killerType = 'saw';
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
    console.log('Game start:', data);
    // (placeholder)
});

socket.on('error', (message) => {
    showError('lobby-error', message);
});