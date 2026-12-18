// ui.js — everything on screen for Unfair Chess: lobby, board, animations,
// bot + referee panel, move log, veto card, game over.
// The rules (and what everyone says) live in src/match.js; this file only draws.
import { Chess } from 'chess.js';
import { createMatch, playerMove, botMove, movesFrom, movablePieces, isPlayerTurn, resign, LEVELS, reverseSteps } from './src/match.js';
import { applyPlan } from './src/hallucinate.js';
import { fenToBoard } from './src/board.js';
import { startBoss, playerMoves as bossPlayerMoves, applyPlayerMove as bossApplyPlayerMove, tannerTurn, tannerMoves, retryLife, lifeConfig, currentForm, LIVES, checkers, kingSquare, chargeSize, isPromotion, tannerMoves as tannerMovesFor, pieceDangerSquares, isBurnt, nextBurn, burnRank } from './src/tanner.js';
import { BOSS_RUSH, mirrorFen } from './src/presets.js';
import { tannerLine } from './src/lines.js';
import * as fx from './fx.js';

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
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king', t: 'Tanner' };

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
let speechDone = Promise.resolve(); // resolves when the latest line finished (spoken, or long enough to read)
let voiceOn = true;      // bot text-to-speech + sound effects (remembered in localStorage 'ucVoice')
let rematch = () => startGame(); // what the end card's left button does
let boss = null;         // the Tanner fight state (src/tanner.js), or null
let skipCutscene = null; // resolves the cutscene early (SKIP button)
let viewPly = null;      // reviewing: how many moves are shown (0 = start). null = live
let drag = null;         // piece being dragged: { from, el, startX, startY, moved }
let suppressClick = false; // a drag just ended: ignore the click event that follows

const pieceSrc = (color, type) => `./pieces/${color}${(type === 't' ? 'k' : type).toUpperCase()}.svg`;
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
  fx.setSoundOn(voiceOn);
  if (voiceOn) setTimeout(() => loadEngine().catch(() => {}), 1500); // warm up the voice in the background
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

function startGame({ secret = false } = {}) {
  stopEverything();
  if (secret) {
    // Stalemate mode: one move from the end, it begs you to mate it. Uses your PLAY AS color.
    const preset = BOSS_RUSH[Math.floor(Math.random() * BOSS_RUSH.length)];
    const color = settings.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : settings.color;
    // Playing Black? Use the same position flipped (src/presets.js mirrorFen).
    const fen = color === 'b' ? mirrorFen(preset.fen) : preset.fen;
    state = createMatch({ level: 'overconfident', playerColor: color, fen, mode: 'stalemate' });
  } else {
    const playerColor = settings.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : settings.color;
    state = createMatch({ level: settings.level, playerColor });
  }
  $('end-overlay').classList.remove('show');
  $('promo-overlay').classList.remove('show');
  const lvl = LEVELS[state.level];
  $('bot-level').textContent = secret ? '??? · ONE MOVE FROM LOSING' : `${lvl.name.toUpperCase()} · ${Math.round(lvl.chaos * 100)}% CHAOS`;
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
  if (playing) { playing.stop(); playing = null; }
  boss = null;
  skipCutscene = null;
  viewPly = null;
  endDrag(true);
  $('review-banner').classList.remove('show');
  $('board-wrap').classList.remove('reviewing');
  $('screen-game').classList.remove('boss');
  $('board-wrap').classList.remove('dark');
  $('title-card').classList.remove('show');
  $('skip-btn').classList.remove('show');
  document.querySelector('.uc-bot-name').textContent = 'THE BOT';
  for (const btn of Object.values(squares)) {
    btn.classList.remove('marked', 'threat', 'threat-piece', 'gone', 'crumbling', 'iced', 'has-ghost');
    btn.querySelectorAll('.uc-count, .uc-ghost, .uc-frost').forEach((e) => e.remove());
  }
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
      btn.addEventListener('click', () => { if (!suppressClick) onSquareClick(sq); });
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
    if (img) {
      img.style.visibility = '';
      img.classList.toggle('tanner', piece.type === 't');
      img.classList.toggle('frozen', !!piece.frozen);
      img.classList.toggle('awake', !!piece.awake);
      img.classList.toggle('waking', !!piece.waking);
    }
    // Tanner's glowing eyes sit on top of the king image.
    const eyes = btn.querySelector('.uc-eyes');
    if (piece && piece.type === 't' && !eyes) btn.insertAdjacentHTML('beforeend', '<span class="uc-eyes"><i></i><i></i></span>');
    else if ((!piece || piece.type !== 't') && eyes) eyes.remove();
    const name = piece ? (piece.type === 't' ? 'TANNER' : NAMES[piece.type]) + (piece.frozen ? ' (frozen)' : '') : '';
    btn.setAttribute('aria-label', piece ? `${sq} ${piece.color === 'w' ? 'white' : 'black'} ${name}` : sq);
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
  renderReviewControls();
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
  const current = viewPly === null ? plies.length : viewPly;
  const cell = (p) => {
    if (!p) return '<span class="mv"></span>';
    const idx = plies.indexOf(p);
    const veto = p.veto ? `<span class="veto" title="${esc(p.veto.note)}">${esc(p.veto.san)}<span class="tag">VETO</span></span> ` : '';
    const hall = p.kind !== 'real';
    const tag = hall ? `<span class="tag">${KIND_TAG[p.kind]}</span>` : '';
    const accused = p.accusation && p.accusation !== 'mateDenial' ? '<span class="tag accused">"ILLEGAL"</span>' : '';
    return `<span class="mv${hall ? ' chaos' : ''}${idx + 1 === current && viewPly !== null ? ' current' : ''}" data-ply="${idx + 1}" title="${esc(p.note || '')}">${veto}${esc(p.san)}${tag}${accused}</span>`;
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
  const cur = log.querySelector('.mv.current');
  if (cur) cur.scrollIntoView({ block: 'nearest' });
  else log.scrollTop = log.scrollHeight;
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
  el.className = 'uc-float ' + extraClass + (piece.type === 't' ? ' tanner' : '');
  Object.assign(el.style, { left: x + 'px', top: y + 'px', width: size + 'px', height: size + 'px' });
  el.innerHTML = `<img src="${pieceSrc(piece.color, piece.type)}" alt="">`;
  $('board').appendChild(el);
  return el;
}

const hideImg = (sq) => {
  const img = squares[sq] && squares[sq].querySelector('img');
  if (img) img.style.visibility = 'hidden';
  const eyes = squares[sq] && squares[sq].querySelector('.uc-eyes');
  if (eyes) eyes.remove();
};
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
async function animateSteps(start, steps, { fast = false } = {}) {
  const myGame = gameId;
  let board = typeof start === 'string' ? fenToBoard(start) : { ...start };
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


// ---------- Reviewing past moves ----------
// Step back and forth through the game (buttons, ← → Home End, or click a move in the log).
// One step animates (backward uses reverseSteps from match.js); jumps redraw instantly.
// The bot's chat and the referee's note from that move come back too (without re-speaking).

const fenAt = (k) => (k === 0 ? state.startFen : state.plies[k - 1].fenAfter);

function renderReviewControls() {
  if (!state) return;
  const n = state.plies.length;
  const cur = viewPly === null ? n : viewPly;
  const locked = busy || !!boss;
  $('rv-start').disabled = locked || cur === 0;
  $('rv-prev').disabled = locked || cur === 0;
  $('rv-next').disabled = locked || cur === n;
  $('rv-live').disabled = locked || viewPly === null;
}

async function reviewTo(k) {
  if (!state || boss || busy) return;
  const n = state.plies.length;
  k = Math.max(0, Math.min(n, k));
  const from = viewPly === null ? n : viewPly;
  if (k === from) return;
  const myGame = gameId;
  selected = null;
  targets = [];
  clearHighlights();
  busy = true;
  if (Math.abs(k - from) === 1) {
    const ply = state.plies[Math.min(k, from)];
    if (k > from) await animateSteps(ply.fenBefore, ply.steps);
    else await animateSteps(ply.fenAfter, reverseSteps(ply.fenBefore, ply.steps));
  }
  if (myGame !== gameId) return;
  busy = false;
  viewPly = k === n ? null : k;
  showReviewPosition();
}

/** Draw the reviewed position (or live) with that move's highlight and chat. */
function showReviewPosition() {
  const n = state.plies.length;
  if (viewPly === null) {
    $('review-banner').classList.remove('show');
    $('board-wrap').classList.remove('reviewing');
    render();
    const last = state.plies[n - 1];
    say(last ? last.speech || (last.veto && last.veto.speech) : state.speech, last ? last.note || (last.veto && last.veto.note) : null, null, { silent: true });
    if (state.status !== 'playing') $('end-overlay').classList.add('show'); // done reviewing a finished game
    return;
  }
  const k = viewPly;
  drawPieces(fenToBoard(fenAt(k)));
  const ply = state.plies[k - 1];
  for (const [sq, btn] of Object.entries(squares)) {
    const hit = ply && (sq === ply.from || sq === ply.to);
    btn.classList.remove('movable', 'selected', 'target', 'capture', 'check');
    btn.classList.toggle('last', !!hit && ply.kind === 'real');
    btn.classList.toggle('chaos', !!hit && ply.kind !== 'real');
  }
  const moveNo = Math.ceil(k / 2);
  $('review-label').textContent = k === 0 ? 'VIEWING THE START' : `VIEWING MOVE ${moveNo} (${ply.san})`;
  $('review-banner').classList.add('show');
  $('board-wrap').classList.add('reviewing');
  renderLog();
  renderReviewControls();
  $('status').textContent = 'REVIEWING';
  $('status').classList.remove('your-turn');
  if (ply) say(ply.speech || (ply.veto && ply.veto.speech) || '…', ply.note || (ply.veto && ply.veto.note) || null, null, { silent: true });
  else say(state.speech, null, null, { silent: true });
}

const reviewStep = (d) => reviewTo((viewPly === null ? state.plies.length : viewPly) + d);

// ---------- Drag to move ----------
// Press on one of your movable pieces, drag it, release on a highlighted square.
// A press without dragging still works as a normal click.

function onBoardPointerDown(e) {
  if (e.button !== undefined && e.button !== 0) return;
  const btn = e.target.closest('.uc-sq');
  if (!btn || busy || viewPly !== null) return;
  const sq = btn.dataset.sq;
  const img = btn.querySelector('img');
  if (!img || !btn.classList.contains('movable')) return;
  e.preventDefault();
  const isSelected = boss ? bossSelected === sq : selected === sq;
  if (!isSelected) onSquareClick(sq); // pick it up (shows its targets)
  const el = document.createElement('div');
  el.className = 'uc-float dragging';
  const size = btn.offsetWidth;
  Object.assign(el.style, { width: size + 'px', height: size + 'px', left: btn.offsetLeft + 'px', top: btn.offsetTop + 'px' });
  el.innerHTML = `<img src="${img.src}" alt="">`;
  drag = { from: sq, el, startX: e.clientX, startY: e.clientY, moved: false, size, origin: { x: btn.offsetLeft, y: btn.offsetTop } };
  $('board').setPointerCapture && $('board').setPointerCapture(e.pointerId);
}

function onBoardPointerMove(e) {
  if (!drag) return;
  const dx = e.clientX - drag.startX;
  const dy = e.clientY - drag.startY;
  if (!drag.moved && Math.hypot(dx, dy) < 6) return;
  if (!drag.moved) {
    drag.moved = true;
    $('board').appendChild(drag.el);
    const img = squares[drag.from].querySelector('img');
    if (img) img.style.visibility = 'hidden';
  }
  drag.el.style.transform = `translate(${dx}px, ${dy}px)`;
}

function onBoardPointerUp(e) {
  if (!drag) return;
  const d = drag;
  suppressClick = true; // the browser fires a click right after this; it's already handled
  setTimeout(() => { suppressClick = false; }, 0);
  endDrag();
  if (!d.moved) return; // just a press: the piece stays selected, like a click
  const under = document.elementFromPoint(e.clientX, e.clientY);
  const target = under && under.closest('.uc-sq');
  if (target && target.classList.contains('target')) onSquareClick(target.dataset.sq);
  else if (boss) renderBoss(); else render();
}

function endDrag(silent = false) {
  if (!drag) return;
  drag.el.remove();
  const img = squares[drag.from] && squares[drag.from].querySelector('img');
  if (img) img.style.visibility = '';
  drag = null;
}

// ---------- Your moves ----------

function onSquareClick(sq) {
  if (boss) return onBossSquareClick(sq);
  if (viewPly !== null) return reviewTo(state.plies.length); // clicking the board while reviewing = back to live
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

function askPromotion(move, onPick = null, color = null) {
  const box = $('promo-choices');
  box.innerHTML = '';
  for (const t of ['q', 'r', 'b', 'n']) {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', `Promote to ${NAMES[t]}`);
    b.innerHTML = `<img src="${pieceSrc(color || state.playerColor, t)}" alt="">`;
    b.addEventListener('click', () => {
      $('promo-overlay').classList.remove('show');
      if (onPick) onPick(t);
      else makePlayerMove({ from: move.from, to: move.to, promotion: t });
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
  if (state.status === 'boss') return later(playCutscene, 700);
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
function say(text, note, voice = null, { silent = false } = {}) {
  const el = $('bot-speech');
  if (text) {
    el.textContent = text;
    el.classList.remove('new');
    void el.offsetWidth;
    el.classList.add('new');
    if (!silent) speechDone = speak(text, voice);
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

// ---------- Bot voice (eSpeak, built into the page: vendor/espeak.js) ----------
// The browser's own text-to-speech kept going silent (Opera ships no voices; Chrome drops
// lines), so the bot uses eSpeak, a small speech engine compiled to JavaScript. It renders
// each line to audio inside the page: works in every browser, offline, no API key.
// The 1.9 MB engine is only downloaded the first time the bot speaks with sound on.

const VOICE_STYLE = { // eSpeak settings: pitch 0-99, speed in words per minute
  confused: { pitch: 72, speed: 170 },
  overconfident: { pitch: 42, speed: 165 },
  hallucination: { pitch: 22, speed: 150 },
  tanner: { pitch: 4, speed: 132, wordgap: 1 },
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

/** Roughly how long it takes to read a line (used when the voice is off). */
const readTime = (text) => Math.min(9000, Math.max(1600, text.length * 55));

/** Wait until the latest line is done (spoken, or readable if muted), but never longer than `max`. */
function waitForSpeech(max = 9000) {
  return Promise.race([speechDone, wait(max)]);
}

let engine = null;       // promise of the eSpeak module, loaded on first use
let playing = null;      // { stop } for the line currently playing
const loadEngine = () => (engine = engine || import('./vendor/espeak.js').catch((e) => { engine = null; throw e; }));

/** Speak a line. Returns a promise that resolves when it's finished (or failed). */
let speechId = 0; // every new line bumps this; older lines still loading never start
async function speak(text, voice = null) {
  const id = ++speechId;
  if (playing) { playing.stop(); playing = null; } // never stack: the newest line cuts the old one off
  if (!voiceOn || !state) return wait(readTime(text));
  const spoken = notationToWords(text.replace(/\u0336/g, '')) // strike-through marks from Tanner's glitches
    .replace(/[#$%&@*]+ING/g, ' bleeping ')                    // censored swears are read as "bleep"
    .replace(/[#$%&@*]+/g, ' bleep ')
    .toLowerCase();                                            // ALL CAPS makes eSpeak spell words out
  const style = VOICE_STYLE[voice || state.level] || VOICE_STYLE.overconfident;
  try {
    const { renderSpeech } = await loadEngine();
    if (id !== speechId) return; // a newer line came in while the engine loaded
    const wav = renderSpeech(spoken, { ...style, amplitude: 130 });
    if (id !== speechId) return;
    if (!wav || !voiceOn) return wait(readTime(text));
    const p = fx.playBuffer(wav);
    if (!p) return wait(readTime(text));
    playing = p;
    await p.done;
    if (playing === p) playing = null;
  } catch (e) {
    // Engine failed to load (offline?): fall back to giving people time to read.
    console.warn('Bot voice unavailable:', e);
    return wait(readTime(text));
  }
}

function setVoice(on) {
  voiceOn = on;
  $('voice-btn').setAttribute('aria-pressed', String(on));
  fx.setSoundOn(on); // the speaker button mutes sound effects too
  try { localStorage.setItem('ucVoice', on ? '1' : '0'); } catch (e) {}
  if (!on && playing) { playing.stop(); playing = null; }
  if (on) loadEngine().catch(() => {});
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

// ======================= TANNER BOSS FIGHT =======================
// Rules live in src/tanner.js. This section: the cutscene, drawing the boss board,
// your moves, and animating Tanner's turns (fire -> move -> thaw -> charge).

const FORM_NAME = { r: 'ROOK', n: 'KNIGHT', b: 'BISHOP' };
let bossSelected = null;
let bossTargets = [];

/** Keep lightning striking (flash, bolt, thunder, shakes) until `promise` settles, so long
 *  lines never play over an empty screen. `power` 0.5..1.5. */
async function stormWhile(promise, power = 1) {
  const myGame = gameId;
  let done = false;
  promise.then(() => { done = true; });
  while (!done && myGame === gameId) {
    fx.flash(0.5 * power); fx.bolt($('board')); fx.thunder(0.7 * power); fx.shakeHard($('board-wrap'), 1 + Math.round(power));
    await Promise.race([promise, wait(ms(900 + Math.random() * 900))]);
  }
}

/** A pause the SKIP button can cut short. */
function cutWait(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    timers.push(t);
    const prev = skipCutscene;
    skipCutscene = () => { clearTimeout(t); resolve(); if (prev) prev(); };
  });
}

/** ~9 seconds: darkness, lightning, its pieces freeze, the king's eyes ignite, title card. */
async function playCutscene() {
  const myGame = gameId;
  busy = true;
  let skipped = false;
  const wrap = $('board-wrap');
  const board = $('board');
  $('skip-btn').classList.add('show');
  $('status').textContent = 'SOMETHING IS HAPPENING…';
  $('status').classList.remove('your-turn');
  const outerSkip = () => { skipped = true; };
  skipCutscene = outerSkip;
  angry(true);
  const live = () => myGame === gameId && !skipped;
  const step = async (ms) => { if (live()) await cutWait(ms); };

  fx.shakeHard(wrap, 2);
  await step(1400);                       // the rage line lands
  if (live()) wrap.classList.add('dark');
  await step(900);

  // Lightning while its pieces freeze, one by one.
  const botSquares = Object.entries(fenToBoard(state.fen)).filter(([, p]) => p.color === state.botColor);
  const others = botSquares.filter(([, p]) => p.type !== 'k').map(([sq]) => sq);
  const kingSq = botSquares.find(([, p]) => p.type === 'k')[0];
  for (let i = 0; i < 3 && live(); i++) {
    fx.flash(0.9); fx.bolt(board); fx.thunder(1); fx.shakeHard(wrap, 2);
    for (const sq of others.splice(0, Math.ceil((others.length + 1) / (3 - i)))) {
      const img = squares[sq] && squares[sq].querySelector('img');
      if (img) img.classList.add('frozen');
    }
    await step(1100);
  }
  // Let the rage line finish before the king ignites.
  if (live()) {
    const rageDone = Promise.race([waitForSpeech(9000), new Promise((r) => { const prev = skipCutscene; skipCutscene = () => { r(); if (prev) prev(); }; })]);
    await stormWhile(rageDone, 1); // lightning keeps going while it rants
  }
  // The king ignites.
  if (live()) {
    fx.flash(1.2); fx.bolt(board); fx.bolt(board); fx.thunder(1.5); fx.shakeHard(wrap, 3);
    const img = squares[kingSq].querySelector('img');
    if (img) img.classList.add('tanner');
    squares[kingSq].insertAdjacentHTML('beforeend', '<span class="uc-eyes"><i></i><i></i></span>');
    wrap.style.setProperty('--anger', 3);
  }
  await step(1300);
  if (live()) {
    $('title-pre').textContent = 'THE BOT HAS BECOME';
    $('title-sub').textContent = "Capture him 3 times. Don't stand where he's aiming.";
    $('title-card').classList.add('show');
    say('I. AM. TANNER.', null, 'tanner');
  }
  await step(1200);
  if (live()) {
    const titleDone = Promise.race([waitForSpeech(5000), new Promise((r) => { const prev = skipCutscene; skipCutscene = () => { r(); if (prev) prev(); }; })]);
    await stormWhile(titleDone, 1.3);
  }
  await step(1400);
  if (myGame !== gameId) return;
  $('title-card').classList.remove('show');
  $('skip-btn').classList.remove('show');
  wrap.classList.remove('dark');
  skipCutscene = null;
  enterBoss();
}

function enterBoss() {
  boss = startBoss(state.botColor);
  $('screen-game').classList.add('boss');
  document.querySelector('.uc-bot-name').textContent = 'TANNER';
  angry(true);
  say(tannerLine('lifeStart', { life: 1 }), null, 'tanner');
  revealLayout().then(() => later(playTannerTurn, 700));
}

/** New board for a life: everything fades in. */
async function revealLayout() {
  const myGame = gameId;
  drawPieces({});
  renderBoss();
  const pieces = Object.entries(boss.board);
  await Promise.all(pieces.map(async ([sq, p], i) => {
    await wait(ms(i * 35));
    if (myGame !== gameId) return;
    const el = floater(sq, p, p.type === 't' ? 'tanner' : '');
    await fadeIn(el, p.type === 't');
    el.remove();
  }));
  if (myGame !== gameId) return;
  renderBoss();
}

/** Pixel center of a square (for laser beams). */
function centerOf(sq) {
  const b = boxOf(sq);
  return { x: b.x + b.size / 2, y: b.y + b.size / 2 };
}

function renderBoss(board = boss.board) {
  drawPieces(board);
  $('board-wrap').style.setProperty('--anger', lifeConfig(boss).anger);
  const myTurn = !busy && boss.status === 'playing';
  const live = board === boss.board; // false while animating an old/snapshot board: no overlays yet
  const movable = new Set(myTurn && live ? bossPlayerMoves(boss).map((m) => m.from) : []);
  const targetSet = new Set(bossTargets.map((m) => m.to));
  const marked = new Set(live ? boss.marked : []);
  // Danger next turn: red = Tanner (next form), yellow = his awake pieces, half-and-half = both.
  // They stay colored even when your selected piece could move there, so you can see it's a trap.
  const showDanger = live && boss.status === 'playing';
  const threat = new Set(showDanger ? tannerMovesFor(boss) : []);
  const pieceThreat = showDanger ? pieceDangerSquares(boss) : new Set();
  const checks = boss.status === 'playing' && board === boss.board ? checkers(boss) : [];
  const checkSq = checks.length ? kingSquare(boss) : null;
  // The rank that burns after his NEXT turn glows as a warning.
  const warnSet = new Set(boss.status === 'playing' && nextBurn(boss) !== -1 ? burnRank(boss, boss.burned || 0) : []);
  for (const [sq, btn] of Object.entries(squares)) {
    btn.classList.toggle('movable', movable.has(sq));
    btn.classList.toggle('selected', sq === bossSelected);
    btn.classList.toggle('target', targetSet.has(sq));
    btn.classList.toggle('capture', targetSet.has(sq) && !!board[sq]);
    btn.classList.toggle('marked', marked.has(sq));
    btn.classList.toggle('threat', threat.has(sq));
    btn.classList.toggle('threat-piece', pieceThreat.has(sq));
    btn.classList.remove('last', 'chaos');
    btn.classList.toggle('check', sq === checkSq);
    btn.classList.toggle('shielded', live && boss.shield > 0 && sq === boss.tanner);
    btn.classList.toggle('gone', isBurnt(boss, sq));
    btn.classList.toggle('crumbling', warnSet.has(sq));
    let count = btn.querySelector('.uc-count');
    if (warnSet.has(sq)) {
      if (!count) { count = document.createElement('span'); count.className = 'uc-count'; btn.appendChild(count); }
      count.textContent = nextBurn(boss);
    } else if (count) count.remove();
    const ghost = live && boss.ghosts ? boss.ghosts[sq] : null;
    let gEl = btn.querySelector('.uc-ghost');
    if (ghost && board[sq]) {
      if (!gEl) { gEl = document.createElement('span'); gEl.className = 'uc-ghost'; btn.prepend(gEl); }
      gEl.style.backgroundImage = `url(${pieceSrc(ghost.color, ghost.type)})`;
    } else if (gEl) gEl.remove();
    btn.classList.toggle('has-ghost', !!(ghost && board[sq]));
    btn.classList.toggle('iced', !!(board[sq] && board[sq].frozen));
    let frost = btn.querySelector('.uc-frost');
    if (board[sq] && board[sq].frozen) {
      if (!frost) { frost = document.createElement('span'); frost.className = 'uc-frost'; frost.textContent = '❄'; frost.setAttribute('aria-hidden', 'true'); btn.appendChild(frost); }
    } else if (frost) frost.remove();
  }
  // Side panel
  const livesLeft = boss.status === 'won' ? 0 : LIVES.length - boss.life + 1;
  $('boss-hearts').innerHTML = LIVES.map((_, i) => `<b class="${i < livesLeft ? '' : 'lost'}">♥</b>`).join('');
  $('boss-anger').textContent = '●'.repeat(lifeConfig(boss).anger) + '○'.repeat(3 - lifeConfig(boss).anger);
  const form = currentForm(boss);
  $('boss-form').textContent = FORM_NAME[form];
  $('boss-form-img').src = pieceSrc(boss.botColor, form);
  const ls = $('laser-status');
  const checkText = checks.map((c) => (c === 'tanner' ? `Tanner (${FORM_NAME[form].toLowerCase()} form)` : c === 'laser' ? 'a crosshair'
    : `the awake ${NAMES[board[c].type]} on ${c}`)).join(' and ');
  ls.textContent = (checks.length ? `CHECK from ${checkText}! ` : '')
    + (warnSet.size ? `THE CRACKED RANK FALLS IN ${nextBurn(boss)} ${nextBurn(boss) === 1 ? 'TURN' : 'TURNS'}. Get EVERY piece off it, not just your king! ` : '')
    + (boss.shield > 0 ? `Tanner is shielded for ${boss.shield} more ${boss.shield === 1 ? 'move' : 'moves'}: you can't capture him yet. ` : '')
    + (boss.marked.length
    ? `LASERS ARMED: ${boss.marked.length} squares. Step off them, or check Tanner (not with your king) to make them fizzle!`
    : boss.cooldown > 0 ? 'Lasers cooling down.' : `Lasers not charged. Next charge: ${chargeSize(boss)} squares.`);
  ls.classList.toggle('armed', boss.marked.length > 0 || checks.length > 0);
  $('bot-level').textContent = `LIFE ${boss.life} / ${LIVES.length}`;
  const st = $('status');
  st.textContent = boss.status !== 'playing' ? 'GAME OVER' : myTurn ? (checks.length ? 'CHECK! GET YOUR KING SAFE' : 'YOUR MOVE') : 'TANNER IS THINKING…';
  st.classList.toggle('your-turn', st.textContent.startsWith('YOUR') || st.textContent.startsWith('CHECK'));
  $('bot-face').classList.toggle('thinking', st.textContent === 'TANNER IS THINKING…');
}

function onBossSquareClick(sq) {
  if (busy || boss.status !== 'playing') return;
  armExit(false);
  const move = bossTargets.find((m) => m.to === sq);
  if (move) {
    if (isPromotion(boss, move)) return askPromotion(move, (t) => bossMove({ ...move, promotion: t }), boss.playerColor);
    return bossMove(move);
  }
  const mine = bossPlayerMoves(boss).filter((m) => m.from === sq);
  const piece = boss.board[sq];
  if (piece && piece.color === boss.playerColor && !mine.length) {
    // Explain why this piece won't move (the referee helps out).
    const note = checkers(boss).length
      ? "You're in check! Only moves that get your king safe are allowed. The glowing pieces can move."
      : piece.type === 'k' ? 'Your king has no safe squares right now.' : 'That piece has no legal moves right now.';
    say(null, note);
  }
  if (sq !== bossSelected && mine.length) {
    bossSelected = sq;
    bossTargets = mine;
  } else {
    bossSelected = null;
    bossTargets = [];
  }
  renderBoss();
}

/** Frozen pieces re-forming on their squares (immortal). */
function animateRespawn(board, pieces) {
  for (const { square, piece } of pieces) {
    board[square] = { ...piece };
  }
  drawPieces(board);
  for (const { square } of pieces) {
    const img = squares[square] && squares[square].querySelector('img');
    if (img) img.animate([{ opacity: 0, transform: 'scale(1.5)', filter: 'brightness(4)' }, { opacity: 1, transform: 'none' }], { duration: ms(450), easing: 'ease-out' });
  }
  if (pieces.length) fx.iceCrack();
}

async function bossMove(move) {
  const myGame = gameId;
  busy = true;
  bossSelected = null;
  bossTargets = [];
  const before = snapshot(boss.board);
  const result = bossApplyPlayerMove(boss, move);
  renderBoss(before);
  await animateSteps(before, [{ type: 'move', from: move.from, to: move.to, piece: before[move.from], ...(move.promotion ? { promoteTo: move.promotion } : {}) }], { fast: true });
  if (myGame !== gameId) return;

  if (result.hit) {
    // You got him!
    fx.hit(); fx.flash(0.7); fx.bolt($('board')); fx.shakeHard($('board-wrap'), 3);
    say(tannerLine('hit', { anger: 3 }), null, 'tanner');
    if (boss.status === 'won') return later(() => showBossEnd(true), 1200);
    await stormWhile(waitForSpeech(7000), 0.8); // he screams, the sky answers
    if (myGame !== gameId) return;
    // Next life: new board, and he moves first.
    $('title-pre').textContent = `HIT! ${result.livesLeft} ${result.livesLeft === 1 ? 'LIFE' : 'LIVES'} LEFT`;
    $('title-sub').textContent = boss.life === LIVES.length ? 'Last life: his pieces wake up every other turn.' : 'He is angrier. More lasers, more frozen pieces, and they start waking up.';
    $('title-card').classList.add('show');
    await wait(ms(4000));
    if (myGame !== gameId) return;
    $('title-card').classList.remove('show');
    say(tannerLine('lifeStart', { life: boss.life }), null, 'tanner');
    await revealLayout();
    if (myGame !== gameId) return;
    return later(playTannerTurn, 600);
  }
  if (result.respawned && result.respawned.length) animateRespawn(snapshot(boss.board), result.respawned);
  if (result.fizzled) {
    // You checked him: the crosshairs die out.
    fx.fizzle();
    const t = squares[boss.tanner];
    t.animate([{ boxShadow: 'inset 0 0 0 100px rgba(250, 204, 21, .7)' }, { boxShadow: 'inset 0 0 0 100px rgba(250, 204, 21, 0)' }], { duration: ms(700) });
    say(tannerLine('fizzle', { anger: lifeConfig(boss).anger }), null, 'tanner');
  }
  renderBoss();
  later(playTannerTurn, 250);
}

const snapshot = (board) => Object.fromEntries(Object.entries(board).map(([sq, p]) => [sq, { ...p }]));

/** Tanner's whole turn, animated event by event. */
async function playTannerTurn() {
  const myGame = gameId;
  if (!boss || boss.status !== 'playing') return;
  busy = true;
  renderBoss();
  // No waiting for speech here: his line keeps playing over his move. (The cutscene and
  // the hit sequence still wait for lines to finish.)
  let board = snapshot(boss.board);
  const anger = lifeConfig(boss).anger;
  const events = tannerTurn(boss);
  renderBoss(board);
  let said = false;
  const talk = (key, chance = 1) => {
    if (said || Math.random() > chance) return;
    said = true;
    say(tannerLine(key, { anger }), null, 'tanner');
  };

  for (const ev of events) {
    if (myGame !== gameId) return;
    if (ev.type === 'fire') {
      // Beams from his eyes to every marked square.
      const tannerSq = Object.keys(board).find((sq) => board[sq].type === 't');
      const from = centerOf(tannerSq);
      from.y -= boxOf(tannerSq).size * 0.05;
      fx.zap();
      for (const sq of ev.squares) squares[sq].classList.remove('marked');
      await Promise.all(ev.squares.map((sq, i) => wait(ms(i * 70)).then(() => fx.beam($('board'), from, centerOf(sq)))));
      for (const d of ev.destroyed) {
        const p = board[d.square];
        if (!p) continue;
        const el = floater(d.square, p);
        hideImg(d.square);
        el.animate([{ opacity: 1, filter: 'brightness(1)' }, { opacity: 0, transform: 'scale(.3) rotate(25deg)', filter: 'brightness(3) sepia(1) hue-rotate(-30deg)' }],
          { duration: ms(500), fill: 'forwards' }).finished.then(() => el.remove());
        delete board[d.square];
      }
      for (const sq of ev.shattered || []) {
        // His own pieces get blasted too. They're immortal: they re-form right away.
        const img = squares[sq] && squares[sq].querySelector('img');
        if (img) img.animate([{ filter: 'brightness(4)', transform: 'scale(1.25) rotate(-8deg)', opacity: .2 }, { opacity: 1, transform: 'none' }], { duration: ms(700), easing: 'ease-out' });
      }
      if (ev.destroyed.length) { fx.shakeHard($('board-wrap'), 2); talk('fireHit'); } else talk('fireMiss', 0.3);
      await wait(ms(550));
      drawPieces(board);
    } else if (ev.type === 'move') {
      const piece = board[ev.from];
      await animateSteps(board, [{ type: 'move', from: ev.from, to: ev.to, piece, arc: ev.form === 'n' }]);
      board = applyPlan(board, [{ type: 'move', from: ev.from, to: ev.to, piece }]);
      if (ev.captured === 'r') talk('captureRook');
      else if (ev.captured === 'n') talk('captureKnight');
      else if (ev.captured) talk('capture');
      else talk('move', 0.22);
    } else if (ev.type === 'stuck') {
      talk('stuck');
      fx.shakeHard($('board-wrap'), 1);
    } else if (ev.type === 'awakeMove') {
      const piece = board[ev.from];
      await animateSteps(board, [{ type: 'move', from: ev.from, to: ev.to, piece }]);
      board = applyPlan(board, [{ type: 'move', from: ev.from, to: ev.to, piece }]);
      if (board[ev.to]) board[ev.to] = { ...board[ev.to], awake: false, waking: false, frozen: true }; // one move, then ice
      drawPieces(board);
      fx.iceCrack();
      if (ev.captured) talk('capture', 0.5);
    } else if (ev.type === 'respawn') {
      animateRespawn(board, ev.pieces);
      talk('respawn', 0.35);
    } else if (ev.type === 'wake') {
      // A frozen piece cracks free. It moves starting next turn (that's your warning).
      fx.iceCrack();
      board[ev.square] = { ...board[ev.square], frozen: false, awake: true, waking: true };
      drawPieces(board);
      const img = squares[ev.square].querySelector('img');
      if (img) img.animate([{ transform: 'none' }, { transform: 'translateX(-3px) rotate(-6deg)' }, { transform: 'translateX(3px) rotate(6deg)' }, { transform: 'none' }], { duration: ms(220), iterations: 3 });
      fx.shakeHard($('board-wrap'), 1);
      said = false; // waking always gets announced
      talk('wake');
      await wait(ms(800));
    } else if (ev.type === 'burnWarn') {
      for (const sq of ev.squares) squares[sq].classList.add('crumbling');
      fx.iceCrack(); fx.shakeHard($('board-wrap'), 1);
      said = false;
      talk('burnWarn');
    } else if (ev.type === 'burn') {
      // His eyes sweep a laser along the cracks; the squares break loose and fall with
      // whatever was standing on them, leaving a void.
      const tannerSq = Object.keys(board).find((sq) => board[sq].type === 't');
      const from = centerOf(tannerSq);
      from.y -= boxOf(tannerSq).size * 0.05;
      fx.zap();
      const row = [...ev.squares].sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0));
      await Promise.all(row.map((sq, i) => wait(ms(i * 55)).then(() => fx.beam($('board'), from, centerOf(sq), ms(240)))));
      fx.burn(); fx.shakeHard($('board-wrap'), 3);
      row.forEach((sq, i) => {
        const btn = squares[sq];
        const { x, y, size } = boxOf(sq);
        const tile = document.createElement('div');
        tile.className = 'uc-fall-tile';
        tile.style.setProperty('--sq', getComputedStyle(btn).getPropertyValue('--sq'));
        Object.assign(tile.style, { left: x + 'px', top: y + 'px', width: size + 'px', height: size + 'px' });
        const p = board[sq];
        if (p) tile.innerHTML = `<img src="${pieceSrc(p.color, p.type)}" alt="" style="width:92%;height:92%;margin:4%">`;
        $('board').appendChild(tile);
        hideImg(sq);
        btn.classList.remove('crumbling');
        btn.querySelectorAll('.uc-count, .uc-ghost, .uc-frost').forEach((e) => e.remove());
        btn.classList.add('gone');
        const spin = (Math.random() - 0.5) * 70;
        tile.animate([{ transform: 'none', opacity: 1 }, { transform: `translateY(${size * 0.3}px) rotate(${spin * 0.3}deg) scale(.95)`, opacity: 1, offset: 0.25 },
          { transform: `translateY(${size * 2.4}px) rotate(${spin}deg) scale(.55)`, opacity: 0 }],
          { duration: ms(900), delay: ms(i * 45), easing: 'cubic-bezier(.55,0,.9,.5)', fill: 'forwards' }).finished.then(() => tile.remove());
      });
      for (const f of ev.fallen) {
        delete board[f.square];
        if (f.to) board[f.to] = f.piece; // Tanner gets shoved forward instead of falling
      }
      said = false;
      talk(ev.kingFell ? 'burned' : 'burn');
      await wait(ms(row.length * 45 + 700));
      drawPieces(board);
    } else if (ev.type === 'charge') {
      fx.charge();
      talk('charge', 0.45);
    }
  }
  if (myGame !== gameId) return;
  busy = false;
  renderBoss();
  if (boss.status === 'lost' && boss.reason === 'alone') {
    // Only your king is left. No king-vs-king. He just ends it.
    busy = true;
    say(tannerLine('alone', { anger }), null, 'tanner');
    await waitForSpeech(4000);
    if (myGame !== gameId) return;
    const king = kingSquare(boss);
    if (king) {
      const from = centerOf(boss.tanner);
      from.y -= boxOf(boss.tanner).size * 0.05;
      fx.zap(); fx.charge();
      await fx.beam($('board'), from, centerOf(king), ms(900));
      fx.boom(); fx.flash(0.8); fx.shakeHard($('board-wrap'), 3);
      const el = floater(king, boss.board[king]);
      hideImg(king);
      el.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.2) rotate(40deg)', filter: 'brightness(4) sepia(1) hue-rotate(-30deg)' }], { duration: ms(700), fill: 'forwards' }).finished.then(() => el.remove());
    }
    busy = false;
    later(() => showBossEnd(false), 1200);
  } else if (boss.status === 'lost') {
    fx.boom();
    if (boss.reason !== 'burned') say(tannerLine(boss.reason === 'stalemate' ? 'stalemated' : 'checkmated', { anger }), null, 'tanner');
    later(() => showBossEnd(false), 1400);
  } else if (checkers(boss).length) {
    fx.alarm();
    if (!said) say(tannerLine('checkYou', { anger }), null, 'tanner');
  }
}

function showBossEnd(won) {
  const lost = boss.reason === 'stalemate' ? 'STALEMATED' : boss.reason === 'burned' ? 'FELL OFF' : boss.reason === 'alone' ? 'YOU LOST THE GAME' : 'CHECKMATED';
  $('end-title').textContent = won ? 'YOU BEAT TANNER' : lost;
  $('end-text').textContent = won
    ? 'Three hits. The bot is back to being a regular, confused chess bot. For now.'
    : boss.reason === 'alone'
      ? `Only your king was left, and Tanner doesn't do king vs king. Keep some pieces alive, and push pawns to promote. He's still on life ${boss.life}. Same life, new board.`
      : boss.reason === 'burned'
      ? `Your king was on the cracked rank when it fell, and fell with it. Tanner is still on life ${boss.life}. Same life, new board.`
      : boss.reason === 'stalemate'
      ? `Your pieces had no legal moves left. Tanner is still on life ${boss.life}. Same life, new board.`
      : `Tanner checkmated you. He's still on life ${boss.life}. Same life, new board.`;
  $('end-card').classList.add('boss');
  $('rematch-btn').textContent = won ? 'PLAY AGAIN' : 'RETRY';
  rematch = won
    ? () => startGame({ secret: true })
    : () => {
        $('end-overlay').classList.remove('show');
        retryLife(boss);
        say(tannerLine('lifeStart', { life: boss.life }), null, 'tanner');
        revealLayout().then(() => later(playTannerTurn, 600));
      };
  if (won) {
    fx.flash(1); fx.bolt($('board')); fx.bolt($('board')); fx.thunder(1.4);
    say(tannerLine('playerWon', { anger: 3 }), null, 'tanner');
    try { localStorage.setItem('ucTannerBeaten', '1'); } catch (e) {}
  }
  $('end-overlay').classList.add('show');
  renderBoss();
}

// ---------- Game over ----------

const END_TEXT = {
  won: ['YOU WIN', 'Checkmate. The bot says your move was illegal. The referee says you won. Secret ending: next time, STALEMATE the bot instead of checkmating it.'],
  happy: ['CHECKMATE', "It's thrilled. You did exactly what it told you to. There's another ending: do the opposite of what it says. Don't checkmate it. Stalemate it."],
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
  const happy = state.status === 'won' && state.mode === 'stalemate';
  const entry = happy ? END_TEXT.happy : state.status === 'draw' ? END_TEXT.draw[state.reason] : END_TEXT[state.status];
  rematch = state.mode === 'stalemate' ? () => startGame({ secret: true }) : () => startGame();
  $('rematch-btn').textContent = happy ? 'TRY AGAIN' : 'REMATCH';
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
$('rv-start').addEventListener('click', () => reviewTo(0));
$('rv-prev').addEventListener('click', () => reviewStep(-1));
$('rv-next').addEventListener('click', () => reviewStep(1));
$('rv-live').addEventListener('click', () => reviewTo(state.plies.length));
$('review-live-btn').addEventListener('click', () => reviewTo(state.plies.length));
$('move-log').addEventListener('click', (e) => {
  const mv = e.target.closest('.mv[data-ply]');
  if (mv && state && !boss) reviewTo(Number(mv.dataset.ply));
});
$('review-game-btn').addEventListener('click', () => {
  $('end-overlay').classList.remove('show');
  reviewTo(Math.max(0, state.plies.length - 1));
});
$('board').addEventListener('pointerdown', onBoardPointerDown);
$('board').addEventListener('pointermove', onBoardPointerMove);
$('board').addEventListener('pointerup', onBoardPointerUp);
$('board').addEventListener('pointercancel', () => endDrag());
$('voice-btn').addEventListener('click', () => setVoice(!voiceOn));
$('rematch-btn').addEventListener('click', () => rematch());
$('secret-btn').addEventListener('click', () => startGame({ secret: true }));
$('skip-btn').addEventListener('click', () => { if (skipCutscene) skipCutscene(); });
$('lobby-btn').addEventListener('click', goToLobby);

document.addEventListener('keydown', (e) => {
  if (!state) return;
  if (waitingForTap && (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape')) {
    e.preventDefault();
    waitingForTap();
    return;
  }
  if (!boss && !waitingForTap && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) && !e.target.closest('input, textarea')) {
    e.preventDefault();
    if (e.key === 'ArrowLeft') reviewStep(-1);
    else if (e.key === 'ArrowRight') reviewStep(1);
    else if (e.key === 'Home') reviewTo(0);
    else reviewTo(state.plies.length);
    return;
  }
  if (e.key === 'Escape') {
    if (boss) { bossSelected = null; bossTargets = []; if (!busy) renderBoss(); return; }
    $('promo-overlay').classList.remove('show');
    selected = null;
    targets = [];
    render();
  }
});

// Board size changes (rotating a phone, focus mode): redraw so nothing is misplaced.
window.addEventListener('resize', () => { if (boss && !busy) renderBoss(); else if (state && !busy) render(); });

loadSettings();
