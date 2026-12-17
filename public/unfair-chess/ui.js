// ui.js — everything on screen for Unfair Chess: lobby, board, animations,
// bot + referee panel, move log, veto card, game over.
// The rules (and what everyone says) live in src/match.js; this file only draws.
import { Chess } from 'chess.js';
import { createMatch, playerMove, botMove, movesFrom, movablePieces, isPlayerTurn, resign, LEVELS } from './src/match.js';
import { applyPlan } from './src/hallucinate.js';
import { fenToBoard } from './src/board.js';

const $ = (id) => document.getElementById(id);
const FILES = 'abcdefgh';
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const BOT_DELAY = 550;  // ms from your move to the bot's move (its search time counts toward this)
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const REF_DELAY = 1000; // ms after the bot speaks before the referee's note fades in

// Short tags for the move log.
const KIND_TAG = {
  stillAlive: 'STILL ALIVE?', phantomCapture: 'PHANTOM', forgotMoved: 'TELEPORT', wrongType: 'WRONG PIECE',
  colorMixup: 'OWN PIECE', blindSpot: 'BLIND SPOT', castlesAgain: 'CASTLED AGAIN', kingCapture: 'KING GRAB',
};
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

let state = null;        // the current match (from createMatch)
let settings = { level: 'confused', color: 'w' };
let selected = null;     // square of the piece you picked up
let targets = [];        // legal moves for the selected piece
let busy = false;        // true while animating / the bot is thinking: clicks are ignored
let squares = {};        // square name -> its <button>
let timers = [];         // pending setTimeouts, cleared when leaving a game
let gameId = 0;          // bumps every new game so old animations/timers know to stop
let waitingForTap = null; // resolve() of the VETOED card, while it's up
let refTimer = null;     // pending referee note (shown a beat after the bot's line)
let voiceOn = true;      // bot text-to-speech (remembered in localStorage 'ucVoice')

const pieceSrc = (color, type) => `./pieces/${color}${type.toUpperCase()}.svg`;
const later = (fn, ms) => timers.push(setTimeout(fn, ms));
const wait = (ms) => new Promise((r) => later(r, ms));

// ---------- Lobby ----------

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('ucSettings') || '{}');
    if (LEVELS[saved.level]) settings.level = saved.level;
    if (['w', 'b', 'random'].includes(saved.color)) settings.color = saved.color;
    voiceOn = localStorage.getItem('ucVoice') !== '0';
  } catch (e) { /* private mode etc. */ }
  showColorChoice();
  $('voice-btn').setAttribute('aria-pressed', String(voiceOn));
  if (!('speechSynthesis' in window)) $('voice-btn').hidden = true;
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
  stopEverything();
  const playerColor = settings.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : settings.color;
  state = createMatch({ level: settings.level, playerColor });
  $('end-overlay').classList.remove('show');
  $('promo-overlay').classList.remove('show');
  const lvl = LEVELS[settings.level];
  $('bot-level').textContent = `${lvl.name.toUpperCase()} · ${Math.round(lvl.chaos * 100)}% CHAOS`;
  armExit(false);
  buildBoard();
  showScreen('screen-game');
  say(state.speech, null);
  render();
  if (!isPlayerTurn(state)) scheduleBot(); // bot is White: it goes first
}

function goToLobby() {
  stopEverything();
  state = null;
  showScreen('screen-lobby');
}

/** Cancel timers, animations and the veto card from the previous game. */
function stopEverything() {
  gameId++;
  timers.forEach(clearTimeout);
  timers = [];
  selected = null;
  targets = [];
  busy = false;
  hideStamp();
  if (waitingForTap) { waitingForTap(); waitingForTap = null; }
  document.querySelectorAll('.uc-float').forEach((f) => f.remove());
  clearTimeout(refTimer);
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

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
  board.querySelectorAll('.uc-sq').forEach((el) => el.remove());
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
      if (col === 0) btn.insertAdjacentHTML('beforeend', `<span class="coord rank">${rank}</span>`);
      if (row === 7) btn.insertAdjacentHTML('beforeend', `<span class="coord file">${FILES[file]}</span>`);
      btn.addEventListener('click', () => onSquareClick(sq));
      board.appendChild(btn);
      squares[sq] = btn;
    }
  }
}

/** Put pieces on the squares from a board object ({ e4: {type, color} }). */
function drawPieces(boardObj) {
  for (const [sq, btn] of Object.entries(squares)) {
    const piece = boardObj[sq];
    const want = piece ? pieceSrc(piece.color, piece.type) : null;
    let img = btn.querySelector('img');
    if (want && (!img || img.dataset.src !== want)) {
      if (!img) { img = document.createElement('img'); img.alt = ''; btn.prepend(img); }
      img.src = want;
      img.dataset.src = want;
    } else if (!want && img) {
      img.remove();
      img = null;
    }
    if (img) img.style.visibility = '';
    btn.setAttribute('aria-label', piece ? `${sq} ${piece.color === 'w' ? 'white' : 'black'} ${NAMES[piece.type]}` : sq);
  }
}

/** Full redraw: pieces + highlights + side panel. */
function render() {
  const chess = new Chess(state.fen, { skipValidation: true });
  drawPieces(fenToBoard(state.fen));
  const movable = busy ? new Set() : movablePieces(state);
  const targetSet = new Map(targets.map((m) => [m.to, m]));
  const last = state.lastMove;
  const checkSq = chess.isCheck() ? findKing(chess, chess.turn()) : null;
  for (const [sq, btn] of Object.entries(squares)) {
    const hasPiece = !!chess.get(sq);
    btn.classList.toggle('movable', movable.has(sq));
    btn.classList.toggle('selected', sq === selected);
    btn.classList.toggle('target', targetSet.has(sq));
    btn.classList.toggle('capture', targetSet.has(sq) && hasPiece);
    btn.classList.toggle('last', !!last && !last.hallucinated && (sq === last.from || sq === last.to));
    btn.classList.toggle('chaos', !!last && last.hallucinated && (sq === last.from || sq === last.to));
    btn.classList.toggle('check', sq === checkSq);
  }
  renderStatus(chess);
  renderTook();
  renderLog();
}

function findKing(chess, color) {
  for (const row of chess.board()) for (const p of row) if (p && p.type === 'k' && p.color === color) return p.square;
  return null;
}

function renderStatus(chess) {
  const el = $('status');
  let text;
  if (state.status !== 'playing') text = 'GAME OVER';
  else if (waitingForTap) text = 'TAP THE REFEREE TO CONTINUE';
  else if (busy || !isPlayerTurn(state)) text = 'THINKING…';
  else text = chess.isCheck() ? 'YOUR MOVE · CHECK!' : 'YOUR MOVE';
  el.textContent = text;
  el.classList.toggle('your-turn', text.startsWith('YOUR'));
  $('bot-face').classList.toggle('thinking', text === 'THINKING…');
}

function renderTook() {
  const imgs = (list, color) => [...list].sort((a, b) => VALUE[b] - VALUE[a])
    .map((t) => `<img src="${pieceSrc(color, t)}" alt="${NAMES[t]}">`).join('');
  $('you-took').innerHTML = imgs(state.playerTook, state.botColor);
  // Pieces it only THINKS it took show faded and crossed out.
  const phantoms = state.phantomTook.map((t) =>
    `<span class="uc-phantom" title="It thinks it took your ${NAMES[t]}. It didn't."><img src="${pieceSrc(state.playerColor, t)}" alt="${NAMES[t]} (not really)"></span>`).join('');
  $('bot-took').innerHTML = imgs(state.botTook, state.playerColor) + phantoms;
  const diff = material(state.playerColor) - material(state.botColor);
  $('you-adv').textContent = diff > 0 ? `+${diff}` : '';
  $('bot-adv').textContent = diff < 0 ? `+${-diff}` : '';
}

function material(color) {
  let total = 0;
  for (const p of Object.values(fenToBoard(state.fen))) if (p.color === color) total += VALUE[p.type];
  return total;
}

/** Move list from state.plies. Vetoed tries are struck through, right before the real move. */
function renderLog() {
  const plies = state.plies;
  const cell = (p) => {
    if (!p) return '<span class="mv"></span>';
    const veto = p.veto ? `<span class="veto" title="${esc(p.veto.note)}">${esc(p.veto.san)}<span class="tag">VETO</span></span> ` : '';
    const hall = p.kind !== 'real';
    const tag = hall ? `<span class="tag">${KIND_TAG[p.kind]}</span>` : '';
    const accused = p.accusation && p.accusation !== 'mateDenial' ? '<span class="tag accused">"ILLEGAL"</span>' : '';
    return `<span class="mv${hall ? ' chaos' : ''}" title="${esc(p.note || '')}">${veto}${esc(p.san)}${tag}${accused}</span>`;
  };
  const startColor = state.startFen.split(' ')[1];
  let html = '';
  let i = 0;
  let n = Number(state.startFen.split(' ')[5]) || 1;
  if (startColor === 'b' && plies.length) {
    html += `<li class="n">${n}.</li>${cell(null)}${cell(plies[0])}`;
    i = 1; n++;
  }
  for (; i < plies.length; i += 2, n++) html += `<li class="n">${n}.</li>${cell(plies[i])}${cell(plies[i + 1])}`;
  const log = $('move-log');
  log.innerHTML = html;
  log.scrollTop = log.scrollHeight;
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- Animations ----------
// Every move is a list of steps (see src/hallucinate.js):
//   appear  a piece fades / drops in      remove  a piece fades out
//   move    a piece slides (or arcs) from one square to another; `ghost` = it starts
//           from a square it isn't really on, so that square keeps its real piece.
// Consecutive move steps play together (castling). Everything else plays in order.

/** Pixel box of a square inside the board. */
function boxOf(sq) {
  const el = squares[sq];
  return { x: el.offsetLeft, y: el.offsetTop, size: el.offsetWidth };
}

/** A floating piece image over the board, for animating. */
function floater(sq, piece, extraClass = '') {
  const { x, y, size } = boxOf(sq);
  const el = document.createElement('div');
  el.className = 'uc-float ' + extraClass;
  Object.assign(el.style, { left: x + 'px', top: y + 'px', width: size + 'px', height: size + 'px' });
  el.innerHTML = `<img src="${pieceSrc(piece.color, piece.type)}" alt="">`;
  $('board').appendChild(el);
  return el;
}

const hideImg = (sq) => { const img = squares[sq] && squares[sq].querySelector('img'); if (img) img.style.visibility = 'hidden'; };
const ms = (n) => (REDUCED_MOTION ? 1 : n);

/** Slide (or arc) a floating piece from one square to another. Resolves when it lands. */
function fly(el, from, to, { arc = false, duration } = {}) {
  const a = boxOf(from);
  const b = boxOf(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) / a.size;
  const time = ms(duration || Math.min(420, 170 + dist * 45));
  const frames = arc
    ? [
        { transform: 'translate(0,0) scale(1)' },
        { transform: `translate(${dx / 2}px, ${dy / 2 - a.size * 0.9}px) scale(1.3)`, offset: 0.5 },
        { transform: `translate(${dx}px, ${dy}px) scale(1)` },
      ]
    : [{ transform: 'translate(0,0)' }, { transform: `translate(${dx}px, ${dy}px)` }];
  return el.animate(frames, { duration: time, easing: 'cubic-bezier(.35,.05,.25,1)', fill: 'forwards' }).finished;
}

function fadeIn(el, drop = false) {
  const frames = drop
    ? [{ opacity: 0, transform: 'translateY(-60%) scale(1.5)' }, { opacity: 1, transform: 'none' }]
    : [{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'none' }];
  return el.animate(frames, { duration: ms(drop ? 420 : 300), easing: 'cubic-bezier(.3,1.5,.5,1)', fill: 'forwards' }).finished;
}

function fadeOut(el) {
  return el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.5)' }],
    { duration: ms(220), easing: 'ease-in', fill: 'forwards' }).finished;
}

/**
 * Animate `steps` starting from the board in `fenBefore`. Draws each finished step,
 * so the board is always correct even if you look away mid-animation.
 */
async function animateSteps(fenBefore, steps, { fast = false } = {}) {
  const myGame = gameId;
  let board = fenToBoard(fenBefore);
  drawPieces(board);
  for (let i = 0; i < steps.length; i++) {
    if (myGame !== gameId) return;
    const step = steps[i];
    if (step.type === 'move') {
      // Group consecutive moves (castling: king + rook together).
      const group = [step];
      while (steps[i + 1] && steps[i + 1].type === 'move') group.push(steps[++i]);
      const floats = await Promise.all(group.map((s) => animateMove(board, s, fast)));
      for (const s of group) board = applyPlan(board, [s]);
      drawPieces(board);
      floats.forEach((el) => el.remove());
    } else if (step.type === 'appear') {
      const el = floater(step.sq, step.piece, step.phantom ? 'ghost' : '');
      hideImg(step.sq);
      await fadeIn(el, !!step.drop);
      board = applyPlan(board, [step]);
      drawPieces(board);
      el.remove();
      if (step.phantom) await wait(ms(220)); // let you see the "copy" before it gets taken
    } else if (step.type === 'remove') {
      const piece = board[step.sq];
      if (piece) {
        const el = floater(step.sq, piece);
        hideImg(step.sq);
        await fadeOut(el);
        el.remove();
      }
      board = applyPlan(board, [step]);
      drawPieces(board);
    }
  }
}

/** One piece moving. Ghost moves fade in on their start square first. Returns the floater. */
async function animateMove(board, step, fast) {
  const piece = step.piece || board[step.from];
  const el = floater(step.from, piece, step.ghost ? 'ghost' : '');
  if (step.ghost) await el.animate([{ opacity: 0 }, { opacity: 0.9 }], { duration: ms(300), fill: 'forwards' }).finished;
  else hideImg(step.from);
  const victim = board[step.to];
  let victimEl = null;
  if (victim) { victimEl = floater(step.to, victim); hideImg(step.to); }
  await fly(el, step.from, step.to, { arc: !!step.arc, duration: fast ? 160 : undefined });
  if (victimEl) fadeOut(victimEl).then(() => victimEl.remove());
  if (step.promoteTo) el.querySelector('img').src = pieceSrc(piece.color, step.promoteTo);
  return el;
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
    b.setAttribute('aria-label', `Promote to ${NAMES[t]}`);
    b.innerHTML = `<img src="${pieceSrc(state.playerColor, t)}" alt="">`;
    b.addEventListener('click', () => {
      $('promo-overlay').classList.remove('show');
      makePlayerMove({ from: move.from, to: move.to, promotion: t });
    });
    box.appendChild(b);
  }
  $('promo-overlay').classList.add('show');
}

async function makePlayerMove(move) {
  const myGame = gameId;
  const ply = playerMove(state, move);
  selected = null;
  targets = [];
  if (!ply) return render();
  busy = true;
  clearHighlights();
  renderStatus(new Chess(state.fen, { skipValidation: true })); // "THINKING…" while your piece moves
  await animateSteps(ply.fenBefore, ply.steps, { fast: true });
  if (myGame !== gameId) return;
  busy = false;
  render();
  if (ply.speech || ply.note) say(ply.speech, ply.note);
  if (state.status !== 'playing') return later(showEnd, 900);
  scheduleBot();
}

function clearHighlights() {
  for (const btn of Object.values(squares)) btn.classList.remove('movable', 'selected', 'target', 'capture');
}

// ---------- The bot's turn ----------

function scheduleBot() {
  const myGame = gameId;
  busy = true;
  render();
  // Paint "THINKING…" first, then search. Search time counts toward BOT_DELAY.
  later(() => {
    if (myGame !== gameId || !state) return;
    const started = performance.now();
    const ply = botMove(state);
    const waitLeft = Math.max(0, BOT_DELAY - (performance.now() - started));
    later(() => playBotPly(ply), waitLeft);
  }, 60);
}

async function playBotPly(ply) {
  const myGame = gameId;
  if (!ply) { busy = false; return render(); }

  if (ply.veto) {
    // 1. Show what it tried: the piece goes there (red X), the referee card slams down.
    say(ply.veto.speech, null);
    angry(true);
    const tried = await showTriedMove(ply.fenBefore, ply.veto.steps);
    if (myGame !== gameId) return;
    await new Promise((resolve) => {
      waitingForTap = resolve;
      showStamp(ply.veto.san, ply.veto.note);
      renderStatus(new Chess(state.fen, { skipValidation: true }));
    });
    waitingForTap = null;
    if (myGame !== gameId) return;
    // 2. You tapped: the tried piece snaps back, then the real move plays.
    hideStamp();
    await undoTriedMove(tried, ply.fenBefore);
    if (myGame !== gameId) return;
    angry(false);
  }

  await animateSteps(ply.fenBefore, ply.steps);
  if (myGame !== gameId) return;
  busy = false;
  if (ply.kind !== 'real') shake();
  render();
  // After a veto, keep the referee's ruling readable under the bubble.
  say(ply.speech, ply.note || (ply.veto ? ply.veto.note : null));
  if (state.status !== 'playing') later(showEnd, 1100);
}

/** Animate a vetoed attempt and leave it on the board (faded, with a red X). */
async function showTriedMove(fenBefore, steps) {
  const board = fenToBoard(fenBefore);
  drawPieces(board);
  clearHighlights();
  const left = [];
  for (const step of steps) {
    if (step.type === 'move') {
      const piece = step.piece || board[step.from];
      const el = floater(step.from, piece, step.ghost ? 'ghost' : '');
      if (step.ghost) await el.animate([{ opacity: 0 }, { opacity: 0.9 }], { duration: ms(300), fill: 'forwards' }).finished;
      else hideImg(step.from);
      await fly(el, step.from, step.to, { arc: !!step.arc });
      el.classList.add('tried');
      left.push({ el, step });
    } else if (step.type === 'appear') {
      const el = floater(step.sq, step.piece, 'tried');
      await fadeIn(el, !!step.drop);
      left.push({ el, step });
    }
  }
  return left;
}

/** After the veto: tried pieces snap back (or fade if they came from nowhere). */
async function undoTriedMove(left, fenBefore) {
  await Promise.all(left.map(async ({ el, step }) => {
    el.classList.remove('tried');
    if (step.type === 'move' && !step.ghost) {
      const a = boxOf(step.from);
      const b = boxOf(step.to);
      await el.animate([{ transform: `translate(${b.x - a.x}px, ${b.y - a.y}px)` }, { transform: 'translate(0,0)' }],
        { duration: ms(240), easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' }).finished;
    } else {
      await fadeOut(el);
    }
  }));
  drawPieces(fenToBoard(fenBefore));
  left.forEach(({ el }) => el.remove());
}

// ---------- Bot panel + effects ----------

/** Show the bot's line (and speak it), then the referee's note a beat later. Either can be null. */
function say(text, note) {
  const el = $('bot-speech');
  if (text) {
    el.textContent = text;
    el.classList.remove('new');
    void el.offsetWidth;
    el.classList.add('new');
    speak(text);
  }
  const ref = $('ref-note');
  clearTimeout(refTimer);
  ref.classList.remove('show');
  if (!note) return;
  // The bot gets the spotlight first; the referee chimes in after.
  refTimer = setTimeout(() => {
    $('ref-text').textContent = note;
    ref.classList.add('show');
    ref.classList.remove('new');
    void ref.offsetWidth;
    ref.classList.add('new');
  }, text ? ms(REF_DELAY) : 0);
}

// ---------- Bot voice (the browser's built-in text-to-speech) ----------

const VOICE_STYLE = { // each level sounds a little different
  confused: { pitch: 1.35, rate: 1.0 },
  overconfident: { pitch: 0.85, rate: 0.95 },
  hallucination: { pitch: 0.55, rate: 0.9 },
};
const SPOKEN = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight' };

/** "Nxe5+" -> "Knight takes e5, check". Leaves normal words alone. */
function notationToWords(text) {
  return text.replace(/\b(O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)(?=[\s.,!?:]|$)/g, (san, _m, offset) => {
    // A bare square ("e5") is a pawn move only as the first word; elsewhere it's just a square.
    if (/^[a-h][1-8]$/.test(san) && offset > 0) return san;
    if (san.startsWith('O-O-O')) return 'castles queen side' + (san.endsWith('+') ? ', check' : '');
    if (san.startsWith('O-O')) return 'castles' + (san.endsWith('+') ? ', check' : '');
    const m = san.match(/^([KQRBN]?)([a-h]?[1-8]?)(x?)([a-h][1-8])(?:=([QRBN]))?([+#]?)$/);
    if (!m) return san;
    const [, piece, from, x, to, promo, check] = m;
    let words = piece ? SPOKEN[piece] : (x ? from : 'pawn');
    words += x ? ' takes ' : ' to ';
    words += to;
    if (promo) words += ', promotes to ' + SPOKEN[promo].toLowerCase();
    if (check) words += check === '#' ? ', checkmate' : ', check';
    return words;
  });
}

function pickVoice() {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => /en[-_]US/i.test(v.lang) && /Google|Samantha|Alex|Daniel/i.test(v.name))
    || voices.find((v) => /^en/i.test(v.lang)) || null;
}

function speak(text) {
  if (!voiceOn || !('speechSynthesis' in window) || !state) return;
  const synth = window.speechSynthesis;
  synth.cancel(); // never queue up: the newest line wins
  // Censored swears ("#$%&", "@$$") are read as "bleep".
  const spoken = notationToWords(text)
    .replace(/[#$%&@*]+ING/g, ' bleeping ')
    .replace(/[#$%&@*]+/g, ' bleep ');
  const u = new SpeechSynthesisUtterance(spoken);
  const style = VOICE_STYLE[state.level] || VOICE_STYLE.overconfident;
  u.pitch = style.pitch;
  u.rate = style.rate;
  const v = pickVoice();
  if (v) u.voice = v;
  synth.speak(u);
}

function setVoice(on) {
  voiceOn = on;
  $('voice-btn').setAttribute('aria-pressed', String(on));
  try { localStorage.setItem('ucVoice', on ? '1' : '0'); } catch (e) {}
  if (!on && 'speechSynthesis' in window) window.speechSynthesis.cancel();
}

function showStamp(san, note) {
  $('stamp-try').textContent = 'TRIED: ' + san;
  $('stamp-note').textContent = note;
  $('stamp').classList.add('show');
  $('stamp').focus({ preventScroll: true });
}

function hideStamp() {
  $('stamp').classList.remove('show');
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
  won: ['YOU WIN', 'Checkmate. The bot says your move was illegal. The referee says you won.'],
  lost: ['CHECKMATE', 'The bot got you. Legally, somehow.'],
  resigned: ['RESIGNED', 'The bot will be talking about this for weeks.'],
  draw: {
    stalemate: ['DRAW', 'The bot boxed your king in so well that you have no moves. That is a stalemate, so nobody wins.'],
    repetition: ['DRAW', 'Same position three times. Draw by repetition.'],
    fiftyMove: ['DRAW', '50 moves with no captures or pawn moves. Draw.'],
    material: ['DRAW', 'Not enough pieces left for anyone to checkmate. Draw.'],
  },
  boss: ['TANNER AWAKENS', "You had it beaten and stalemated it instead. It is furious. Its king is turning into something else… The boss fight arrives in a later update."],
};

function showEnd() {
  const entry = state.status === 'draw' ? END_TEXT.draw[state.reason] : END_TEXT[state.status];
  $('end-title').textContent = entry[0];
  $('end-text').textContent = entry[1];
  $('end-card').classList.toggle('boss', state.status === 'boss');
  $('end-overlay').classList.add('show');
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
  stopEverything();
  resign(state);
  say(state.speech, null);
  showEnd();
});

$('stamp').addEventListener('click', () => { if (waitingForTap) waitingForTap(); });
$('voice-btn').addEventListener('click', () => setVoice(!voiceOn));
$('rematch-btn').addEventListener('click', startGame);
$('lobby-btn').addEventListener('click', goToLobby);

document.addEventListener('keydown', (e) => {
  if (!state) return;
  if (waitingForTap && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) {
    e.preventDefault();
    waitingForTap();
    return;
  }
  if (e.key === 'Escape') {
    $('promo-overlay').classList.remove('show');
    selected = null;
    targets = [];
    render();
  }
});

// Board size changes (rotating a phone, focus mode): redraw so nothing is misplaced.
window.addEventListener('resize', () => { if (state && !busy) render(); });

loadSettings();
