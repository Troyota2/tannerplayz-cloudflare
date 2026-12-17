import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { createMatch, playerMove, botMove, movesFrom, movablePieces, isPlayerTurn, realSteps, resign, LEVELS, endingMoves, reverseSteps } from '../src/match.js';
import { BOSS_RUSH, mirrorFen } from '../src/presets.js';
import { botLine, refLine, vetoNote, BOT_LINES, REF_LINES } from '../src/lines.js';
import { applyPlan } from '../src/hallucinate.js';
import { fenToBoard } from '../src/board.js';

function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const never = () => 0.99; // rng that never rolls a hallucination or a random line

/** Try seeds until the bot's reply to `setup` is a `kind` hallucination. */
function findBotKind(kind, level, fen, playerMoveArg) {
  for (let seed = 1; seed < 600; seed++) {
    const s = createMatch({ playerColor: 'w', level, fen });
    playerMove(s, playerMoveArg, never);
    const ply = botMove(s, mulberry32(seed));
    if (ply && ply.kind === kind) return { s, ply };
  }
  return null;
}

test('player move: ply saved with steps, illegal move rejected', () => {
  const s = createMatch({ playerColor: 'w' });
  assert.ok(s.speech, 'bot says something at the start');
  assert.equal(playerMove(s, { from: 'e2', to: 'e5' }), null);
  const ply = playerMove(s, { from: 'e2', to: 'e4' }, never);
  assert.equal(ply.san, 'e4');
  assert.deepEqual(ply.steps, [{ type: 'move', from: 'e2', to: 'e4', piece: { type: 'p', color: 'w' } }]);
  assert.equal(s.plies.length, 1);
  assert.equal(isPlayerTurn(s), false);
});

test('realSteps: castling moves the rook, en passant removes the pawn', () => {
  const c = new Chess('4k3/8/8/8/8/8/8/4K2R w K - 0 1');
  assert.deepEqual(realSteps(c.move('O-O')).map((s) => s.from + s.to), ['e1g1', 'h1f1']);
  const fen = '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1';
  const steps = realSteps(new Chess(fen).move('exd6'));
  assert.deepEqual(steps[0], { type: 'remove', sq: 'd5' });
  const b = applyPlan(fenToBoard(fen), steps);
  assert.equal(b.d5, undefined);
  assert.equal(b.d6.type, 'p');
});

test('movesFrom / movablePieces only work on your turn', () => {
  const s = createMatch({ playerColor: 'b' });
  assert.equal(movesFrom(s, 'e7').length, 0);
  botMove(s, mulberry32(1));
  assert.ok(movesFrom(s, 'e7').length >= 1);
  assert.ok(movablePieces(s).has('g8'));
});

test('promotion picker choice is respected', () => {
  const s = createMatch({ playerColor: 'w', fen: '7k/P7/8/8/8/8/8/K7 w - - 0 1' });
  const ply = playerMove(s, { from: 'a7', to: 'a8', promotion: 'n' }, never);
  assert.match(ply.san, /^a8=N/);
  assert.equal(ply.steps[0].promoteTo, 'n');
});

test('stalemating the bot starts the boss fight', () => {
  const s = createMatch({ playerColor: 'w', fen: '7k/5K2/8/p5Q1/P7/8/1PP5/R7 w - - 0 1' });
  const ply = playerMove(s, { from: 'g5', to: 'g6' }, never);
  assert.equal(s.status, 'boss');
  // It rages and names the mate-in-1 you skipped (Qg7#, protected by your king).
  assert.equal(ply.skippedMate, 'Qg7#');
  assert.match(ply.speech, /Qg7#/);
  assert.doesNotMatch(ply.speech, /\{/);
});

test('stalemate mode: every preset has a mate and a stalemate, and only those are allowed', () => {
  for (const p of BOSS_RUSH) {
    const { mates, stalemates } = endingMoves(p.fen);
    assert.ok(mates.length && stalemates.length, p.name);
    assert.ok(stalemates.some((m) => m.from + m.to === p.solution), p.name + ' solution stalemates');
    const s = createMatch({ playerColor: 'w', fen: p.fen, mode: 'stalemate' });
    assert.match(s.speech, new RegExp(s.mateMove.replace('+', '\\+')), 'it begs you to play the mate');
    // Every movable piece/target is a mate or a stalemate; nothing else.
    for (const from of movablePieces(s)) for (const m of movesFrom(s, from)) assert.ok(s.allowed.has(m.from + m.to));
    const boring = new Chess(p.fen).moves({ verbose: true }).find((m) => !s.allowed.has(m.from + m.to));
    if (boring) assert.equal(playerMove(s, boring, never), null, 'other moves are refused');
  }
});

test('stalemate mode works as Black (mirrored presets)', () => {
  for (const p of BOSS_RUSH) {
    const fen = mirrorFen(p.fen);
    assert.equal(fen.split(' ')[1], 'b');
    const { mates, stalemates } = endingMoves(fen);
    assert.ok(mates.length && stalemates.length, p.name + ' mirrored');
    const s = createMatch({ playerColor: 'b', fen, mode: 'stalemate' });
    const st = stalemates[0];
    playerMove(s, { from: st.from, to: st.to }, never);
    assert.equal(s.status, 'boss', p.name);
  }
});

test('stalemate mode: checkmate = happy bot, stalemate = boss', () => {
  const happy = createMatch({ playerColor: 'w', fen: BOSS_RUSH[0].fen, mode: 'stalemate' });
  const ply = playerMove(happy, { from: 'g5', to: 'g7' }, never);
  assert.equal(happy.status, 'won');
  assert.match(ply.speech, /FINALLY|Thank you/);
  const boss = createMatch({ playerColor: 'w', fen: BOSS_RUSH[0].fen, mode: 'stalemate' });
  playerMove(boss, { from: 'g5', to: 'g6' }, never);
  assert.equal(boss.status, 'boss');
});

test('stalemating it by taking its queen: "WHY DID YOU KILL MY QUEEN?!"', () => {
  // Black king h8 + queen h6 (pawn on h7 blocks it); Qxh6 leaves the king with no moves, while Qg7#... is mate.
  const s = createMatch({ playerColor: 'w', fen: '7k/5K1p/7q/6Q1/8/8/8/8 w - - 0 40' });
  const ply = playerMove(s, { from: 'g5', to: 'h6' }, never);
  assert.equal(s.status, 'boss', s.fen);
  assert.ok(ply.skippedMate, 'there was a mate in one');
  assert.match(ply.speech, /KILL MY QUEEN/);
});

test('checkmating the bot is a win, and the bot denies it', () => {
  const s = createMatch({ playerColor: 'w', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1' });
  const ply = playerMove(s, { from: 'a1', to: 'a8' }, never);
  assert.equal(s.status, 'won');
  assert.equal(ply.accusation, 'mateDenial');
  assert.ok(ply.speech && ply.note);
});

test('bot checkmating you is a loss', () => {
  const s = createMatch({ playerColor: 'w', fen: 'r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1' });
  botMove(s, never);
  assert.equal(s.status, 'lost');
});

test('threefold repetition is a draw', () => {
  const s = createMatch({ playerColor: 'w', fen: '7k/8/8/8/8/8/8/KQ6 w - - 0 1' });
  s.positions.set('7k/8/8/8/8/8/1Q6/K7 b - -', 2);
  playerMove(s, { from: 'b1', to: 'b2' }, never);
  assert.equal(s.status, 'draw');
  assert.equal(s.reason, 'repetition');
});

test('phantom capture: bot brags, you lose nothing, then calls your move illegal', () => {
  const r = findBotKind('phantomCapture', 'confused', 'rb2k3/8/8/4N3/8/8/8/4K3 w - - 0 20', { from: 'e5', to: 'c4' });
  assert.ok(r, 'phantom capture happens');
  const { s, ply } = r;
  assert.equal(ply.san.replace('+', ''), 'Bxe5');
  assert.deepEqual(s.phantomTook, ['n']);
  assert.deepEqual(s.botTook, [], 'nothing really taken');
  assert.deepEqual(fenToBoard(s.fen).c4, { type: 'n', color: 'w' }, 'your knight is still on c4');
  assert.match(ply.note, /e5/);
  const yours = playerMove(s, { from: 'c4', to: 'd6' }, never);
  assert.equal(yours.accusation, 'resurrected');
  assert.match(yours.speech, /knight/i);
  assert.match(yours.note, /legal/);
});

test('still alive: after you capture, the dead piece moves away and you keep yours', () => {
  const r = findBotKind('stillAlive', 'overconfident', '4k3/8/8/8/3n4/4P3/8/4K3 w - - 0 20', { from: 'e3', to: 'd4' });
  assert.ok(r, 'still-alive happens');
  assert.equal(r.ply.steps[0].from, 'd4');
  assert.equal(r.ply.steps[0].ghost, true);
  assert.equal(fenToBoard(r.ply.fenAfter).d4.color, 'w', 'your pawn is still on d4');
});

test('veto: the blocked try is saved with what it tried, then a real move', () => {
  let found = null;
  const rng = mulberry32(3);
  for (let g = 0; g < 20 && !found; g++) {
    const s = createMatch({ playerColor: 'w', level: 'hallucination' });
    for (let n = 0; n < 80 && s.status === 'playing' && !found; n++) {
      if (isPlayerTurn(s)) {
        const moves = new Chess(s.fen, { skipValidation: true }).moves({ verbose: true });
        playerMove(s, moves[Math.floor(rng() * moves.length)], never);
      } else {
        const p = botMove(s, rng);
        if (p.veto) found = p;
      }
    }
  }
  assert.ok(found, 'a veto happens within a few games');
  assert.ok(found.veto.note.startsWith('It tried to'), found.veto.note);
  assert.ok(found.veto.speech && found.veto.san);
  assert.equal(found.kind, 'real');
});

test('resign', () => {
  const s = createMatch({ playerColor: 'w' });
  resign(s);
  assert.equal(s.status, 'resigned');
  assert.ok(s.speech);
});

test('lines: every level has every key, and placeholders fill', () => {
  const keys = Object.keys(BOT_LINES.overconfident).sort();
  for (const lvl of Object.keys(BOT_LINES)) assert.deepEqual(Object.keys(BOT_LINES[lvl]).sort(), keys, lvl);
  assert.match(botLine('overconfident', 'hallucinate.stillAlive', { san: 'Nf5', piece: 'knight' }), /Nf5/);
  assert.doesNotMatch(refLine('blindSpot', { piece: 'queen', blocker: 'pawn', sq: 'd7', to: 'd5' }), /\{/);
  assert.match(vetoNote('forgotMoved', 'givesCheck', { piece: 'bishop', sq: 'c8', real: 'g4' }), /^It tried to move its bishop from c8, but that bishop is really on g4\./);
  for (const k of ['stillAlive', 'phantomCapture', 'forgotMoved', 'wrongType', 'colorMixup', 'blindSpot', 'castlesAgain']) {
    assert.ok(REF_LINES[k] && REF_LINES.tried[k], k);
  }
});

test('fuzz: 60 random games end cleanly, every ply replays exactly from its steps, no unfilled text', () => {
  const rng = mulberry32(42);
  const levels = ['confused', 'overconfident', 'hallucination'];
  const tally = {};
  const kinds = {};
  for (let g = 0; g < 60; g++) {
    const s = createMatch({ level: levels[g % 3], playerColor: g % 2 ? 'w' : 'b' });
    let cheat = 0;
    for (let n = 0; n < 160 && s.status === 'playing'; n++) {
      let ply;
      if (isPlayerTurn(s)) {
        const moves = new Chess(s.fen, { skipValidation: true }).moves({ verbose: true });
        ply = playerMove(s, moves[Math.floor(rng() * moves.length)], rng);
      } else {
        ply = botMove(s, rng);
      }
      assert.ok(ply, 'a move happened: ' + s.fen);
      kinds[ply.kind] = (kinds[ply.kind] || 0) + 1;
      if (ply.by === 'bot' && ply.kind !== 'real') {
        const mat = (f) => { let v = 0; for (const p of Object.values(fenToBoard(f))) v += (p.color === s.botColor ? 1 : -1) * ({ p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }[p.type]); return v; };
        cheat += mat(ply.fenAfter) - mat(ply.fenBefore);
        assert.ok(cheat <= LEVELS[s.level].budget, `cheats netted ${cheat} > budget ${LEVELS[s.level].budget}`);
        assert.ok(!new Chess(ply.fenAfter, { skipValidation: true }).isCheck(), 'cheats never give real check');
      }
      const rebuilt = applyPlan(fenToBoard(ply.fenBefore), ply.steps);
      assert.deepEqual(rebuilt, fenToBoard(ply.fenAfter), `${ply.kind} ${ply.san}`);
      // ...and the undo animation (for reviewing moves backward) lands exactly on the position before.
      const undone = applyPlan(fenToBoard(ply.fenAfter), reverseSteps(ply.fenBefore, ply.steps));
      assert.deepEqual(undone, fenToBoard(ply.fenBefore), `undo ${ply.kind} ${ply.san}`);
      for (const t of [ply.speech, ply.note, ply.veto && ply.veto.speech, ply.veto && ply.veto.note]) {
        if (t) assert.doesNotMatch(t, /\{\w+\}|undefined/, t);
      }
      const board = s.fen.split(' ')[0];
      assert.ok((board.match(/K/g) || []).length === 1 && (board.match(/k/g) || []).length === 1, s.fen);
    }
    tally[s.status] = (tally[s.status] || 0) + 1;
  }
  console.log('  endings', JSON.stringify(tally));
  console.log('  move kinds', JSON.stringify(kinds));
  assert.ok(Object.keys(kinds).length >= 7, 'most hallucination kinds show up');
  assert.ok(!kinds.phantomPawn, 'phantom pawns are gone');
});
