// match.js — one normal (pre-boss) game: whose turn it is, applying moves,
// tracking captures, and deciding when the game ends.
// No DOM in here, so the whole game loop can be tested in Node.
//
// End rules:
//   you checkmate the bot      -> 'won'
//   you stalemate the bot      -> 'boss'  (its king becomes Tanner)
//   the bot checkmates you     -> 'lost'  (chaos can't do this: the referee vetoes it)
//   the bot stalemates you     -> 'draw'  (chaos CAN do this; it saves you from a lost spot)
//   threefold repetition, 50-move rule, insufficient material -> 'draw'
import { Chess } from 'chess.js';
import { botTurn, LEVELS } from './bot.js';

const opp = (c) => (c === 'w' ? 'b' : 'w');

// Repetition key: board + side to move + castling + en passant (not the move counters).
const posKey = (fen) => fen.split(' ').slice(0, 4).join(' ');

/**
 * @param {object} opts
 *   level        key of LEVELS ('confused' | 'overconfident' | 'hallucination')
 *   playerColor  'w' | 'b'
 *   fen          optional start position (Boss Rush presets, tests)
 */
export function createMatch({ level = 'confused', playerColor = 'w', fen } = {}) {
  const start = fen || new Chess().fen();
  const state = {
    level,
    playerColor,
    botColor: opp(playerColor),
    fen: start,
    status: 'playing', // 'playing' | 'won' | 'lost' | 'draw' | 'boss'
    reason: null,      // why it ended: 'checkmate' | 'stalemate' | 'repetition' | 'fiftyMove' | 'material'
    playerTook: [],    // bot pieces you captured
    botTook: [],       // your pieces the bot captured (real or chaos)
    botPool: [],       // bot pieces off the board that it can "ghost" back
    log: [],           // { by: 'player'|'bot', text, kind, vetoed? }
    lastMove: null,    // { from, to, by, chaos } for highlighting
    positions: new Map(),
  };
  countPosition(state);
  // If the bot is White, it moves first: the UI calls botMove() right away.
  return state;
}

export const isPlayerTurn = (state) =>
  state.status === 'playing' && state.fen.split(' ')[1] === state.playerColor;

/** Your legal moves from one square (verbose chess.js moves). */
export function movesFrom(state, square) {
  if (!isPlayerTurn(state)) return [];
  const chess = new Chess(state.fen, { skipValidation: true });
  return chess.moves({ square, verbose: true });
}

/** Squares that hold one of your pieces with at least one legal move. */
export function movablePieces(state) {
  if (!isPlayerTurn(state)) return new Set();
  const chess = new Chess(state.fen, { skipValidation: true });
  return new Set(chess.moves({ verbose: true }).map((m) => m.from));
}

/**
 * Play your move. `move` = { from, to, promotion? }.
 * @returns the chess.js move object, or null if it was illegal.
 */
export function playerMove(state, move) {
  if (!isPlayerTurn(state)) return null;
  const chess = new Chess(state.fen, { skipValidation: true });
  let played;
  try {
    played = chess.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
  } catch {
    return null; // chess.js 1.x throws on illegal moves
  }
  if (played.captured) {
    state.playerTook.push(played.captured);
    state.botPool.push(played.captured);
  }
  state.fen = chess.fen();
  state.lastMove = { from: played.from, to: played.to, by: 'player', chaos: false };
  state.log.push({ by: 'player', text: played.san, kind: 'real' });
  countPosition(state);
  checkEnd(state, chess);
  return played;
}

/**
 * The bot's whole turn. Returns what happened so the UI can react:
 *   { events, move, chaos, vetoes }  (move = what actually landed on the board)
 */
export function botMove(state, rng = Math.random) {
  if (state.status !== 'playing' || state.fen.split(' ')[1] !== state.botColor) return null;
  const before = state.fen;
  const result = botTurn(before, state.level, state.botPool, rng);
  state.botPool = result.captured;

  const vetoes = result.events.filter((e) => e.type === 'veto');
  for (const v of vetoes) {
    state.log.push({ by: 'bot', text: chaosText(v.move), kind: v.move.kind, vetoed: v.reason });
  }

  const landed = result.events.find((e) => e.type === 'chaos' || e.type === 'real');
  if (!landed) return { events: result.events, move: null, chaos: false, vetoes }; // can't happen: checkEnd caught it

  const m = landed.move;
  const chaos = landed.type === 'chaos';
  // What the bot took from YOU (a self-capture takes its own piece).
  if (m.captured && !(chaos && m.kind === 'selfCapture')) state.botTook.push(m.captured);

  state.fen = result.fen;
  state.lastMove = { from: m.from, to: m.to, by: 'bot', chaos };
  state.log.push(chaos
    ? { by: 'bot', text: chaosText(m), kind: m.kind }
    : { by: 'bot', text: m.san, kind: 'real' });
  countPosition(state);
  checkEnd(state, new Chess(state.fen, { skipValidation: true }));
  return { events: result.events, move: m, chaos, vetoes };
}

/** Short notation for a chaos move, e.g. "Q@b3", "Bxc4 (own piece)", "Rd1-d8". */
export function chaosText(m) {
  const P = m.piece.toUpperCase();
  const pieceLetter = m.piece === 'p' ? '' : P;
  switch (m.kind) {
    case 'summon':
    case 'ghost':
      return `${P}@${m.to}`;
    case 'selfCapture':
      return `${pieceLetter}${m.from}x${m.to}`;
    default: // jump, kingCapture, ignoreCheck
      return `${pieceLetter}${m.from}${m.captured ? 'x' : '-'}${m.to}`;
  }
}

function countPosition(state) {
  const key = posKey(state.fen);
  state.positions.set(key, (state.positions.get(key) || 0) + 1);
}

/** After any move: did the game just end? `chess` is loaded with the new position. */
function checkEnd(state, chess) {
  const toMove = chess.turn();
  const end = (status, reason) => { state.status = status; state.reason = reason; };
  if (chess.isCheckmate()) return end(toMove === state.botColor ? 'won' : 'lost', 'checkmate');
  if (chess.isStalemate()) return end(toMove === state.botColor ? 'boss' : 'draw', 'stalemate');
  if (state.positions.get(posKey(state.fen)) >= 3) return end('draw', 'repetition');
  if (Number(state.fen.split(' ')[4]) >= 100) return end('draw', 'fiftyMove');
  if (chess.isInsufficientMaterial()) return end('draw', 'material');
}

export { LEVELS };
