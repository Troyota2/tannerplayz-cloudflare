// tanner.js — the secret boss fight. chess.js can't represent Tanner, so this
// file has its own small rule set:
//  - Tanner has 3 lives. Each life is a fresh, randomly laid-out board with the
//    SAME army for you every time; only Tanner gets stronger (LIVES below).
//  - Hit Tanner (capture him) -> he loses a life and the board reshuffles.
//  - Tanner's form cycles rook -> knight -> bishop, one form per Tanner turn.
//  - His other pieces start frozen (grayed out). From life 2, some WAKE UP: a piece
//    un-grays one turn (the warning) and starts moving on his next turn.
//  - CHECK: at the start of your turn your king is in check if Tanner (in his NEXT
//    form) could reach it, a laser crosshair is on it, or an awake piece attacks it.
//    You must get out of check. No legal moves = you lose the life (checkmate, or
//    stalemate). Nobody ever actually captures a king.
//  - Lasers: Tanner marks squares (some always around your king), and they fire at
//    the start of his next turn, destroying your pieces on them.
//  - Checking Tanner (your move attacks his square) makes his armed lasers fizzle.
//  - Spawn shield: Tanner can't be captured during your first 2 moves of each life.
//  - The board collapses from YOUR side late in a round (BURN_AT): fallen ranks are gone for
//    everyone, and anything standing on a rank when it falls goes with it (your king too).
//  - His frozen pieces are immortal: capture one and it respawns (frozen) as soon as its square
//    is empty again. An awake piece makes ONE move, then freezes again.
//  - Lose every piece but your king and you lose the life (no king-vs-king chases).
//  - The longer a life lasts, the more squares each charge marks (stalling loses).
//  - Each Tanner turn: 1) fire marked squares  2) he moves  3) awake pieces move,
//    then maybe a new piece wakes  4) maybe charge.
import { sqToXY, xyToSq, allSquares, VALUES, fenToBoard } from './board.js';

export const FORMS = ['r', 'n', 'b'];
export const PIECE_WEIGHT = 6;   // a square with one of your pieces is this many times likelier to be marked
export const KING_SHARE = 0.4;   // at full strength, this share of each charge lands on/around your king
// ...but not right away: early in a round he aims at your pieces, not your king.
// Tanner turns 1-4: 0%, turns 5-6: 20%, turn 7+: 40%.
export const kingShare = (turns) => (turns <= 4 ? 0 : turns <= 6 ? KING_SHARE / 2 : KING_SHARE);
export const SHIELD_TURNS = 2;   // Tanner can't be captured during your first 2 moves of each life
export const GROW_EVERY = 3;     // every 3 Tanner turns in the same life, charges mark +1 square
// The arena burns from YOUR side, a rank at a time, after his 10th, 16th, 22nd and 28th turns
// in a round (4 ranks max, his half survives). That pushes you toward him. A burned rank is
// off the board for everyone; whatever stands on it when it burns falls off, and if that's
// your king you lose the life. The rank glows for BURN_WARNING turns before it burns.
// Your pawns still promote on his back rank, which never burns.
export const BURN_AT = [10, 16, 22, 28];
export const BURN_WARNING = 3;
/** How many ranks a square is from YOUR back rank (0 = your back rank). */
export const rankFromPlayer = (state, sq) => (state.playerColor === 'w' ? +sq[1] - 1 : 8 - +sq[1]);
export const isBurnt = (state, sq) => rankFromPlayer(state, sq) < (state.burned || 0);
/** The squares of the Nth rank to burn (0 = your back rank). */
export const burnRank = (state, n) => allSquares().filter((sq) => rankFromPlayer(state, sq) === n);
/** How many of his turns until the next rank burns, if it's within the warning window; else -1.
 *  (1 = it burns at the end of his next turn.) */
export const nextBurn = (state) => {
  const t = state.turns || 0;
  const at = BURN_AT.find((b) => b > t && b - t <= BURN_WARNING);
  return at === undefined ? -1 : at - t;
};

// Difficulty per life. `anger` is for the UI (eye glow, shake). `wakeEvery` = a frozen piece
// wakes on his 2nd turn and then every N turns (0 = never). Each one gets a single move.
export const LIVES = [
  { laserChance: 0.5, laserSquares: 5, frozen: 3, wakeEvery: 0, anger: 1 },
  { laserChance: 0.6, laserSquares: 6, frozen: 5, wakeEvery: 4, anger: 2 },
  { laserChance: 0.7, laserSquares: 7, frozen: 7, wakeEvery: 2, anger: 3 },
];
export const wakesOn = (cfg, turn) => cfg.wakeEvery > 0 && turn >= 2 && (turn - 2) % cfg.wakeEvery === 0;
export const PLAYER_ARMY = ['k', 'q', 'r', 'b', 'n', 'p', 'p', 'p', 'p'];
const FROZEN_POOL = ['p', 'p', 'p', 'n', 'b', 'r'];

const DIRS = {
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
};
DIRS.q = [...DIRS.r, ...DIRS.b];
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];

const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
const opp = (c) => (c === 'w' ? 'b' : 'w');

/** Stalemate happened: start the boss fight at life 1. */
export function startBoss(botColor, rng = Math.random) {
  const state = {
    botColor,
    playerColor: opp(botColor),
    life: 1,           // 1..LIVES.length
    status: 'playing', // 'playing' | 'won' | 'lost'
    reason: null,      // when lost: 'checkmate' | 'stalemate'
  };
  layoutLife(state, rng);
  return state;
}

/** Build a boss state from a FEN (bot king -> Tanner, rest frozen). For tests. */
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
    board, tanner, botColor, playerColor: opp(botColor),
    life, status: 'playing', reason: null, formIndex: 0, marked: [], cooldown: 0, turns: 0, shield: 0, burned: 0, ghosts: {},
  };
}

export const lifeConfig = (state) => LIVES[state.life - 1];
export const currentForm = (state) => FORMS[state.formIndex];

/** How many squares a charge marks right now (grows the longer this life lasts). */
export const chargeSize = (state) => lifeConfig(state).laserSquares + Math.floor((state.turns || 0) / GROW_EVERY);

/**
 * Fresh random board for the current life. Rules (re-rolled until all hold):
 *  - your K, Q, R, B, N on your 3 home ranks; your 4 pawns pushed up: 2 on your 4th rank,
 *    2 on your 5th (a few moves from promoting = reinforcements later in the life)
 *  - Tanner on the far 2 ranks (always an empty rank between him and your pawns);
 *    frozen pieces on the far 3 ranks
 *  - you can't capture Tanner on your very first move
 *  - Tanner has at least 2 SAFE moves in rook form (so he doesn't start trapped)
 */
export function layoutLife(state, rng = Math.random) {
  const cfg = lifeConfig(state);
  const w = state.playerColor === 'w';
  const myRanks = w ? [0, 1, 2] : [7, 6, 5];
  const pawnRanks = w ? [3, 3, 4, 4] : [4, 4, 3, 3];   // your 4th and 5th ranks
  const tannerRanks = w ? [6, 7] : [0, 1];
  const frozenRanks = w ? [5, 6, 7] : [0, 1, 2];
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
    let pawn = 0;
    for (const type of PLAYER_ARMY) {
      if (type === 'p') place('p', state.playerColor, [pawnRanks[pawn++]]);
      else place(type, state.playerColor, myRanks);
    }
    const tanner = place('t', state.botColor, tannerRanks);
    for (let i = 0; i < cfg.frozen; i++) place(pick(FROZEN_POOL, rng), state.botColor, frozenRanks, { frozen: true });

    Object.assign(state, { board, tanner, formIndex: 0, marked: [], cooldown: 0, turns: 0, shield: SHIELD_TURNS, burned: 0, ghosts: {}, status: 'playing', reason: null });
    if (pseudoMoves(state, state.playerColor).some((m) => m.to === tanner)) continue;
    if (safeTannerMoves(state).length < 2) continue;
    return state;
  }
  throw new Error('layoutLife: could not find a fair layout');
}

/** Squares a slider/knight on `from` reaches. `canLand(piece)` decides occupied squares. */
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

/** Tanner's moves in a form (default: his current one). Never onto his own pieces, your king,
 *  or a burned square. */
export function tannerMoves(state, form = currentForm(state), from = state.tanner) {
  const { board, botColor } = state;
  return slideOrJump(board, from, form, (p) => !p || (p.color !== botColor && p.type !== 'k'))
    .filter((to) => !isBurnt(state, to));
}

/** Tanner's moves that land on squares none of your pieces could capture. */
export function safeTannerMoves(state) {
  return tannerMoves(state).filter((to) => {
    const board = { ...state.board };
    delete board[state.tanner];
    board[to] = { type: 't', color: state.botColor };
    return !pseudoMoves({ ...state, board }, state.playerColor).some((m) => m.to === to);
  });
}

/** Squares Tanner attacks from `from` in `form` (including your king's square). */
function tannerAttacks(board, from, form, botColor) {
  return slideOrJump(board, from, form, (p) => !p || p.color !== botColor);
}

/** Every square a piece on `from` attacks (pawns: diagonals only). */
function attacksFrom(board, from) {
  const p = board[from];
  const [x, y] = sqToXY(from);
  const any = () => true;
  if (p.type === 'p') {
    const dir = p.color === 'w' ? 1 : -1;
    return [-1, 1].map((dx) => xyToSq(x + dx, y + dir)).filter(Boolean);
  }
  if (p.type === 'k') return DIRS.q.map(([dx, dy]) => xyToSq(x + dx, y + dy)).filter(Boolean);
  if (p.type === 'q') return [...slideOrJump(board, from, 'r', any), ...slideOrJump(board, from, 'b', any)];
  return slideOrJump(board, from, p.type, any);
}

/** Normal piece movement for one color, ignoring check: no castling/en passant, nobody
 *  takes a king. `onlyFrom(piece)` limits which pieces move. Tanner ('t') moves elsewhere. */
function pseudoMoves(state, color, onlyFrom = null) {
  const { board } = state;
  const moves = [];
  for (const from of Object.keys(board)) {
    const p = board[from];
    if (p.color !== color || p.type === 't') continue;
    if (onlyFrom ? !onlyFrom(p) : p.frozen) continue; // frozen pieces never move on their own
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
    for (const to of targets) if (!isBurnt(state, to)) moves.push({ from, to, piece: p.type, captured: board[to] ? board[to].type : null });
  }
  return moves;
}

export const kingSquare = (state) =>
  Object.keys(state.board).find((sq) => state.board[sq].type === 'k' && state.board[sq].color === state.playerColor);

/** Does any of your pieces (your king too) attack Tanner? (= you're checking him: his lasers fizzle) */
export function checksTanner(state, board = state.board, tanner = state.tanner) {
  for (const sq of Object.keys(board)) {
    const p = board[sq];
    if (p.color === state.playerColor && attacksFrom(board, sq).includes(tanner)) return true;
  }
  return false;
}

/**
 * Who is checking your king right now, given a board. Returns a list of sources:
 * 'tanner' (his NEXT form reaches the king), 'laser' (a crosshair is on it), or
 * the square of an awake piece that attacks it. Lasers don't count if you're
 * checking Tanner (they'll fizzle).
 */
export function checkers(state, board = state.board, { formIndex = state.formIndex, marked = state.marked, tanner = state.tanner } = {}) {
  const king = Object.keys(board).find((sq) => board[sq].type === 'k' && board[sq].color === state.playerColor);
  if (!king) return [];
  const out = [];
  if (tanner && board[tanner] && board[tanner].type === 't'
      && tannerAttacks(board, tanner, FORMS[formIndex], state.botColor).includes(king)) out.push('tanner');
  if (marked.includes(king) && !checksTanner(state, board, tanner)) out.push('laser');
  for (const sq of Object.keys(board)) {
    const p = board[sq];
    if (p.color === state.botColor && p.awake && !p.waking && attacksFrom(board, sq).includes(king)) out.push(sq);
  }
  return out;
}

export const inCheck = (state) => checkers(state).length > 0;

/** Squares where your pieces are in danger next turn: where Tanner can move in his
 *  next form, plus everything an awake piece attacks (not during its warning turn). */
export function dangerSquares(state) {
  return new Set([...tannerMoves(state), ...pieceDangerSquares(state)]);
}

/** Just the squares his awake pieces cover (drawn in a different color from Tanner's). */
export function pieceDangerSquares(state) {
  const out = new Set();
  for (const sq of Object.keys(state.board)) {
    const p = state.board[sq];
    if (p.color === state.botColor && p.awake) for (const t of attacksFrom(state.board, sq)) out.add(t);
  }
  return out;
}

/** Your legal moves: normal moves that don't leave your king in check. Capturing
 *  Tanner is always allowed (that's a hit, and the board resets). */
export function playerMoves(state) {
  return pseudoMoves(state, state.playerColor).filter((m) => {
    if (m.to === state.tanner) return !(state.shield > 0); // spawn shield: can't hit him yet
    const board = { ...state.board };
    delete board[m.from];
    board[m.to] = promote(state.board[m.from], m.to, state.playerColor);
    return checkers(state, board).length === 0;
  });
}

/** A pawn reaching the last rank becomes `choice` (your pick: q/r/b/n; Tanner's side: queen). */
const promote = (piece, to, color, choice = 'q') =>
  piece.type === 'p' && to[1] === (color === 'w' ? '8' : '1') ? { ...piece, type: choice } : piece;
export const isPromotion = (state, m) => state.board[m.from] && state.board[m.from].type === 'p'
  && m.to[1] === (state.board[m.from].color === 'w' ? '8' : '1');

/**
 * Apply your move ({ from, to, promotion? }). Mutates state.
 * @returns {{ hit, livesLeft, fizzled }}
 *   hit     = you captured Tanner. With lives left the board is already reshuffled (his turn);
 *             on the final hit status becomes 'won'.
 *   fizzled = your move checks Tanner and his armed lasers fizzled.
 */
export function applyPlayerMove(state, move, rng = Math.random) {
  const { board } = state;
  const piece = board[move.from];
  const victim = board[move.to];
  // His pieces are immortal: remember it, it comes back when the square is empty.
  if (victim && victim.color === state.botColor && victim.type !== 't') {
    state.ghosts = state.ghosts || {};
    state.ghosts[move.to] = { type: victim.type, color: victim.color, frozen: true };
  }
  delete board[move.from];
  board[move.to] = promote(piece, move.to, state.playerColor, move.promotion || 'q');
  if (state.shield > 0) state.shield--;
  if (move.to !== state.tanner) {
    let fizzled = false;
    if (state.marked.length && checksTanner(state)) {
      state.marked = [];
      state.cooldown = 1;
      fizzled = true;
    }
    const respawned = respawnGhosts(state);
    return { hit: false, livesLeft: LIVES.length - state.life + 1, fizzled, respawned };
  }
  if (state.life === LIVES.length) {
    state.status = 'won';
    return { hit: true, livesLeft: 0, fizzled: false };
  }
  state.life++;
  layoutLife(state, rng);
  return { hit: true, livesLeft: LIVES.length - state.life + 1, fizzled: false };
}

/** Captured frozen pieces whose square is empty again come back (frozen). Returns them. */
export function respawnGhosts(state) {
  const back = [];
  for (const [sq, p] of Object.entries(state.ghosts || {})) {
    if (isBurnt(state, sq)) { delete state.ghosts[sq]; continue; }
    if (state.board[sq]) continue;
    state.board[sq] = { ...p };
    delete state.ghosts[sq];
    back.push({ square: sq, piece: { ...p } });
  }
  return back;
}

/** After a loss: same life, fresh board. */
export function retryLife(state, rng = Math.random) {
  layoutLife(state, rng);
  return state;
}

/** Call at the start of your turn: no legal moves = you lose (checkmate or stalemate). */
export function checkPlayerStatus(state) {
  if (state.status !== 'playing') return state.status;
  if (!Object.values(state.board).some((p) => p.color === state.playerColor && p.type !== 'k')) {
    state.status = 'lost';
    state.reason = 'alone'; // only your king left: "You lost the game."
    return state.status;
  }
  if (playerMoves(state).length === 0) {
    state.status = 'lost';
    state.reason = inCheck(state) ? 'checkmate' : 'stalemate';
  }
  return state.status;
}

const playerPieceSquares = (state) =>
  Object.keys(state.board).filter((sq) => state.board[sq].color === state.playerColor);

/** Pick laser squares: some on/around your king, the rest weighted onto your pieces. */
function pickLaserSquares(state, rng) {
  const count = chargeSize(state);
  // Never aim at fallen squares, or at the cracked rank that's about to fall (it's doomed
  // anyway; firing into it right before it falls looked like he lasered the row twice).
  const doomedRank = nextBurn(state) === -1 ? -1 : (state.burned || 0);
  const aimable = (sq) => !isBurnt(state, sq) && rankFromPlayer(state, sq) !== doomedRank;
  const king = kingSquare(state);
  const share = kingShare(state.turns || 0);
  const chosen = [];
  const take = (pool, weightOf, n) => {
    pool = pool.filter((sq) => !chosen.includes(sq) && sq !== state.tanner);
    for (let k = 0; k < n && pool.length; k++) {
      const weights = pool.map(weightOf);
      const total = weights.reduce((a, b) => a + b, 0);
      let roll = rng() * total;
      let i = 0;
      while (roll >= weights[i] && i < weights.length - 1) { roll -= weights[i]; i++; }
      chosen.push(pool.splice(i, 1)[0]);
    }
  };
  if (king && share > 0) {
    // The king's square (check!) and its escape squares.
    const [x, y] = sqToXY(king);
    const zone = [king, ...DIRS.q.map(([dx, dy]) => xyToSq(x + dx, y + dy))].filter((sq) => sq && aimable(sq))
      .filter((sq) => !state.board[sq] || state.board[sq].color === state.playerColor);
    take(zone, (sq) => (sq === king ? 3 : 1), Math.ceil(count * share));
  }
  const mine = new Set(playerPieceSquares(state).filter((sq) => sq !== king));
  // Early in the round (share 0) the rest of the charge stays off your king's square too.
  const pool = allSquares().filter((sq) => aimable(sq) && (share > 0 || sq !== king));
  take(pool, (sq) => (mine.has(sq) ? PIECE_WEIGHT : 1), count - chosen.length);
  return chosen;
}

/** Where should Tanner go? Avoid being captured, take pieces, and hunt your king. */
function chooseTannerMove(state, moves, rng) {
  const nextFormIndex = (state.formIndex + 1) % FORMS.length;
  const king = kingSquare(state);
  const [kx, ky] = king ? sqToXY(king) : [0, 0];
  const escapes = king ? DIRS.q.map(([dx, dy]) => xyToSq(kx + dx, ky + dy)).filter(Boolean) : [];
  const burning = nextBurn(state) === -1 ? -1 : (state.burned || 0); // he steps off a rank about to burn
  const scored = moves.map((to) => {
    const captured = state.board[to];
    const board = { ...state.board };
    delete board[state.tanner];
    board[to] = { type: 't', color: state.botColor };
    const unsafe = pseudoMoves({ ...state, board }, state.playerColor).some((m) => m.to === to);
    const reach = tannerAttacks(board, to, FORMS[nextFormIndex], state.botColor);
    const givesCheck = king && reach.includes(king);
    const boxes = escapes.filter((sq) => reach.includes(sq)).length;
    const gain = captured ? VALUES[captured.type] : 0;
    const doomed = burning !== -1 && rankFromPlayer(state, to) === burning;
    return { to, score: (unsafe ? -100 : 0) + (doomed ? -60 : 0) + gain * 10 + (givesCheck ? 8 : 0) + boxes * 1.5 + rng() };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0].to;
}

/** An awake piece's move: grab material, else check your king, else close in on it. */
function chooseAwakeMove(state, moves, rng) {
  const king = kingSquare(state);
  const [kx, ky] = king ? sqToXY(king) : [0, 0];
  const scored = moves.map((m) => {
    const board = { ...state.board };
    const piece = board[m.from];
    delete board[m.from];
    board[m.to] = piece;
    const check = king && attacksFrom(board, m.to).includes(king);
    const [x, y] = sqToXY(m.to);
    const dist = Math.max(Math.abs(x - kx), Math.abs(y - ky));
    const gain = m.captured ? VALUES[m.captured] : 0;
    return { m, score: gain * 10 + (check ? 6 : 0) - dist * 0.5 + rng() };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored[0].m;
}

/**
 * One full Tanner turn. Mutates state and returns what happened, in order,
 * so the UI can animate it:
 *   {type:'fire', squares, destroyed}   {type:'move', form, from, to, captured}   {type:'stuck', form}
 *   {type:'awakeMove', from, to, piece, captured}   {type:'wake', square, piece}
 *   {type:'burnWarn', rank, squares}   {type:'burn', rank, squares, fallen:[{square, piece}], kingFell}
 *   {type:'respawn', pieces:[{square, piece}]}   (fire also lists `shattered`: his own pieces it hit)
 *   {type:'charge', squares, forced}
 * Afterwards it checks whether you have any legal moves (status 'lost' if not).
 */
export function tannerTurn(state, rng = Math.random) {
  const cfg = lifeConfig(state);
  const events = [];
  let fired = false;
  state.turns = (state.turns || 0) + 1;

  // 1) Fire anything marked last turn. (Your king is never on a marked square here:
  //    you had to step off it, or you checked Tanner and they fizzled.)
  if (state.marked.length) {
    const destroyed = [];
    const shattered = []; // his own pieces get blasted too (they re-form: immortal)
    for (const sq of state.marked) {
      const p = state.board[sq];
      if (p && p.color === state.botColor && p.type !== 't') shattered.push(sq);
      if (!p || p.color !== state.playerColor || p.type === 'k') continue;
      destroyed.push({ square: sq, type: p.type });
      delete state.board[sq];
    }
    events.push({ type: 'fire', squares: state.marked, destroyed, shattered });
    const back = respawnGhosts(state);
    if (back.length) events.push({ type: 'respawn', pieces: back });
    state.marked = [];
    state.cooldown = 1;
    fired = true;
  }

  // 2) Tanner moves in his current form (skipped if boxed in).
  const form = currentForm(state);
  const moves = tannerMoves(state);
  if (moves.length) {
    const to = chooseTannerMove(state, moves, rng);
    const captured = state.board[to] ? state.board[to].type : null;
    events.push({ type: 'move', form, from: state.tanner, to, captured });
    delete state.board[state.tanner];
    state.board[to] = { type: 't', color: state.botColor };
    state.tanner = to;
    const back = respawnGhosts(state);
    if (back.length) events.push({ type: 'respawn', pieces: back });
  } else {
    events.push({ type: 'stuck', form });
  }
  state.formIndex = (state.formIndex + 1) % FORMS.length;

  // 3) Awake pieces move (one that woke LAST turn moves for the first time now)...
  for (const sq of Object.keys(state.board)) {
    const p = state.board[sq];
    if (p && p.waking) delete p.waking; // the warning turn is over
  }
  const awakeSquares = Object.keys(state.board).filter((sq) => state.board[sq].color === state.botColor && state.board[sq].awake);
  for (const from of awakeSquares) {
    if (state.board[from] === undefined) continue;
    const ms = pseudoMoves(state, state.botColor, (p) => p === state.board[from]).filter((m) => m.from === from);
    if (!ms.length) continue;
    const m = chooseAwakeMove(state, ms, rng);
    const piece = state.board[m.from];
    delete state.board[m.from];
    // One move, then it freezes again where it lands.
    const { awake, waking, ...rest } = promote(piece, m.to, state.botColor);
    state.board[m.to] = { ...rest, frozen: true };
    events.push({ type: 'awakeMove', ...m });
  }
  // Anything left awake that couldn't move freezes again too.
  for (const sq of awakeSquares) {
    const p = state.board[sq];
    if (p && p.awake && p.color === state.botColor) { delete p.awake; p.frozen = true; }
  }
  { const back = respawnGhosts(state); if (back.length) events.push({ type: 'respawn', pieces: back }); }
  // ...then maybe a frozen piece wakes up (it moves starting NEXT turn: that's your warning).
  if (wakesOn(cfg, state.turns)) {
    const frozen = Object.keys(state.board).filter((sq) => state.board[sq].color === state.botColor && state.board[sq].frozen);
    if (frozen.length) {
      // Wake the one closest to your king (most dramatic, and it's coming for you).
      const king = kingSquare(state);
      const [kx, ky] = king ? sqToXY(king) : [0, 0];
      frozen.sort((a, b) => {
        const da = Math.max(Math.abs(sqToXY(a)[0] - kx), Math.abs(sqToXY(a)[1] - ky));
        const db = Math.max(Math.abs(sqToXY(b)[0] - kx), Math.abs(sqToXY(b)[1] - ky));
        return da - db || rng() - 0.5;
      });
      const sq = frozen[0];
      const p = state.board[sq];
      delete p.frozen;
      p.awake = true;
      p.waking = true;
      events.push({ type: 'wake', square: sq, piece: p.type });
    }
  }

  // 3b) The arena burns from your side: warn one turn ahead, then the rank burns and
  //     everything on it falls off (both sides). Your king falling = you lose the life.
  const burnIndex = BURN_AT.indexOf(state.turns);
  if (burnIndex !== -1) {
    const rank = state.burned || 0;
    const squares = burnRank(state, rank);
    const fallen = [];
    let kingFell = false;
    for (const sq of squares) {
      const p = state.board[sq];
      if (!p) continue;
      if (p.type === 't') {
        // Boxed in on a burning rank: he's shoved forward onto the nearest free square.
        const spot = allSquares().filter((t) => !state.board[t] && rankFromPlayer(state, t) > rank)
          .sort((a, b) => rankFromPlayer(state, a) - rankFromPlayer(state, b) || Math.abs(sqToXY(a)[0] - sqToXY(sq)[0]) - Math.abs(sqToXY(b)[0] - sqToXY(sq)[0]))[0];
        delete state.board[sq];
        state.board[spot] = p;
        state.tanner = spot;
        fallen.push({ square: sq, piece: p, to: spot });
        continue;
      }
      if (p.type === 'k' && p.color === state.playerColor) kingFell = true;
      fallen.push({ square: sq, piece: p });
      delete state.board[sq];
    }
    state.burned = rank + 1;
    state.marked = state.marked.filter((sq) => !isBurnt(state, sq));
    for (const sq of squares) if (state.ghosts) delete state.ghosts[sq];
    events.push({ type: 'burn', rank, squares, fallen, kingFell });
    if (kingFell) {
      state.status = 'lost';
      state.reason = 'burned';
      state.marked = [];
      return events;
    }
  } else if (nextBurn(state) === BURN_WARNING) {
    const rank = state.burned || 0;
    events.push({ type: 'burnWarn', rank, squares: burnRank(state, rank), turns: BURN_WARNING });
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

  checkPlayerStatus(state);
  return events;
}
