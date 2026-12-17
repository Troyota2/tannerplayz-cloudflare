// tanner.js — the secret boss fight. chess.js can't represent Tanner, so this
// file has its own small rule set:
//  - Tanner has 3 lives. Each life is a fresh, randomly laid-out board with the
//    SAME army for you every time; only Tanner gets stronger (LIVES below).
//  - Hit Tanner (capture him) -> he loses a life and the board reshuffles.
//  - Lose (lone king lasered) -> retry the life you were on.
//  - Tanner's form cycles rook -> knight -> bishop, one form per Tanner turn.
//  - His other pieces are frozen (grayed out) obstacles. In life 3 they can thaw.
//  - No check in this phase. Tanner can capture your pieces by moving, never your king.
//  - Each Tanner turn: 1) fire marked squares  2) move  3) (life 3) thaw  4) maybe charge.
//  - Lasers can't hit your king unless it's your only piece (then a hit = you lose).
import { fenToBoard, sqToXY, xyToSq, allSquares, VALUES } from './board.js';

export const FORMS = ['r', 'n', 'b'];
export const PIECE_WEIGHT = 6; // a square with a hittable piece is this many times likelier to be marked

// Difficulty per life. `anger` is for the UI (eye glow / face / shake intensity).
export const LIVES = [
  { laserChance: 0.35, laserSquares: 5, frozen: 3, thawChance: 0,   anger: 1 },
  { laserChance: 0.45, laserSquares: 6, frozen: 5, thawChance: 0,   anger: 2 },
  { laserChance: 0.55, laserSquares: 7, frozen: 7, thawChance: 0.5, anger: 3 },
];
export const PLAYER_ARMY = ['k', 'q', 'r', 'b', 'n', 'p', 'p', 'p', 'p'];
const FROZEN_POOL = ['p', 'p', 'p', 'n', 'b', 'r'];

const DIRS = {
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
};
DIRS.q = [...DIRS.r, ...DIRS.b];
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];

const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];

/** Stalemate happened: start the boss fight at life 1. */
export function startBoss(botColor, rng = Math.random) {
  const state = {
    botColor,
    playerColor: botColor === 'w' ? 'b' : 'w',
    life: 1,           // 1..LIVES.length
    status: 'playing', // 'playing' | 'won' | 'lost'
  };
  layoutLife(state, rng);
  return state;
}

/** Build a boss state from a FEN (bot king -> Tanner, rest frozen).
 *  For tests and a future debug/practice mode; the real game uses layoutLife. */
export function bossFromFen(fen, botColor, life = 1) {
  const board = fenToBoard(fen);
  let tanner = null;
  for (const sq of Object.keys(board)) {
    const p = board[sq];
    if (p.color !== botColor) continue;
    if (p.type === 'k') { board[sq] = { type: 't', color: botColor }; tanner = sq; }
    else p.frozen = true;
  }
  return {
    board, tanner, botColor, playerColor: botColor === 'w' ? 'b' : 'w',
    life, status: 'playing', formIndex: 0, marked: [], cooldown: 0,
  };
}

export const lifeConfig = (state) => LIVES[state.life - 1];
export const currentForm = (state) => FORMS[state.formIndex];

/**
 * Fresh random board for the current life. Rules (re-rolled until all hold):
 *  - your army on your 3 home ranks, Tanner + frozen army on the other half
 *  - no pawns on a back rank
 *  - you can't capture Tanner on your very first move
 *  - Tanner has at least one move in rook form (he moves first)
 */
export function layoutLife(state, rng = Math.random) {
  const cfg = lifeConfig(state);
  const myRanks = state.playerColor === 'w' ? [0, 1, 2] : [5, 6, 7];
  const theirRanks = state.playerColor === 'w' ? [4, 5, 6, 7] : [0, 1, 2, 3];
  for (let attempt = 0; attempt < 1000; attempt++) {
    const board = {};
    const place = (type, color, ranks, extra = {}) => {
      const free = allSquares().filter((sq) => {
        const y = sqToXY(sq)[1];
        if (!ranks.includes(y) || board[sq]) return false;
        return !(type === 'p' && (y === 0 || y === 7));
      });
      const sq = pick(free, rng);
      board[sq] = { type, color, ...extra };
      return sq;
    };
    for (const type of PLAYER_ARMY) place(type, state.playerColor, myRanks);
    const tanner = place('t', state.botColor, theirRanks);
    for (let i = 0; i < cfg.frozen; i++) place(pick(FROZEN_POOL, rng), state.botColor, theirRanks, { frozen: true });

    Object.assign(state, { board, tanner, formIndex: 0, marked: [], cooldown: 0, status: 'playing' });
    if (playerMoves(state).some((m) => m.to === tanner)) continue;
    if (tannerMoves(state).length === 0) continue;
    return state;
  }
  throw new Error('layoutLife: could not find a fair layout');
}

function slideOrJump(board, from, form, canLand) {
  const [x, y] = sqToXY(from);
  const out = [];
  if (form === 'n') {
    for (const [dx, dy] of KNIGHT) {
      const to = xyToSq(x + dx, y + dy);
      if (to && canLand(board[to])) out.push(to);
    }
    return out;
  }
  for (const [dx, dy] of DIRS[form]) {
    for (let i = 1; i < 8; i++) {
      const to = xyToSq(x + dx * i, y + dy * i);
      if (!to) break;
      if (canLand(board[to])) out.push(to);
      if (board[to]) break;
    }
  }
  return out;
}

/** Tanner's moves in his current form. Never onto his own pieces or your king. */
export function tannerMoves(state) {
  const { board, tanner, botColor } = state;
  return slideOrJump(board, tanner, currentForm(state),
    (p) => !p || (p.color !== botColor && p.type !== 'k'));
}

/** Normal piece movement for one color: no check, no castling/en passant.
 *  Nobody may capture a king. Tanner ('t') doesn't move here. */
function pieceMoves(state, color, onlyFrom = null) {
  const { board } = state;
  const moves = [];
  for (const from of Object.keys(board)) {
    const p = board[from];
    if (p.color !== color || p.type === 't') continue;
    if (onlyFrom && !onlyFrom(p)) continue;
    const enemy = (t) => t && t.color !== color && t.type !== 'k';
    const canLand = (t) => !t || enemy(t);
    let targets = [];
    const [x, y] = sqToXY(from);
    if (p.type === 'p') {
      const dir = color === 'w' ? 1 : -1;
      const one = xyToSq(x, y + dir);
      if (one && !board[one]) {
        targets.push(one);
        const two = xyToSq(x, y + 2 * dir);
        if (y === (color === 'w' ? 1 : 6) && two && !board[two]) targets.push(two);
      }
      for (const dx of [-1, 1]) {
        const to = xyToSq(x + dx, y + dir);
        if (to && enemy(board[to])) targets.push(to);
      }
    } else if (p.type === 'k') {
      for (const [dx, dy] of DIRS.q) {
        const to = xyToSq(x + dx, y + dy);
        if (to && canLand(board[to])) targets.push(to);
      }
    } else if (p.type === 'q') {
      targets = [...slideOrJump(board, from, 'r', canLand), ...slideOrJump(board, from, 'b', canLand)];
    } else {
      targets = slideOrJump(board, from, p.type, canLand);
    }
    for (const to of targets) moves.push({ from, to, piece: p.type, captured: board[to] ? board[to].type : null });
  }
  return moves;
}

/** Your moves in the boss phase. Capturing Tanner ('t') is allowed (that's a hit). */
export const playerMoves = (state) => pieceMoves(state, state.playerColor);

/** Squares your pieces attack (used so Tanner avoids walking into captures). */
function playerAttacks(state) {
  const set = new Set(playerMoves(state).filter((m) => m.piece !== 'p').map((m) => m.to));
  // Pawns attack diagonally even when the square is empty.
  for (const sq of Object.keys(state.board)) {
    const p = state.board[sq];
    if (p.color !== state.playerColor || p.type !== 'p') continue;
    const [x, y] = sqToXY(sq);
    const dir = state.playerColor === 'w' ? 1 : -1;
    for (const dx of [-1, 1]) { const to = xyToSq(x + dx, y + dir); if (to) set.add(to); }
  }
  return set;
}

const promote = (piece, to, color) =>
  piece.type === 'p' && to[1] === (color === 'w' ? '8' : '1') ? { ...piece, type: 'q' } : piece;

/**
 * Apply your move. Mutates state.
 * @returns {{ hit: boolean, livesLeft: number }} hit = you captured Tanner this move.
 *   On a hit with lives left, the board is already reshuffled for the next life
 *   (and it's Tanner's turn). On the final hit, status becomes 'won'.
 */
export function applyPlayerMove(state, move, rng = Math.random) {
  const { board } = state;
  const piece = board[move.from];
  delete board[move.from];
  board[move.to] = promote(piece, move.to, state.playerColor);
  if (move.to !== state.tanner) return { hit: false, livesLeft: LIVES.length - state.life + 1 };

  if (state.life === LIVES.length) {
    state.status = 'won';
    return { hit: true, livesLeft: 0 };
  }
  state.life++;
  layoutLife(state, rng);
  return { hit: true, livesLeft: LIVES.length - state.life + 1 };
}

/** After a loss: same life, fresh board. */
export function retryLife(state, rng = Math.random) {
  layoutLife(state, rng);
  return state;
}

const playerPieceSquares = (state) =>
  Object.keys(state.board).filter((sq) => state.board[sq].color === state.playerColor);

function hittable(state, sq) {
  const p = state.board[sq];
  if (!p || p.color !== state.playerColor) return false;
  if (p.type !== 'k') return true;
  return playerPieceSquares(state).length === 1; // king only when it's your last piece
}

function pickLaserSquares(state, rng) {
  const pool = allSquares().filter((sq) => sq !== state.tanner);
  const chosen = [];
  while (chosen.length < lifeConfig(state).laserSquares && pool.length) {
    const weights = pool.map((sq) => (hittable(state, sq) ? PIECE_WEIGHT : 1));
    const total = weights.reduce((a, b) => a + b, 0);
    let roll = rng() * total;
    let i = 0;
    while (roll >= weights[i]) { roll -= weights[i]; i++; }
    chosen.push(pool.splice(i, 1)[0]);
  }
  return chosen;
}

function chooseTannerMove(state, moves, rng) {
  // Look at each move's resulting board: is Tanner safe there? what did he take?
  const scored = moves.map((to) => {
    const captured = state.board[to];
    const saved = { ...state.board };
    delete state.board[state.tanner];
    state.board[to] = { type: 't', color: state.botColor };
    const unsafe = playerAttacks(state).has(to);
    state.board = saved;
    const gain = captured ? VALUES[captured.type] : 0;
    return { to, score: (unsafe ? -100 : 0) + gain * 10 + rng() };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0].to;
}

/**
 * One full Tanner turn. Mutates state and returns what happened, in order,
 * so the UI can animate it:
 *   {type:'fire', squares, destroyed}  {type:'move', form, from, to, captured}
 *   {type:'stuck', form}  {type:'thaw', from, to, piece, captured}  {type:'charge', squares, forced}
 */
export function tannerTurn(state, rng = Math.random) {
  const cfg = lifeConfig(state);
  const events = [];
  let fired = false;

  // 1) Fire anything marked last turn.
  if (state.marked.length) {
    const loneKing = playerPieceSquares(state).length === 1; // decided BEFORE the blast
    const destroyed = [];
    for (const sq of state.marked) {
      const p = state.board[sq];
      if (!p || p.color !== state.playerColor) continue;
      if (p.type === 'k' && !loneKing) continue;
      destroyed.push({ square: sq, type: p.type });
      delete state.board[sq];
      if (p.type === 'k') state.status = 'lost';
    }
    events.push({ type: 'fire', squares: state.marked, destroyed });
    state.marked = [];
    state.cooldown = 1;
    fired = true;
    if (state.status === 'lost') return events;
  }

  // 2) Move in the current form (skipped if boxed in).
  const form = currentForm(state);
  const moves = tannerMoves(state);
  if (moves.length) {
    const to = chooseTannerMove(state, moves, rng);
    const captured = state.board[to] ? state.board[to].type : null;
    events.push({ type: 'move', form, from: state.tanner, to, captured });
    delete state.board[state.tanner];
    state.board[to] = { type: 't', color: state.botColor };
    state.tanner = to;
  } else {
    events.push({ type: 'stuck', form });
  }
  state.formIndex = (state.formIndex + 1) % FORMS.length;

  // 3) Life 3: sometimes one frozen piece twitches and moves. Prefers captures.
  if (cfg.thawChance && rng() < cfg.thawChance) {
    const thawMoves = pieceMoves(state, state.botColor, (p) => p.frozen);
    if (thawMoves.length) {
      const captures = thawMoves.filter((m) => m.captured);
      const m = pick(captures.length ? captures : thawMoves, rng);
      const piece = state.board[m.from];
      delete state.board[m.from];
      state.board[m.to] = promote(piece, m.to, state.botColor);
      events.push({ type: 'thaw', ...m });
    }
  }

  // 4) Charge. Forced if he couldn't move (no-softlock rule).
  let charge = false;
  if (!fired) {
    if (!moves.length) charge = true;
    else if (state.cooldown > 0) state.cooldown--;
    else charge = rng() < cfg.laserChance;
  }
  if (charge) {
    state.marked = pickLaserSquares(state, rng);
    events.push({ type: 'charge', squares: state.marked, forced: !moves.length });
  }
  return events;
}
