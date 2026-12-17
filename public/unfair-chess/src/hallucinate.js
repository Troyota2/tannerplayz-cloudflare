// hallucinate.js — the bot's illegal moves.
//
// The bot never KNOWS it is cheating. Each hallucination comes from one wrong
// belief about the board. It announces the move in chess notation that only
// makes sense on the board it believes in, and the move is applied to the REAL
// board anyway.
//
//   kind            what it wrongly believes                 what really happens
//   stillAlive      the piece you just took is still there   it moves that piece from where it died (piece saved)
//   phantomCapture  your piece is still on its old square    a copy of your piece appears there and gets "captured"
//   forgotMoved     its piece is still on its old square     it moves it from there (now it has two)
//   wrongType       its bishop is a knight (etc.)            the piece moves like the wrong type
//   colorMixup      its own piece is yours                   it captures its own piece
//   blindSpot       nothing is in the way                    a piece slides through other pieces
//   phantomPawn     it has a pawn about to promote           a new queen (or knight) appears on the last rank
//   castlesAgain    it hasn't castled yet                    king (and rook, if there) jump to castled squares
//   kingCapture     your king is just another piece          (always vetoed by the referee)
//
// Every hallucination is a "plan": a list of steps the UI can animate and that
// applyPlan() can put on a board:
//   { type: 'appear', sq, piece, phantom? }   piece fades in (phantom = about to be "captured")
//   { type: 'remove', sq }                    piece fades out
//   { type: 'move', from, to, piece, ghost?, arc?, promoteTo? }
//        ghost = the piece starts from a square it isn't really on (that square keeps its real occupant)
//        arc   = hops over the board (knight-like / castling) instead of sliding
import { Chess } from 'chess.js';
import { fenToBoard, boardToFen, sqToXY, xyToSq, recomputeCastling, VALUES, FILES } from './board.js';

export const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const LETTER = { n: 'N', b: 'B', r: 'R', q: 'Q', k: 'K' };
const opp = (c) => (c === 'w' ? 'b' : 'w');

const STEPS = {
  n: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]],
  k: [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]],
};
const RAYS = {
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
};
RAYS.q = [...RAYS.r, ...RAYS.b];

// What it mixes each piece up with.
const CONFUSED_WITH = { b: ['n'], n: ['b'], r: ['b'], q: ['n'] };

/**
 * Squares a `type` piece of `color` on `from` could reach by its movement pattern,
 * ignoring blockers. Each result: { to, jumped, blocker, pawnPush?, pawnCapture? }
 *   jumped  = how many pieces it passed over, blocker = the first one's square.
 */
export function reach(board, from, type, color) {
  const [x, y] = sqToXY(from);
  const out = [];
  if (type === 'n' || type === 'k') {
    for (const [dx, dy] of STEPS[type]) {
      const to = xyToSq(x + dx, y + dy);
      if (to) out.push({ to, jumped: 0, blocker: null });
    }
  } else if (type === 'p') {
    const dir = color === 'w' ? 1 : -1;
    const one = xyToSq(x, y + dir);
    if (one) out.push({ to: one, jumped: 0, blocker: null, pawnPush: true });
    if (one && y === (color === 'w' ? 1 : 6)) {
      out.push({ to: xyToSq(x, y + 2 * dir), jumped: board[one] ? 1 : 0, blocker: board[one] ? one : null, pawnPush: true });
    }
    for (const dx of [-1, 1]) {
      const to = xyToSq(x + dx, y + dir);
      if (to) out.push({ to, jumped: 0, blocker: null, pawnCapture: true });
    }
  } else {
    for (const [dx, dy] of RAYS[type]) {
      let jumped = 0;
      let blocker = null;
      for (let i = 1; i < 8; i++) {
        const to = xyToSq(x + dx * i, y + dy * i);
        if (!to) break;
        out.push({ to, jumped, blocker });
        if (board[to]) { jumped++; if (!blocker) blocker = to; }
      }
    }
  }
  return out;
}

/** Normal-looking targets: no jumping, pawns push onto empty squares and capture diagonally. */
function cleanTargets(board, from, type, color) {
  return reach(board, from, type, color).filter((t) => {
    if (t.jumped > 0) return false;
    const target = board[t.to];
    if (type === 'p') return t.pawnPush ? !target : !!target;
    return true;
  });
}

const isLastRank = (sq, color) => sq[1] === (color === 'w' ? '8' : '1');

/** Chess notation for a move, as the bot would say it. */
export function sanFor(type, from, to, capture, promoteTo) {
  let s;
  if (type === 'p') s = (capture ? from[0] + 'x' : '') + to;
  else s = LETTER[type] + (capture ? 'x' : '') + to;
  if (promoteTo) s += '=' + promoteTo.toUpperCase();
  return s;
}

/** Put a plan's steps on a board (copied, not changed). */
export function applyPlan(board, steps) {
  const b = { ...board };
  for (const s of steps) {
    if (s.type === 'appear') b[s.sq] = s.piece;
    else if (s.type === 'remove') delete b[s.sq];
    else if (s.type === 'move') {
      const piece = s.piece || b[s.from];
      if (!s.ghost) delete b[s.from];
      b[s.to] = s.promoteTo ? { type: s.promoteTo, color: piece.color } : piece;
    }
  }
  return b;
}

/** FEN after the bot plays `steps` from `fen` (player to move next). */
export function fenAfterPlan(fen, steps) {
  const [, turn, castling, , , fullmove] = fen.split(' ');
  const board = applyPlan(fenToBoard(fen), steps);
  const nextFull = turn === 'b' ? Number(fullmove) + 1 : Number(fullmove);
  return boardToFen(board, opp(turn), recomputeCastling(board, castling), '-', 0, nextFull);
}

/** Material balance from `color`'s side (bot ahead = positive). */
export function materialFor(board, color) {
  let s = 0;
  for (const p of Object.values(board)) s += p.color === color ? VALUES[p.type] : -VALUES[p.type];
  return s;
}

/**
 * Every hallucination available right now.
 * @param {object} ctx
 *   fen         position, bot to move
 *   lastPlayer  your last move { from, to, piece, captured, fenBefore } (or null)
 *   botTrail    the bot's recent relocations [{ from, to, type }] (newest last)
 * @returns {object} kind -> list of candidates
 *   candidate: { kind, san, steps, from, to, piece, claimed, target, note, phantomTook? }
 *     piece   = real piece type that moves (or appears)
 *     claimed = piece type the bot SAYS it moved (differs for wrongType)
 *     target  = piece type it claims to capture (what its line brags about)
 *     note    = what the referee says really happened
 */
export function generateHallucinations(ctx) {
  const { fen, lastPlayer = null, botTrail = [] } = ctx;
  const board = fenToBoard(fen);
  const bot = fen.split(' ')[1];
  const you = opp(bot);
  const chess = new Chess(fen, { skipValidation: true });
  const legal = new Set(chess.moves({ verbose: true }).map((m) => m.from + m.to));
  const out = {
    stillAlive: [], phantomCapture: [], forgotMoved: [], wrongType: [],
    colorMixup: [], blindSpot: [], phantomPawn: [], castlesAgain: [], kingCapture: [],
  };
  const mine = Object.keys(board).filter((sq) => board[sq].color === bot);
  const yourKing = (sq) => board[sq] && board[sq].color === you && board[sq].type === 'k';
  // A normal move by the bot's piece onto `to` (empty or your piece). Adds promotion for pawns.
  const moveStep = (from, to, type, extra = {}) => ({
    type: 'move', from, to, piece: { type, color: bot },
    ...(type === 'p' && isLastRank(to, bot) ? { promoteTo: 'q' } : {}),
    ...extra,
  });

  // 1. stillAlive: you just captured its piece; it moves that piece from where it died.
  if (lastPlayer && lastPlayer.captured && lastPlayer.captured !== 'k') {
    const S = lastPlayer.to;
    const type = lastPlayer.captured;
    const belief = { ...board, [S]: { type, color: bot } };
    for (const t of cleanTargets(belief, S, type, bot)) {
      const target = board[t.to];
      if (target && target.color === bot) continue;
      if (yourKing(t.to)) continue;
      out.stillAlive.push({
        kind: 'stillAlive', from: S, to: t.to, piece: type, claimed: type, target: target ? target.type : null,
        san: sanFor(type, S, t.to, !!target, type === 'p' && isLastRank(t.to, bot) ? 'q' : null),
        steps: [moveStep(S, t.to, type, { ghost: true })],
        note: `Its ${NAMES[type]} was captured on ${S}. It moved it anyway.`,
        vars: { piece: NAMES[type], sq: S, to: t.to },
      });
    }
  }

  // 2. phantomCapture: it thinks your last-moved piece is still on its old square.
  if (lastPlayer && lastPlayer.piece !== 'k' && !board[lastPlayer.from] && lastPlayer.fenBefore) {
    const A = lastPlayer.from;
    const P = lastPlayer.piece;
    const belief = fenToBoard(lastPlayer.fenBefore); // the board before your move
    for (const from of mine) {
      const type = board[from].type;
      if (!belief[from] || belief[from].type !== type) continue;
      const hit = cleanTargets(belief, from, type, bot).find((t) => t.to === A);
      if (!hit) continue;
      out.phantomCapture.push({
        kind: 'phantomCapture', from, to: A, piece: type, claimed: type, target: P, phantomTook: P,
        san: sanFor(type, from, A, true, type === 'p' && isLastRank(A, bot) ? 'q' : null),
        steps: [{ type: 'appear', sq: A, piece: { type: P, color: you }, phantom: true }, moveStep(from, A, type)],
        note: `Your ${NAMES[P]} already left ${A}. It captured an empty square.`,
        vars: { piece: NAMES[type], target: NAMES[P], sq: A, real: lastPlayer.to },
      });
    }
  }

  // 3. forgotMoved: it thinks a piece it already moved is still on its old square.
  for (const trail of botTrail) {
    const { from: O, to: N, type } = trail;
    if (type === 'k' || board[O]) continue;
    if (!board[N] || board[N].color !== bot || board[N].type !== type) continue;
    const belief = { ...board, [O]: { type, color: bot } };
    for (const t of cleanTargets(belief, O, type, bot)) {
      const target = board[t.to];
      if (t.to === N || (target && target.color === bot) || yourKing(t.to)) continue;
      out.forgotMoved.push({
        kind: 'forgotMoved', from: O, to: t.to, piece: type, claimed: type, target: target ? target.type : null,
        san: sanFor(type, O, t.to, !!target, type === 'p' && isLastRank(t.to, bot) ? 'q' : null),
        steps: [moveStep(O, t.to, type, { ghost: true })],
        note: `Its ${NAMES[type]} left ${O} already. Now it has two.`,
        vars: { piece: NAMES[type], sq: O, real: N, to: t.to },
      });
    }
  }

  for (const from of mine) {
    const real = board[from].type;

    // 4. wrongType: it mixes up what the piece is.
    for (const fake of CONFUSED_WITH[real] || []) {
      for (const t of cleanTargets(board, from, fake, bot)) {
        const target = board[t.to];
        if ((target && target.color === bot) || yourKing(t.to)) continue;
        if (cleanTargets(board, from, real, bot).some((r) => r.to === t.to)) continue; // it could go there anyway
        out.wrongType.push({
          kind: 'wrongType', from, to: t.to, piece: real, claimed: fake, target: target ? target.type : null,
          san: sanFor(fake, from, t.to, !!target),
          steps: [moveStep(from, t.to, real, { arc: fake === 'n' })],
          note: `That's a ${NAMES[real]}. It moved like a ${NAMES[fake]}.`,
          vars: { piece: NAMES[real], fake: NAMES[fake], sq: from, to: t.to },
        });
      }
    }

    // 5. colorMixup / 6. blindSpot / 9. kingCapture, from the piece's own pattern.
    for (const t of reach(board, from, real, bot)) {
      const target = board[t.to];
      if (real === 'p' && (t.pawnPush ? !!target : !target)) continue;
      const step = moveStep(from, t.to, real);
      const promo = step.promoteTo || null;
      if (target && target.color === you && target.type === 'k') {
        out.kingCapture.push({
          kind: 'kingCapture', from, to: t.to, piece: real, claimed: real, target: 'k',
          san: sanFor(real, from, t.to, true), steps: [step], note: "You can't capture a king.",
          vars: { piece: NAMES[real], sq: t.to },
        });
      } else if (target && target.color === bot && target.type !== 'k' && t.jumped === 0) {
        out.colorMixup.push({
          kind: 'colorMixup', from, to: t.to, piece: real, claimed: real, target: target.type,
          san: sanFor(real, from, t.to, true, promo), steps: [step],
          note: `That ${NAMES[target.type]} on ${t.to} was its own.`,
          vars: { piece: NAMES[real], target: NAMES[target.type], sq: t.to },
        });
      } else if (t.jumped > 0 && !(target && target.color === bot)) {
        out.blindSpot.push({
          kind: 'blindSpot', from, to: t.to, piece: real, claimed: real, target: target ? target.type : null,
          san: sanFor(real, from, t.to, !!target, promo), steps: [step],
          note: `Its ${NAMES[real]} went straight through the ${NAMES[board[t.blocker].type]} on ${t.blocker}.`,
          vars: { piece: NAMES[real], blocker: NAMES[board[t.blocker].type], sq: t.blocker, to: t.to },
        });
      }
    }
  }

  // 7. phantomPawn: a pawn it never had "promotes".
  const lastRank = bot === 'w' ? '8' : '1';
  const pawnRank = bot === 'w' ? '7' : '2';
  for (const f of FILES) {
    const sq = f + lastRank;
    const target = board[sq];
    if (target && (target.color === bot || target.type === 'k')) continue;
    for (const promo of ['q', 'n']) {
      const capture = !!target;
      const fromFile = capture ? (f === 'a' ? 'b' : FILES[FILES.indexOf(f) - 1]) : f;
      out.phantomPawn.push({
        kind: 'phantomPawn', from: null, to: sq, piece: promo, claimed: 'p', target: target ? target.type : null,
        san: (capture ? fromFile + 'x' : '') + sq + '=' + promo.toUpperCase(),
        steps: [...(capture ? [{ type: 'remove', sq }] : []), { type: 'appear', sq, piece: { type: promo, color: bot }, drop: true }],
        note: `There was no pawn on ${fromFile}${pawnRank}. A ${NAMES[promo]} appeared on ${sq}.`,
        vars: { piece: NAMES[promo], sq: fromFile + pawnRank, to: sq },
      });
    }
  }

  // 8. castlesAgain: castles when it can't (already castled / moved / pieces in the way).
  const home = bot === 'w' ? '1' : '8';
  const kingSq = mine.find((sq) => board[sq].type === 'k');
  const legalCastle = chess.moves({ verbose: true }).filter((m) => m.flags.includes('k') || m.flags.includes('q'));
  for (const side of ['O-O', 'O-O-O']) {
    const [kTo, rFrom, rTo] = side === 'O-O' ? ['g' + home, 'h' + home, 'f' + home] : ['c' + home, 'a' + home, 'd' + home];
    if (!kingSq || kingSq === kTo || board[kTo]) continue;
    if (legalCastle.some((m) => m.to === kTo)) continue; // that's just a legal castle
    const rook = board[rFrom] && board[rFrom].color === bot && board[rFrom].type === 'r';
    if (rook && board[rTo] && rTo !== kingSq) continue;
    const steps = [{ type: 'move', from: kingSq, to: kTo, piece: { type: 'k', color: bot }, arc: true }];
    if (rook) steps.push({ type: 'move', from: rFrom, to: rTo, piece: { type: 'r', color: bot }, arc: true });
    const rights = fen.split(' ')[2];
    const right = side === 'O-O' ? (bot === 'w' ? 'K' : 'k') : (bot === 'w' ? 'Q' : 'q');
    const why = kingSq !== 'e' + home ? 'Its king already moved.'
      : !rook ? `There's no rook on ${rFrom}, so only the king moved.`
        : !rights.includes(right) ? 'That king or rook already moved earlier.'
          : side === 'O-O-O' && board['b' + home] ? `There's a piece in the way on b${home}.`
            : "You can't castle out of or through check.";
    out.castlesAgain.push({
      kind: 'castlesAgain', from: kingSq, to: kTo, piece: 'k', claimed: 'k', target: null,
      san: side, steps, note: `It can't castle. ${why}`,
      vars: { why, piece: 'king', to: kTo },
    });
  }

  return out;
}

export const GRACE_MOVES = 8;    // the bot's first 8 moves...
export const GRACE_MAX_GAIN = 3; // ...can't gain more than 3 points of material from a hallucination

/**
 * The referee. Blocks a hallucination that
 *   - captures your king (kingCapture)
 *   - gains more than 3 points in the bot's first 8 moves (tooEarly)
 *   - leaves the bot's own king in check (ignoredCheck)
 *   - checkmates you (illegalMate)
 * @returns {{ ok, reason, fen }}
 */
export function referee(fen, cand) {
  const bot = fen.split(' ')[1];
  if (cand.kind === 'kingCapture' || cand.target === 'k') return { ok: false, reason: 'kingCapture', fen: null };
  const before = fenToBoard(fen);
  const afterBoard = applyPlan(before, cand.steps);
  const botMoveNumber = Number(fen.split(' ')[5]);
  const gain = materialFor(afterBoard, bot) - materialFor(before, bot);
  if (botMoveNumber <= GRACE_MOVES && gain > GRACE_MAX_GAIN) return { ok: false, reason: 'tooEarly', fen: null };
  const after = fenAfterPlan(fen, cand.steps);
  const chess = new Chess(after, { skipValidation: true });
  const kingSq = Object.keys(afterBoard).find((sq) => afterBoard[sq].type === 'k' && afterBoard[sq].color === bot);
  if (!kingSq || chess.isAttacked(kingSq, opp(bot))) return { ok: false, reason: 'ignoredCheck', fen: null };
  if (chess.isCheckmate()) return { ok: false, reason: 'illegalMate', fen: null };
  return { ok: true, reason: null, fen: after, gain };
}

function weightedPick(items, weightOf, rng) {
  const total = items.reduce((s, it) => s + weightOf(it), 0);
  let roll = rng() * total;
  for (const it of items) {
    roll -= weightOf(it);
    if (roll < 0) return it;
  }
  return items[items.length - 1];
}

/**
 * Choose the hallucination to try.
 * @param {object} level  { kinds: {kind: weight}, aim: 0..1 }
 * @param {function} scoreFor  (fenAfter) -> score for the bot (higher = better for it); used when aiming
 * First a kind is picked by weight (so the bot stays varied). Then:
 *   - "aimed" (chance = level.aim): the candidate the bot's engine likes best, among ones the referee allows
 *   - otherwise a pure delusion: any candidate at random, good or bad (the referee may veto it)
 */
export function pickHallucination(ctx, level, rng = Math.random, scoreFor = null) {
  const all = generateHallucinations(ctx);
  const kinds = Object.keys(level.kinds).filter((k) => all[k] && all[k].length > 0 && level.kinds[k] > 0);
  if (kinds.length === 0) return null;
  // Right after you capture, "still alive" is the most natural thing for it to believe.
  const weight = (k) => level.kinds[k] * (k === 'stillAlive' ? 3 : 1);
  const kind = weightedPick(kinds, weight, rng);
  const list = all[kind];

  if (scoreFor && rng() < level.aim) {
    // Look at up to 10 random candidates of this kind and keep the best allowed one.
    const sample = [...list].sort(() => rng() - 0.5).slice(0, 10);
    let best = null;
    for (const c of sample) {
      const v = referee(ctx.fen, c);
      if (!v.ok) continue;
      const score = scoreFor(v.fen);
      if (!best || score > best.score) best = { cand: c, score };
    }
    if (best) return { ...best.cand, aimed: true };
  }
  if (kind === 'phantomPawn') {
    // Mostly queens; a knight now and then.
    const type = rng() < 0.8 ? 'q' : 'n';
    const pool = list.filter((c) => c.piece === type);
    if (pool.length) return pool[Math.floor(rng() * pool.length)];
  }
  return list[Math.floor(rng() * list.length)];
}
