// chaos.js — the bot's "hallucinated" illegal moves, plus the referee.
// Chaos kinds:
//   jump         slide/pawn-push straight through pieces
//   selfCapture  take one of its own pieces
//   ghost        move a piece it already lost (it reappears)
//   summon       a brand-new piece appears from nowhere
//   kingCapture  try to take the player's king        -> referee VETOES
//   ignoreCheck  play on while its own king is in check -> referee VETOES
import { Chess } from 'chess.js';
import { fenToBoard, boardToFen, sqToXY, xyToSq, allSquares, recomputeCastling, VALUES } from './board.js';

const DIRS = {
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
};
DIRS.q = [...DIRS.r, ...DIRS.b];
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING = DIRS.q;

/** Every square a piece's movement PATTERN reaches, ignoring blockers.
 *  `jumped` = how many pieces it passed over to get there. */
export function patternTargets(board, from) {
  const piece = board[from];
  const [x, y] = sqToXY(from);
  const out = [];
  if (piece.type === 'n' || piece.type === 'k') {
    for (const [dx, dy] of piece.type === 'n' ? KNIGHT : KING) {
      const to = xyToSq(x + dx, y + dy);
      if (to) out.push({ to, jumped: 0, pawnCapture: false });
    }
  } else if (piece.type === 'p') {
    const dir = piece.color === 'w' ? 1 : -1;
    const startRank = piece.color === 'w' ? 1 : 6;
    const one = xyToSq(x, y + dir);
    if (one) out.push({ to: one, jumped: 0, pawnCapture: false });
    if (y === startRank) {
      out.push({ to: xyToSq(x, y + 2 * dir), jumped: board[one] ? 1 : 0, pawnCapture: false });
    }
    for (const dx of [-1, 1]) {
      const to = xyToSq(x + dx, y + dir);
      if (to) out.push({ to, jumped: 0, pawnCapture: true });
    }
  } else {
    for (const [dx, dy] of DIRS[piece.type]) {
      let jumped = 0;
      for (let i = 1; i < 8; i++) {
        const to = xyToSq(x + dx * i, y + dy * i);
        if (!to) break;
        out.push({ to, jumped, pawnCapture: false });
        if (board[to]) jumped++;
      }
    }
  }
  return out;
}

const opp = (c) => (c === 'w' ? 'b' : 'w');
const isBackRank = (sq) => sq[1] === '1' || sq[1] === '8';

/** Every chaos move available right now, grouped by kind. */
export function generateChaosMoves(fen, botColor, capturedBotPieces = []) {
  const board = fenToBoard(fen);
  const chess = new Chess(fen, { skipValidation: true });
  const inCheck = chess.isCheck();
  const legal = new Set(chess.moves({ verbose: true }).map((m) => m.from + m.to));
  const kinds = { jump: [], selfCapture: [], ghost: [], summon: [], kingCapture: [], ignoreCheck: [] };

  for (const from of Object.keys(board)) {
    const piece = board[from];
    if (piece.color !== botColor) continue;
    for (const t of patternTargets(board, from)) {
      const target = board[t.to];
      // Pawns: pushes must land on empty squares, diagonals must capture.
      if (piece.type === 'p') {
        if (!t.pawnCapture && target) continue;
        if (t.pawnCapture && !target) continue;
      }
      const base = { from, to: t.to, piece: piece.type };
      if (target && target.color !== botColor && target.type === 'k') {
        kinds.kingCapture.push({ ...base, kind: 'kingCapture', captured: 'k' });
      } else if (target && target.color === botColor) {
        if (target.type !== 'k') kinds.selfCapture.push({ ...base, kind: 'selfCapture', captured: target.type });
      } else if (t.jumped > 0) {
        kinds.jump.push({ ...base, kind: 'jump', captured: target ? target.type : null });
      } else if (inCheck && !legal.has(from + t.to)) {
        kinds.ignoreCheck.push({ ...base, kind: 'ignoreCheck', captured: target ? target.type : null });
      }
    }
  }

  // Landing squares for pieces that appear from nowhere: empty, or a player piece that isn't the king.
  const landing = allSquares().filter((sq) => !board[sq] || (board[sq].color !== botColor && board[sq].type !== 'k'));
  const appear = (type, kind) => {
    for (const to of landing) {
      if (type === 'p' && isBackRank(to)) continue;
      kinds[kind].push({ kind, from: null, to, piece: type, captured: board[to] ? board[to].type : null });
    }
  };
  for (const type of new Set(capturedBotPieces)) appear(type, 'ghost');
  for (const type of ['p', 'n', 'b', 'r', 'q']) appear(type, 'summon');

  return { kinds, inCheck };
}

// How likely each chaos kind is, when it's available.
const KIND_WEIGHTS = { jump: 25, selfCapture: 15, ghost: 20, summon: 15, kingCapture: 10, ignoreCheck: 25 };
// Summons are mostly small stuff; a summoned queen should be a rare event.
const SUMMON_WEIGHTS = { p: 40, n: 25, b: 20, r: 10, q: 5 };

function weightedPick(items, weightOf, rng) {
  const total = items.reduce((s, it) => s + weightOf(it), 0);
  let roll = rng() * total;
  for (const it of items) {
    roll -= weightOf(it);
    if (roll < 0) return it;
  }
  return items[items.length - 1];
}

/** Choose one chaos move (or null if somehow none exist). */
export function pickChaosMove(fen, botColor, capturedBotPieces = [], rng = Math.random) {
  const { kinds } = generateChaosMoves(fen, botColor, capturedBotPieces);
  const available = Object.keys(kinds).filter((k) => kinds[k].length > 0);
  if (available.length === 0) return null;
  const kind = weightedPick(available, (k) => KIND_WEIGHTS[k], rng);
  if (kind === 'summon') {
    const type = weightedPick(['p', 'n', 'b', 'r', 'q'], (t) => SUMMON_WEIGHTS[t], rng);
    const options = kinds.summon.filter((m) => m.piece === type);
    if (options.length) return options[Math.floor(rng() * options.length)];
  }
  const list = kinds[kind];
  return list[Math.floor(rng() * list.length)];
}

/** Put a chaos move on the board. Returns the new FEN (player to move). */
export function applyChaosMove(fen, move, botColor) {
  const [, , castling, , , fullmove] = fen.split(' ');
  const board = fenToBoard(fen);
  let type = move.piece;
  // A pawn that lands on the last rank becomes a queen, illegal or not.
  if (type === 'p' && isBackRank(move.to)) type = 'q';
  if (move.from) delete board[move.from];
  board[move.to] = { type, color: botColor };
  const nextFull = botColor === 'b' ? Number(fullmove) + 1 : Number(fullmove);
  return boardToFen(board, opp(botColor), recomputeCastling(board, castling), '-', 0, nextFull);
}

export const GRACE_MOVES = 8;    // bot's first 8 moves...
export const GRACE_MAX_GAIN = 3; // ...can't gain more than 3 points of material from chaos

/** How many points of material a chaos move nets the bot. */
export function chaosMaterialGain(move) {
  let gain = 0;
  if (move.kind === 'selfCapture') gain -= VALUES[move.captured];
  else if (move.captured) gain += VALUES[move.captured];
  if (!move.from) gain += VALUES[move.piece]; // ghost/summon: a free piece
  if (move.piece === 'p' && isBackRank(move.to)) gain += VALUES.q - VALUES.p; // instant promotion
  return gain;
}

/**
 * The referee. Vetoes a chaos move if it captures the player's king,
 * or if it leaves the bot's own king in check (covers "ignoring check"
 * and self-captures that expose the king).
 * Also vetoes any chaos move that checkmates the player, and (during the
 * grace period) any chaos move worth more than GRACE_MAX_GAIN points.
 * @returns {{ ok: boolean, reason: null|'kingCapture'|'tooEarly'|'ignoredCheck'|'illegalMate', fen: string|null }}
 */
export function referee(fen, move, botColor) {
  if (move.kind === 'kingCapture' || move.captured === 'k') {
    return { ok: false, reason: 'kingCapture', fen: null };
  }
  // Grace period: early on, the bot can't cheat its way into a big material lead.
  const botMoveNumber = Number(fen.split(' ')[5]);
  if (botMoveNumber <= GRACE_MOVES && chaosMaterialGain(move) > GRACE_MAX_GAIN) {
    return { ok: false, reason: 'tooEarly', fen: null };
  }
  const after = applyChaosMove(fen, move, botColor);
  const board = fenToBoard(after);
  const kingSq = Object.keys(board).find((sq) => board[sq].type === 'k' && board[sq].color === botColor);
  const chess = new Chess(after, { skipValidation: true });
  if (kingSq && chess.isAttacked(kingSq, opp(botColor))) {
    return { ok: false, reason: 'ignoredCheck', fen: null };
  }
  // An illegal move doesn't get to win the game.
  if (chess.isCheckmate()) {
    return { ok: false, reason: 'illegalMate', fen: null };
  }
  return { ok: true, reason: null, fen: after };
}
