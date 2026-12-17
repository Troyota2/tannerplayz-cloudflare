// ui.js — everything on screen for Unfair Chess: lobby, board, bot panel, move log.
// The rules live in src/match.js; this file only draws and reacts to clicks.
import { Chess } from 'chess.js';
import { createMatch, playerMove, botMove, movesFrom, movablePieces, isPlayerTurn, LEVELS } from './src/match.js';
import { LINES, pickLine } from './src/lines.js';

const $ = (id) => document.getElementById(id);
const FILES = 'abcdefgh';
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const BOT_DELAY = 550;   // ms from your move to the bot's move (its search time counts toward this)
const VETO_PAUSE = 1300; // ms the VETOED stamp stays up before the real move lands

const VETO_REASON = {
  kingCapture: "You can't capture a king.",
  ignoredCheck: 'Its king was left in check.',
  illegalMate: 'No winning with an illegal move.',
  tooEarly: 'Too much cheating this early.',
};
const CHAOS_NAME = { jump: 'JUMP', selfCapture: 'OWN PIECE', ghost: 'GHOST', summon: 'SUMMON', ignoreCheck: 'NO CHECK', kingCapture: 'KING GRAB' };

let state = null;        // the current match (from createMatch)
let settings = { level: 'confused', color: 'w' };
let selected = null;     // square of the piece you picked up
let targets = [];        // legal moves for the selected piece
let busy = false;        // true while the bot is thinking/animating, so clicks are ignored
let squares = {};        // square name -> its <button>
let timers = [];         // pending setTimeouts, cleared when leaving a game

const pieceSrc = (color, type) => `./pieces/${color}${type.toUpperCase()}.svg`;
const later = (fn, ms) => timers.push(setTimeout(fn, ms));

// ---------- Lobby ----------

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('ucSettings') || '{}');
    if (LEVELS[saved.level]) settings.level = saved.level;
    if (['w', 'b', 'random'].includes(saved.color)) settings.color = saved.color;
  } catch (e) { /* private mode etc. */ }
  showColorChoice();
}

function saveSettings() {
  try { localStorage.setItem('ucSettings', JSON.stringify(settings)); } catch (e) {}
}

function showColorChoice() {
  document.querySelectorAll('[data-color]').forEach((b) => {
    const on = b.dataset.color === settings.color;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

function showScreen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  window.scrollTo(0, 0);
}

// ---------- Starting / leaving a game ----------

function startGame() {
  clearTimers();
  const playerColor = settings.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : settings.color;
  state = createMatch({ level: settings.level, playerColor });
  selected = null;
  targets = [];
  busy = false;
  $('end-overlay').classList.remove('show');
  $('promo-overlay').classList.remove('show');
  $('bot-level').textContent = `${LEVELS[settings.level].name.toUpperCase()} · ${Math.round(LEVELS[settings.level].chaos * 100)}% CHAOS`;
  armExit(false);
  buildBoard();
  showScreen('screen-game');
  say(pickLine(LINES.start));
  render();
  if (!isPlayerTurn(state)) scheduleBot(); // bot is White: it goes first
}

function goToLobby() {
  clearTimers();
  state = null;
  showScreen('screen-lobby');
}

function clearTimers() {
  timers.forEach(clearTimeout);
  timers = [];
}

// EXIT needs two taps so you don't lose a game by accident.
let exitArmed = false;
function armExit(on) {
  exitArmed = on;
  $('exit-btn').textContent = on ? 'LEAVE?' : 'EXIT';
  $('exit-btn').classList.toggle('is-armed', on);
}

// ---------- Board ----------

/** Build the 64 squares once per game, flipped if you're Black. */
function buildBoard() {
  const board = $('board');
  board.innerHTML = '';
  squares = {};
  const flip = state.playerColor === 'b';
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const file = flip ? 7 - col : col;
      const rank = flip ? row + 1 : 8 - row;
      const sq = FILES[file] + rank;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `uc-sq ${(file + rank) % 2 === 1 ? 'dark' : 'light'}`;
      btn.dataset.sq = sq;
      // Coordinates along the left edge and bottom edge, like a real board.
      if (col === 0) btn.insertAdjacentHTML('beforeend', `<span class="coord rank">${rank}</span>`);
      if (row === 7) btn.insertAdjacentHTML('beforeend', `<span class="coord file">${FILES[file]}</span>`);
      btn.addEventListener('click', () => onSquareClick(sq));
      board.appendChild(btn);
      squares[sq] = btn;
    }
  }
}

/** Redraw pieces + highlights. `anim` = { square, type: 'pop' | 'appear' } for the piece that just landed. */
function render(anim = null) {
  const chess = new Chess(state.fen, { skipValidation: true });
  const movable = movablePieces(state);
  const targetSet = new Map(targets.map((m) => [m.to, m]));
  const last = state.lastMove;
  const checkSq = chess.isCheck() ? findKing(chess, chess.turn()) : null;

  for (const [sq, btn] of Object.entries(squares)) {
    const piece = chess.get(sq);
    // Swap the piece image only when it changed, so images don't flicker.
    const want = piece ? pieceSrc(piece.color, piece.type) : null;
    let img = btn.querySelector('img');
    if (want && (!img || img.dataset.src !== want)) {
      if (!img) { img = document.createElement('img'); img.alt = ''; btn.prepend(img); }
      img.src = want;
      img.dataset.src = want;
    } else if (!want && img) {
      img.remove();
    }

    btn.classList.toggle('movable', !busy && movable.has(sq));
    btn.classList.toggle('selected', sq === selected);
    btn.classList.toggle('target', targetSet.has(sq));
    btn.classList.toggle('capture', targetSet.has(sq) && !!piece);
    btn.classList.toggle('last', !!last && !last.chaos && (sq === last.from || sq === last.to));
    btn.classList.toggle('chaos', !!last && last.chaos && (sq === last.from || sq === last.to));
    btn.classList.toggle('check', sq === checkSq);
    btn.classList.remove('pop', 'appear', 'vetoed');
    btn.setAttribute('aria-label', piece ? `${sq} ${piece.color === 'w' ? 'white' : 'black'} ${pieceName(piece.type)}` : sq);
  }
  if (anim && squares[anim.square]) {
    void squares[anim.square].offsetWidth; // restart the CSS animation
    squares[anim.square].classList.add(anim.type);
  }
  renderStatus(chess);
  renderTook();
  renderLog();
}

function findKing(chess, color) {
  for (const row of chess.board()) for (const p of row) if (p && p.type === 'k' && p.color === color) return p.square;
  return null;
}

const pieceName = (t) => ({ p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }[t]);

function renderStatus(chess) {
  const el = $('status');
  let text = '';
  if (state.status !== 'playing') text = 'GAME OVER';
  else if (busy || !isPlayerTurn(state)) text = 'THINKING…';
  else text = chess.isCheck() ? 'YOUR MOVE · CHECK!' : 'YOUR MOVE';
  el.textContent = text;
  el.classList.toggle('your-turn', text.startsWith('YOUR'));
  $('bot-face').classList.toggle('thinking', text === 'THINKING…');
}

function renderTook() {
  const draw = (el, list, color) => {
    const sorted = [...list].sort((a, b) => VALUE[b] - VALUE[a]);
    el.innerHTML = sorted.map((t) => `<img src="${pieceSrc(color, t)}" alt="${pieceName(t)}">`).join('');
  };
  draw($('you-took'), state.playerTook, state.botColor);
  draw($('bot-took'), state.botTook, state.playerColor);
  // Material lead from the actual board (summons and ghosts make "captured" lists lie).
  const diff = materialOnBoard(state.playerColor) - materialOnBoard(state.botColor);
  $('you-adv').textContent = diff > 0 ? `+${diff}` : '';
  $('bot-adv').textContent = diff < 0 ? `+${-diff}` : '';
}

function materialOnBoard(color) {
  let total = 0;
  for (const ch of state.fen.split(' ')[0]) {
    const t = ch.toLowerCase();
    if (!VALUE[t]) continue;
    const c = ch === t ? 'b' : 'w';
    if (c === color) total += VALUE[t];
  }
  return total;
}

/** Move list. Vetoed tries are shown struck out, right before the move the bot actually played. */
function renderLog() {
  // Group log entries into plies (one per side per turn).
  const plies = [];
  let pendingVetoes = [];
  for (const e of state.log) {
    if (e.vetoed) { pendingVetoes.push(e); continue; }
    plies.push({ color: e.by === 'player' ? state.playerColor : state.botColor, vetoes: pendingVetoes, entry: e });
    pendingVetoes = [];
  }
  const cell = (p) => {
    if (!p) return '<span class="mv"></span>';
    const vetoes = p.vetoes.map((v) => `<span class="veto">${v.text}<span class="tag">VETO</span></span> `).join('');
    const e = p.entry;
    const chaos = e.kind !== 'real';
    return `<span class="mv${chaos ? ' chaos' : ''}" title="${chaos ? CHAOS_NAME[e.kind] : ''}">${vetoes}${e.text}${chaos ? `<span class="tag">${CHAOS_NAME[e.kind]}</span>` : ''}</span>`;
  };
  let html = '';
  let i = 0;
  let n = 1;
  if (plies[0] && plies[0].color === 'b') { // game started with Black to move
    html += `<li class="n">1.</li>${cell(null)}${cell(plies[0])}`;
    i = 1; n = 2;
  }
  for (; i < plies.length; i += 2, n++) {
    html += `<li class="n">${n}.</li>${cell(plies[i])}${cell(plies[i + 1])}`;
  }
  const log = $('move-log');
  log.innerHTML = html;
  log.scrollTop = log.scrollHeight;
}

// ---------- Your moves ----------

function onSquareClick(sq) {
  if (!state || busy || !isPlayerTurn(state)) return;
  armExit(false);
  const move = targets.find((m) => m.to === sq);
  if (move) {
    if (move.promotion) return askPromotion(move);
    return makePlayerMove({ from: move.from, to: move.to });
  }
  // Pick up a piece (or switch to another one / put it down).
  if (sq !== selected && movablePieces(state).has(sq)) {
    selected = sq;
    targets = movesFrom(state, sq);
  } else {
    selected = null;
    targets = [];
  }
  render();
}

function askPromotion(move) {
  const box = $('promo-choices');
  box.innerHTML = '';
  for (const t of ['q', 'r', 'b', 'n']) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', `Promote to ${pieceName(t)}`);
    b.innerHTML = `<img src="${pieceSrc(state.playerColor, t)}" alt="">`;
    b.addEventListener('click', () => {
      $('promo-overlay').classList.remove('show');
      makePlayerMove({ from: move.from, to: move.to, promotion: t });
    });
    box.appendChild(b);
  }
  $('promo-overlay').classList.add('show');
}

function makePlayerMove(move) {
  const played = playerMove(state, move);
  selected = null;
  targets = [];
  if (!played) return render();
  render({ square: played.to, type: 'pop' });
  if (played.captured && Math.random() < 0.6) say(pickLine(LINES.playerCaptures));
  else if (played.san.includes('+')) say(pickLine(LINES.inCheck));
  if (state.status !== 'playing') return later(showEnd, 500);
  scheduleBot();
}

// ---------- The bot's turn ----------

function scheduleBot() {
  busy = true;
  render();
  // Give the browser a moment to paint "THINKING…", then search. The search time
  // counts toward BOT_DELAY, so harder (slower) levels don't feel any slower.
  later(() => {
    if (!state) return;
    const started = performance.now();
    const result = botMove(state);
    const waitLeft = Math.max(0, BOT_DELAY - (performance.now() - started));
    later(() => showBotTurn(result), waitLeft);
  }, 60);
}

function showBotTurn(result) {
  if (!state) return;
  if (!result) { busy = false; return render(); }

  if (result.vetoes.length) {
    // Show the blocked try first: red X on its squares, VETOED stamp, salty line.
    const v = result.vetoes[result.vetoes.length - 1];
    [v.move.from, v.move.to].forEach((sq) => sq && squares[sq] && squares[sq].classList.add('vetoed'));
    stamp(VETO_REASON[v.reason] || 'Illegal move.');
    say(pickLine(LINES.veto[v.reason]));
    angry(true);
    later(() => landBotMove(result, true), VETO_PAUSE);
  } else {
    landBotMove(result, false);
  }
}

function landBotMove(result, afterVeto) {
  busy = false;
  angry(false);
  const m = result.move;
  const fromNowhere = result.chaos && !m.from; // summon or ghost
  render({ square: m.to, type: fromNowhere ? 'appear' : 'pop' });

  if (result.chaos) {
    shake();
    say(pickLine(LINES.chaos[m.kind], { move: state.log.at(-1).text }));
  } else if (state.status === 'playing') {
    // Real move: don't talk every single turn, or it gets old fast.
    const chess = new Chess(state.fen, { skipValidation: true });
    if (chess.isCheck()) say(pickLine(LINES.check));
    else if (m.captured) say(pickLine(LINES.botCaptures));
    else if (!afterVeto && Math.random() < 0.35) say(pickLine(LINES.real, { move: m.san }));
  }
  if (state.status !== 'playing') later(showEnd, 700);
}

// ---------- Effects ----------

function say(text) {
  if (!text) return;
  const el = $('bot-speech');
  el.textContent = text;
  el.classList.remove('new');
  void el.offsetWidth;
  el.classList.add('new');
}

function stamp(reason) {
  const el = $('stamp');
  $('stamp-reason').textContent = 'REFEREE: ' + reason;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}

function shake() {
  const el = $('board-wrap');
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
}

const angry = (on) => $('bot-face').classList.toggle('angry', on);

// ---------- Game over ----------

const END_TEXT = {
  won: ['YOU WIN', 'Checkmate. The bot is already blaming the referee.'],
  lost: ['CHECKMATE', 'The bot got you. Legally, somehow.'],
  resigned: ['RESIGNED', 'The bot will be talking about this for weeks.'],
  draw: {
    stalemate: ['DRAW', 'The bot boxed your king in so well that you have no moves. That is a stalemate, so nobody wins.'],
    repetition: ['DRAW', 'Same position three times. Draw by repetition.'],
    fiftyMove: ['DRAW', '50 moves with no captures or pawn moves. Draw.'],
    material: ['DRAW', 'Not enough pieces left for anyone to checkmate. Draw.'],
  },
  boss: ['TANNER AWAKENS', "You stalemated the bot. Its king is turning into something else… The boss fight arrives in the next update."],
};

function showEnd() {
  let entry;
  if (state.status === 'draw') entry = END_TEXT.draw[state.reason];
  else entry = END_TEXT[state.status];
  $('end-title').textContent = entry[0];
  $('end-text').textContent = entry[1];
  $('end-card').classList.toggle('boss', state.status === 'boss');
  $('end-overlay').classList.add('show');

  const line = { won: LINES.playerWins, lost: LINES.botWins, boss: LINES.boss, resigned: LINES.botWins }[state.status]
    || (state.reason === 'stalemate' ? LINES.stalemateYou : LINES.draw);
  say(pickLine(line));
  angry(state.status === 'won' || state.status === 'boss');
  render();
}

// ---------- Wire up buttons ----------

document.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', () => {
  settings.color = b.dataset.color;
  saveSettings();
  showColorChoice();
}));

document.querySelectorAll('[data-level]').forEach((b) => b.addEventListener('click', () => {
  settings.level = b.dataset.level;
  saveSettings();
  startGame();
}));

$('exit-btn').addEventListener('click', () => {
  if (state && state.status === 'playing' && !exitArmed) return armExit(true);
  goToLobby();
});

$('resign-btn').addEventListener('click', () => {
  if (!state || state.status !== 'playing') return;
  clearTimers();
  busy = false;
  state.status = 'resigned';
  showEnd();
});

$('rematch-btn').addEventListener('click', startGame);
$('lobby-btn').addEventListener('click', goToLobby);

// Escape closes the promotion picker / drops a selected piece.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !state) return;
  $('promo-overlay').classList.remove('show');
  selected = null;
  targets = [];
  render();
});

loadSettings();
