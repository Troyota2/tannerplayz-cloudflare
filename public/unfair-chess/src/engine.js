// engine.js — the bot's "real" moves: a small negamax + alpha-beta search
// on top of chess.js, with material + piece-square evaluation.
// Casual strength on purpose: depth 1-3, plus a little randomness among
// moves that score about the same, so it doesn't play the same game twice.
import { Chess } from 'chess.js';

const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const MATE = 100000;

// Piece-square tables from White's point of view, rank 8 on the first row.
// (Simplified Evaluation Function values.)
const PST = {
  p: [
     0,  0,  0,  0,  0,  0,  0,  0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
     5,  5, 10, 25, 25, 10,  5,  5,
     0,  0,  0, 20, 20,  0,  0,  0,
     5, -5,-10,  0,  0,-10, -5,  5,
     5, 10, 10,-20,-20, 10, 10,  5,
     0,  0,  0,  0,  0,  0,  0,  0],
  n: [
   -50,-40,-30,-30,-30,-30,-40,-50,
   -40,-20,  0,  0,  0,  0,-20,-40,
   -30,  0, 10, 15, 15, 10,  0,-30,
   -30,  5, 15, 20, 20, 15,  5,-30,
   -30,  0, 15, 20, 20, 15,  0,-30,
   -30,  5, 10, 15, 15, 10,  5,-30,
   -40,-20,  0,  5,  5,  0,-20,-40,
   -50,-40,-30,-30,-30,-30,-40,-50],
  b: [
   -20,-10,-10,-10,-10,-10,-10,-20,
   -10,  0,  0,  0,  0,  0,  0,-10,
   -10,  0,  5, 10, 10,  5,  0,-10,
   -10,  5,  5, 10, 10,  5,  5,-10,
   -10,  0, 10, 10, 10, 10,  0,-10,
   -10, 10, 10, 10, 10, 10, 10,-10,
   -10,  5,  0,  0,  0,  0,  5,-10,
   -20,-10,-10,-10,-10,-10,-10,-20],
  r: [
     0,  0,  0,  0,  0,  0,  0,  0,
     5, 10, 10, 10, 10, 10, 10,  5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
     0,  0,  0,  5,  5,  0,  0,  0],
  q: [
   -20,-10,-10, -5, -5,-10,-10,-20,
   -10,  0,  0,  0,  0,  0,  0,-10,
   -10,  0,  5,  5,  5,  5,  0,-10,
    -5,  0,  5,  5,  5,  5,  0, -5,
     0,  0,  5,  5,  5,  5,  0, -5,
   -10,  5,  5,  5,  5,  5,  0,-10,
   -10,  0,  5,  0,  0,  0,  0,-10,
   -20,-10,-10, -5, -5,-10,-10,-20],
  k: [
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -20,-30,-30,-40,-40,-30,-30,-20,
   -10,-20,-20,-20,-20,-20,-20,-10,
    20, 20,  0,  0,  0,  0, 20, 20,
    20, 30, 10,  0,  0, 10, 30, 20],
};

// Score from White's point of view (positive = good for White).
// Reads chess.js's internal 0x88 board directly (128 slots, a8 = 0, h1 = 119;
// slots where (i & 0x88) != 0 are off the board). Much faster than chess.board(),
// which builds a fresh 8x8 array of objects every call.
export function evaluate(chess) {
  let score = 0;
  const board = chess._board;
  for (let i = 0; i < 120; i++) {
    if (i & 0x88) { i += 7; continue; } // jump to the next rank
    const p = board[i];
    if (!p) continue;
    const r = i >> 4; // 0 = rank 8
    const c = i & 7;
    const idx = p.color === 'w' ? r * 8 + c : (7 - r) * 8 + c;
    const v = PIECE_VALUE[p.type] + PST[p.type][idx];
    score += p.color === 'w' ? v : -v;
  }
  return score;
}

// Captures of big pieces first = much better alpha-beta pruning.
function orderMoves(moves) {
  return moves.sort((a, b) => {
    const sa = a.captured ? 10 * PIECE_VALUE[a.captured] - PIECE_VALUE[a.piece] : -1e6;
    const sb = b.captured ? 10 * PIECE_VALUE[b.captured] - PIECE_VALUE[b.piece] : -1e6;
    return sb - sa;
  });
}

// NOTE: inside the search we use chess.js's internal _moves/_makeMove/_undoMove.
// The public moves({verbose:true}) builds SAN for every move, which regenerates
// the whole move list per move and made depth 3 take ~5 seconds. These internals
// are stable in the pinned chess.js 1.4.0 (see package.json) — re-run the tests
// if you ever upgrade chess.js.
function negamax(chess, depth, alpha, beta, ply, stats) {
  stats.nodes++;
  if (depth === 0) {
    if (stats.quiesce) return quiesce(chess, alpha, beta, ply, 0, stats);
    // Only pay for move generation at a leaf when in check, to spot checkmate.
    if (chess.isCheck() && chess._moves({ legal: true }).length === 0) return -MATE + ply;
    const s = evaluate(chess);
    return chess.turn() === 'w' ? s : -s;
  }
  const moves = chess._moves({ legal: true });
  if (moves.length === 0) {
    return chess.isCheck() ? -MATE + ply : 0; // checkmated, or stalemate
  }
  let best = -Infinity;
  for (const m of orderMoves(moves)) {
    chess._makeMove(m);
    const score = -negamax(chess, depth - 1, -beta, -alpha, ply + 1, stats);
    chess._undoMove();
    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }
  return best;
}

// Quiescence search: at the end of the normal search, keep playing out CAPTURES
// (and promotions) until the position is quiet, so the bot doesn't stop looking in
// the middle of a trade. Without it, "I take your pawn" looks great even when the
// pawn is defended. "Stand pat" = the side to move may also just stop capturing.
const QUIESCE_MAX = 4; // max extra plies of captures, so wild positions stay fast

const DELTA = 200;      // a capture must be able to get within 2 pawns of alpha to be worth searching

function quiesce(chess, alpha, beta, ply, qdepth, stats) {
  stats.nodes++;
  let moves;
  if (qdepth === 0 && chess.isCheck()) {
    // In check you can't "stand pat": look at every way out (or it's mate).
    // Only on the first extra ply; deeper down this explodes and barely helps.
    moves = chess._moves({ legal: true });
    if (moves.length === 0) return -MATE + ply;
  } else {
    const s = evaluate(chess);
    const standPat = chess.turn() === 'w' ? s : -s;
    if (standPat >= beta || qdepth >= QUIESCE_MAX) return standPat;
    if (standPat > alpha) alpha = standPat;
    // Delta pruning: skip captures that can't win back enough even if they're free.
    // legal:false = skip chess.js's slow legality check for every move; we check
    // only the captures we actually try (below).
    moves = chess._moves({ legal: false }).filter((m) =>
      m.promotion || (m.captured && standPat + PIECE_VALUE[m.captured] + DELTA > alpha));
  }
  const us = chess.turn();
  for (const m of orderMoves(moves)) {
    chess._makeMove(m);
    if (chess._isKingAttacked(us)) { chess._undoMove(); continue; } // illegal: left own king in check
    const score = -quiesce(chess, -beta, -alpha, ply + 1, qdepth + 1, stats);
    chess._undoMove();
    if (score >= beta) return score;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

/**
 * Pick the bot's real move.
 * @param {string} fen
 * @param {object} opts depth (1-3), margin (centipawns of "close enough"),
 *                      quiesce (true = play out captures at the end), rng
 * @returns {{ move: object|null, score: number, nodes: number }}
 */
export function findBestMove(fen, { depth = 2, margin = 25, quiesce = false, rng = Math.random } = {}) {
  const chess = new Chess(fen, { skipValidation: true });
  const moves = orderMoves(chess.moves({ verbose: true }));
  if (moves.length === 0) return { move: null, score: 0, nodes: 0 };

  const stats = { nodes: 0, quiesce };
  const scored = [];
  let bestScore = -Infinity;
  for (const m of moves) {
    chess.move({ from: m.from, to: m.to, promotion: m.promotion });
    // Search with a window just below the best so far, so moves within `margin`
    // still get an exact score (needed for the random pick below).
    const alpha = bestScore === -Infinity ? -Infinity : bestScore - margin - 1;
    const score = -negamax(chess, depth - 1, -Infinity, -alpha, 1, stats);
    chess.undo();
    scored.push({ m, score });
    if (score > bestScore) bestScore = score;
  }
  const near = scored.filter((s) => s.score >= bestScore - margin);
  const pick = near[Math.floor(rng() * near.length)];
  return { move: pick.m, score: pick.score, nodes: stats.nodes };
}
