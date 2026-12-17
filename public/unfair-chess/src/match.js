// match.js — one normal (pre-boss) game: turns, the bot's memory, captures,
// what everybody says, and when the game ends. No DOM, so it's all testable in Node.
//
// Every move is saved as a "ply" in state.plies:
//   { by: 'player'|'bot', san, kind, fenBefore, fenAfter, steps, speech, note, accusation, veto, phantomTook }
//     kind   'real' or a hallucination kind (see hallucinate.js)
//     steps  animation plan (same format as hallucinate.js plans)
//     speech what the bot said (or null), note = what the referee said (or null)
//     veto   { san, kind, steps, reason, speech, note } if a hallucination was blocked first
// The UI animates the steps and shows speech/note; the review feature can replay them.
//
// End rules:
//   you checkmate the bot      -> 'won'  (the bot denies it, of course)
//   you stalemate the bot      -> 'boss' (its king becomes Tanner)
//   the bot checkmates you     -> 'lost' (only with a real move; hallucinated mates get vetoed)
//   the bot stalemates you     -> 'draw'
//   threefold repetition, 50-move rule, insufficient material -> 'draw'
import { Chess } from 'chess.js';
import { botTurn, LEVELS } from './bot.js';
import { NAMES, materialFor, applyPlan } from './hallucinate.js';
import { fenToBoard } from './board.js';
import { botLine, refLine, vetoNote, rageLine, begLine } from './lines.js';

const opp = (c) => (c === 'w' ? 'b' : 'w');
const posKey = (fen) => fen.split(' ').slice(0, 4).join(' '); // board + turn + castling + en passant
const TRAIL_LENGTH = 3; // how many of its own recent moves the bot might "forget"

/** The moves from `fen` that checkmate or stalemate the side to move (for stalemate mode). */
export function endingMoves(fen) {
  const chess = new Chess(fen, { skipValidation: true });
  const out = { mates: [], stalemates: [] };
  for (const m of chess.moves({ verbose: true })) {
    chess.move(m);
    if (chess.isCheckmate()) out.mates.push(m);
    else if (chess.isStalemate()) out.stalemates.push(m);
    chess.undo();
  }
  return out;
}

/**
 * @param {object} opts
 *   mode  'normal' | 'stalemate'. Stalemate mode starts one move from the end: the bot
 *         begs you to checkmate it, and ONLY the mate(s) and the stalemate(s) are allowed.
 */
export function createMatch({ level = 'confused', playerColor = 'w', fen, mode = 'normal' } = {}) {
  const start = fen || new Chess().fen();
  const state = {
    mode,
    level,
    playerColor,
    botColor: opp(playerColor),
    startFen: start,
    fen: start,
    status: 'playing', // 'playing' | 'won' | 'lost' | 'draw' | 'boss' | 'resigned'
    reason: null,      // 'checkmate' | 'stalemate' | 'repetition' | 'fiftyMove' | 'material'
    plies: [],
    playerTook: [],    // bot pieces you captured
    botTook: [],       // your pieces the bot really captured
    phantomTook: [],   // your pieces the bot only THINKS it captured
    lastMove: null,    // { from, to, by, hallucinated } for highlighting
    positions: new Map(),
    // The bot's memory, which drifts from reality:
    memory: {
      deadYours: [],   // your pieces it thinks it captured: { sq (where it really is now), type, claimSq }
      botTrail: [],    // its recent moves { from, to, type }, newest last
      lastPlayer: null,
      budget: LEVELS[level].budget, // SECRET cheat budget (see bot.js)
    },
    speech: null,      // latest bot line
    note: null,        // latest referee note
  };
  countPosition(state);
  state.speech = botLine(level, 'start');
  if (mode === 'stalemate') {
    const { mates, stalemates } = endingMoves(start);
    state.allowed = new Set([...mates, ...stalemates].map((m) => m.from + m.to));
    state.mateMove = (mates.find((m) => m.piece === 'q') || mates[0]).san;
    state.speech = begLine('start', { mate: state.mateMove });
  }
  return state;
}

export const isPlayerTurn = (state) =>
  state.status === 'playing' && state.fen.split(' ')[1] === state.playerColor;

// In stalemate mode only the allowed endings count as moves.
const allowedOnly = (state, moves) => (state.allowed ? moves.filter((m) => state.allowed.has(m.from + m.to)) : moves);

export function movesFrom(state, square) {
  if (!isPlayerTurn(state)) return [];
  return allowedOnly(state, new Chess(state.fen, { skipValidation: true }).moves({ square, verbose: true }));
}

export function movablePieces(state) {
  if (!isPlayerTurn(state)) return new Set();
  return new Set(allowedOnly(state, new Chess(state.fen, { skipValidation: true }).moves({ verbose: true })).map((m) => m.from));
}

/** Animation steps for a real chess.js move (castling moves the rook too; en passant removes the pawn). */
export function realSteps(m) {
  const steps = [{ type: 'move', from: m.from, to: m.to, piece: { type: m.piece, color: m.color }, ...(m.promotion ? { promoteTo: m.promotion } : {}) }];
  if (m.flags.includes('k') || m.flags.includes('q')) {
    const rank = m.from[1];
    const [rf, rt] = m.flags.includes('k') ? ['h' + rank, 'f' + rank] : ['a' + rank, 'd' + rank];
    steps.push({ type: 'move', from: rf, to: rt, piece: { type: 'r', color: m.color } });
  }
  if (m.flags.includes('e')) steps.unshift({ type: 'remove', sq: m.to[0] + m.from[1] });
  return steps;
}

/**
 * Undo animation for a move: the steps that turn `fenAfter` back into `fenBefore`, so
 * stepping BACKWARD through the move list animates too. Walks the original steps in
 * reverse: a move slides back (and whatever it captured reappears), a ghost move just
 * fades out (its start square kept its real piece), an appear fades out, a remove fades back in.
 */
export function reverseSteps(fenBefore, steps) {
  // The board before each original step, so we know what was captured / removed.
  const boards = [];
  let b = fenToBoard(fenBefore);
  for (const st of steps) {
    boards.push(b);
    b = applyPlan(b, [st]);
  }
  const out = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const st = steps[i];
    const before = boards[i];
    if (st.type === 'move') {
      const piece = st.piece || before[st.from];
      if (st.ghost) out.push({ type: 'remove', sq: st.to });
      else out.push({ type: 'move', from: st.to, to: st.from, piece });
      if (before[st.to]) out.push({ type: 'appear', sq: st.to, piece: before[st.to] });
    } else if (st.type === 'appear') {
      out.push({ type: 'remove', sq: st.sq });
      if (before[st.sq]) out.push({ type: 'appear', sq: st.sq, piece: before[st.sq] });
    } else if (st.type === 'remove') {
      if (before[st.sq]) out.push({ type: 'appear', sq: st.sq, piece: before[st.sq] });
    }
  }
  return out;
}

/** Material lead from the bot's side -> its mood. */
function mood(state, fen) {
  const lead = materialFor(fenToBoard(fen), state.botColor);
  return lead >= 3 ? 'ahead' : lead <= -3 ? 'behind' : 'even';
}

/** Play your move: { from, to, promotion? }. Returns the ply, or null if illegal. */
export function playerMove(state, move, rng = Math.random) {
  if (!isPlayerTurn(state)) return null;
  if (state.allowed && !state.allowed.has(move.from + move.to)) return null;
  const fenBefore = state.fen;
  const chess = new Chess(fenBefore, { skipValidation: true });
  let m;
  try {
    m = chess.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
  } catch {
    return null; // chess.js 1.x throws on illegal moves
  }
  if (m.captured) state.playerTook.push(m.captured);
  state.fen = chess.fen();
  state.lastMove = { from: m.from, to: m.to, by: 'player', hallucinated: false };

  const ply = { by: 'player', san: m.san, kind: 'real', fenBefore, fenAfter: state.fen, steps: realSteps(m), speech: null, note: null, accusation: null };
  const mem = state.memory;
  const level = LEVELS[state.level];
  const prevPlayer = [...state.plies].reverse().find((p) => p.by === 'player');

  // Your capture removes that piece from the bot's "recently moved" memory.
  mem.botTrail = mem.botTrail.filter((t) => t.to !== m.to);

  // Its memory vs. your move: does your move look illegal on the board it remembers?
  const dead = mem.deadYours.find((d) => d.sq === m.from);
  if (dead) {
    mem.deadYours = mem.deadYours.filter((d) => d !== dead);
    const vars = { piece: NAMES[m.piece], sq: dead.claimSq, from: m.from, to: m.to };
    ply.accusation = 'resurrected';
    ply.speech = botLine(state.level, 'accuse.resurrected', vars, rng);
    ply.note = refLine('accuse.resurrected', vars, rng);
  } else if (prevPlayer && prevPlayer.to === m.from && prevPlayer.from && rng() < level.accuse) {
    const vars = { piece: NAMES[m.piece], old: prevPlayer.from, from: m.from, to: m.to };
    ply.accusation = 'stale';
    ply.speech = botLine(state.level, 'accuse.stale', vars, rng);
    ply.note = refLine('accuse.stale', vars, rng);
  }
  // Tracked "dead" pieces that you just moved... are handled above; others keep their square.
  ply.from = m.from;
  ply.to = m.to;

  mem.lastPlayer = { from: m.from, to: m.to, piece: m.piece, captured: m.captured || null, fenBefore };
  countPosition(state);
  checkEnd(state, chess);

  if (state.status === 'won' && state.mode === 'stalemate') {
    // You did exactly what it begged for. It's thrilled. (That's not the secret ending.)
    ply.speech = begLine('happy', { mate: m.san });
  } else if (state.status === 'won') {
    // It will never admit you checkmated it.
    const vars = { piece: NAMES[m.piece], to: m.to, from: m.from };
    ply.accusation = 'mateDenial';
    ply.speech = botLine(state.level, 'mateDenial', vars, rng);
    ply.note = refLine('mateDenial', vars, rng);
  } else if (!ply.speech) {
    const vars = { target: m.captured ? NAMES[m.captured] : '' };
    if (m.captured && rng() < 0.6) ply.speech = botLine(state.level, 'playerCaptures.' + mood(state, state.fen), vars, rng);
    else if (m.san.includes('+')) ply.speech = botLine(state.level, 'inCheck', vars, rng);
  }
  if (state.status === 'boss') {
    // You had it beaten and stalemated it instead. It is NOT happy. Find a mate-in-1 you skipped.
    const mates = new Chess(fenBefore, { skipValidation: true }).moves({ verbose: true })
      .filter((x) => x.san.endsWith('#'));
    const mate = mates.length ? (mates.find((x) => x.piece === 'q') || mates[0]).san : null;
    ply.skippedMate = mate;
    ply.speech = rageLine({ mate, san: m.san, tookQueen: m.captured === 'q' }, rng);
  }
  else if (state.status === 'draw') ply.speech = botLine(state.level, 'draw', {}, rng);

  state.plies.push(ply);
  if (ply.speech) state.speech = ply.speech;
  state.note = ply.note;
  return ply;
}

/** The bot's whole turn. Returns the ply (see top of file). */
export function botMove(state, rng = Math.random) {
  if (state.status !== 'playing' || state.fen.split(' ')[1] !== state.botColor) return null;
  const fenBefore = state.fen;
  const mem = state.memory;
  const { fen, events } = botTurn({ fen: fenBefore, lastPlayer: mem.lastPlayer, botTrail: mem.botTrail, budget: mem.budget }, state.level, rng);

  const ply = { by: 'bot', fenBefore, fenAfter: fen, speech: null, note: null, veto: null, phantomTook: null };
  const vetoEv = events.find((e) => e.type === 'veto');
  if (vetoEv) {
    const c = vetoEv.cand;
    const vars = { ...c.vars, san: c.san };
    ply.veto = {
      san: c.san, kind: c.kind, steps: c.steps, reason: vetoEv.reason, from: c.from, to: c.to,
      speech: botLine(state.level, 'veto.' + vetoEv.reason, vars, rng),
      note: vetoNote(c.kind, vetoEv.reason, vars, rng),
    };
  }

  const hall = events.find((e) => e.type === 'hallucination');
  const real = events.find((e) => e.type === 'real');
  if (!hall && !real) return null; // can't happen: checkEnd caught mate/stalemate

  const before = fenToBoard(fenBefore);
  const after = fenToBoard(fen);
  // What it REALLY took from you: count your pieces before vs. after (phantoms net out to zero).
  for (const t of ['q', 'r', 'b', 'n', 'p']) {
    const count = (b) => Object.values(b).filter((p) => p.color === state.playerColor && p.type === t).length;
    for (let i = count(after); i < count(before); i++) state.botTook.push(t);
  }

  if (hall) {
    const c = hall.cand;
    // Real checks are vetoed, so a "+" here means it only THINKS it's check.
    const plus = c.fakeCheck ? '+' : '';
    Object.assign(ply, { san: c.san + plus, kind: c.kind, steps: c.steps, from: c.from, to: c.to, aimed: !!c.aimed, fakeCheck: !!c.fakeCheck });
    const vars = { ...c.vars, san: c.san + plus, piece: NAMES[c.claimed], target: c.target ? NAMES[c.target] : '', fake: c.vars.fake, file: c.to[0] };
    ply.speech = botLine(state.level, c.fakeCheck ? 'fakeCheck' : 'hallucinate.' + c.kind, vars, rng);
    ply.note = refLine(c.kind, c.vars, rng) + (c.fakeCheck ? ' ' + refLine('fakeCheck', c.vars, rng) : '');
    // Secret budget: gains use it up, losses earn it back (never above the level's cap).
    mem.budget = Math.min(LEVELS[state.level].budget, mem.budget - (hall.gain || 0));
    if (c.kind === 'phantomCapture') {
      ply.phantomTook = c.phantomTook;
      state.phantomTook.push(c.phantomTook);
      mem.deadYours.push({ sq: c.vars.real, type: c.phantomTook, claimSq: c.to });
    }
    // Remember non-ghost relocations so it can "forget" them later.
    const mv = c.steps.find((s) => s.type === 'move' && !s.ghost && s.piece.type !== 'k');
    if (mv) remember(mem, mv.from, mv.to, mv.piece.type);
    state.lastMove = { from: c.from, to: c.to, by: 'bot', hallucinated: true };
  } else {
    const m = real.move;
    Object.assign(ply, { san: m.san, kind: 'real', steps: realSteps(m), from: m.from, to: m.to });
    const vars = { san: m.san, target: m.captured ? NAMES[m.captured] : '' };
    if (ply.veto) ply.speech = botLine(state.level, 'afterVeto', vars, rng);
    else if (m.san.includes('+')) ply.speech = botLine(state.level, 'check', vars, rng);
    else if (m.captured) ply.speech = botLine(state.level, 'capture', vars, rng);
    else if (rng() < 0.35) ply.speech = botLine(state.level, 'real.' + mood(state, fen), vars, rng);
    if (m.piece !== 'k') remember(mem, m.from, m.to, m.piece);
    state.lastMove = { from: m.from, to: m.to, by: 'bot', hallucinated: false };
  }

  // Anything it captured stops being a "dead piece" in its memory.
  mem.deadYours = mem.deadYours.filter((d) => {
    const p = after[d.sq];
    return p && p.color === state.playerColor && p.type === d.type;
  });

  state.fen = fen;
  countPosition(state);
  checkEnd(state, new Chess(fen, { skipValidation: true }));
  if (state.status === 'lost') ply.speech = botLine(state.level, 'botWins', {}, rng);
  else if (state.status === 'draw') ply.speech = botLine(state.level, state.reason === 'stalemate' ? 'stalemateYou' : 'draw', {}, rng);

  state.plies.push(ply);
  if (ply.speech) state.speech = ply.speech;
  state.note = ply.note;
  return ply;
}

function remember(mem, from, to, type) {
  mem.botTrail.push({ from, to, type });
  if (mem.botTrail.length > TRAIL_LENGTH) mem.botTrail.shift();
}

/** You resign. */
export function resign(state, rng = Math.random) {
  if (state.status !== 'playing') return;
  state.status = 'resigned';
  state.speech = botLine(state.level, 'resignWin', {}, rng);
  state.note = null;
}

function countPosition(state) {
  const key = posKey(state.fen);
  state.positions.set(key, (state.positions.get(key) || 0) + 1);
}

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
