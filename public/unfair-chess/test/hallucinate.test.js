import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { generateHallucinations, applyPlan, fenAfterPlan, referee, pickHallucination, reach, annotate } from '../src/hallucinate.js';
import { fenToBoard } from '../src/board.js';

const after = (fen, cand) => fenToBoard(fenAfterPlan(fen, cand.steps));
const find = (list, pred) => { const c = list.find(pred); assert.ok(c, 'candidate exists'); return c; };

test('stillAlive: the knight you captured on d4 moves away, your pawn stays', () => {
  const fenBefore = '4k3/8/8/8/3n4/4P3/8/4K3 w - - 0 20';
  const fen = '4k3/8/8/8/3P4/8/8/4K3 b - - 0 20';
  const all = generateHallucinations({ fen, lastPlayer: { from: 'e3', to: 'd4', piece: 'p', captured: 'n', fenBefore } });
  const c = find(all.stillAlive, (x) => x.to === 'f5');
  assert.equal(c.san, 'Nf5');
  const b = after(fen, c);
  assert.deepEqual(b.d4, { type: 'p', color: 'w' });
  assert.deepEqual(b.f5, { type: 'n', color: 'b' });
  assert.equal(c.steps[0].ghost, true);
});

test('phantomCapture: bishop "takes" your knight where it used to be, you lose nothing', () => {
  const fenBefore = 'rb2k3/8/8/4N3/8/8/8/4K3 w - - 0 20';
  const fen = 'rb2k3/8/8/8/2N5/8/8/4K3 b - - 0 20';
  const all = generateHallucinations({ fen, lastPlayer: { from: 'e5', to: 'c4', piece: 'n', captured: null, fenBefore } });
  const c = find(all.phantomCapture, (x) => x.from === 'b8');
  assert.equal(c.san, 'Bxe5');
  assert.equal(c.phantomTook, 'n');
  const b = after(fen, c);
  assert.deepEqual(b.e5, { type: 'b', color: 'b' });
  assert.deepEqual(b.c4, { type: 'n', color: 'w' }, 'your knight is still there');
  assert.equal(c.steps[0].type, 'appear');
  assert.equal(c.steps[0].phantom, true);
});

test('forgotMoved: bishop that went c8-g4 "moves from c8": it vanishes from g4 and lands on e6', () => {
  const fen = '4k3/8/8/8/6b1/8/8/4K3 b - - 0 20';
  const all = generateHallucinations({ fen, botTrail: [{ from: 'c8', to: 'g4', type: 'b' }] });
  const c = find(all.forgotMoved, (x) => x.from === 'c8' && x.to === 'e6');
  assert.equal(c.san, 'Be6');
  assert.deepEqual(c.steps[0], { type: 'remove', sq: 'g4' });
  const b = after(fen, c);
  assert.equal(b.g4, undefined, 'gone from where it really was');
  assert.deepEqual(b.e6, { type: 'b', color: 'b' });
  assert.equal(Object.values(b).filter((p) => p.type === 'b').length, 1, 'still only one bishop');
  assert.equal(all.forgotMoved.filter((x) => x.from === 'c8' && x.to === 'e6').length, 1, 'trail + home square not doubled');
});

test('forgotMoved: also "remembers" pieces on their starting squares', () => {
  const fen = 'rnbqk2r/pppp1ppp/5n2/4p3/1b2P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 4'; // bishop went f8 -> b4
  const c = find(generateHallucinations({ fen }).forgotMoved, (x) => x.from === 'f8');
  assert.equal(c.vars.real, 'b4');
});

test('wrongType: the bishop on c8 moves like a knight and is called a knight', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const all = generateHallucinations({ fen });
  const c = find(all.wrongType, (x) => x.from === 'c8' && x.to === 'd6');
  assert.equal(c.san, 'Nd6');
  assert.equal(after(fen, c).d6.type, 'b', 'still really a bishop');
  assert.equal(c.steps[0].arc, true);
});

test('colorMixup: queen takes its own pawn, says it took yours', () => {
  const fen = new Chess().fen().replace(' w ', ' b ');
  const c = find(generateHallucinations({ fen }).colorMixup, (x) => x.from === 'd8' && x.to === 'd7');
  assert.equal(c.san, 'Qxd7');
  assert.equal(c.target, 'p');
  assert.equal(after(fen, c).d7.type, 'q');
});

test('blindSpot: queen slides through its own pawn, note names the pawn', () => {
  const fen = new Chess().fen().replace(' w ', ' b ');
  const c = find(generateHallucinations({ fen }).blindSpot, (x) => x.from === 'd8' && x.to === 'd5');
  assert.equal(c.san, 'Qd5');
  assert.match(c.note, /pawn on d7/);
});

test('castlesAgain: king that already moved "castles" anyway', () => {
  const fen = '5k1r/8/8/8/8/8/8/4K3 b - - 0 20';
  const c = find(generateHallucinations({ fen }).castlesAgain, (x) => x.san === 'O-O');
  const b = after(fen, c);
  assert.equal(b.g8.type, 'k');
  assert.equal(b.f8.type, 'r');
  assert.match(c.note, /king already moved/);
});

test('referee: vetoes capturing the king', () => {
  const fen = '4k3/4q3/8/8/8/8/4P3/4K3 b - - 0 20';
  const c = find(generateHallucinations({ fen }).kingCapture, (x) => x.to === 'e1');
  assert.equal(referee(fen, c).reason, 'kingCapture');
});

test('referee: too much material in the first 8 moves is vetoed, fine later', () => {
  // You took its queen on d4; "still alive" would give it all 9 points back.
  const mk = (n) => {
    const fen = `4k3/8/8/8/3P4/8/8/4K3 b - - 0 ${n}`;
    const lp = { from: 'e3', to: 'd4', piece: 'p', captured: 'q', fenBefore: `4k3/8/8/8/3q4/4P3/8/4K3 w - - 0 ${n}` };
    return [fen, generateHallucinations({ fen, lastPlayer: lp }).stillAlive.find((x) => x.to === 'a7')];
  };
  const [early, c1] = mk(3);
  const [late, c2] = mk(20);
  assert.equal(referee(early, c1).reason, 'tooEarly');
  assert.equal(referee(late, c2).ok, true);
});

test('referee: ignoring check is vetoed', () => {
  // Black king in check from the rook on e1; the bishop moves like a knight instead.
  const fen = 'b3k3/8/8/8/8/8/8/2K1R3 b - - 0 20';
  const c = find(generateHallucinations({ fen }).wrongType, (x) => x.from === 'a8');
  assert.equal(referee(fen, c).reason, 'ignoredCheck');
});

test('referee: an illegal move that checkmates you is vetoed', () => {
  // Rook slides through its own pawn on a7 to a1: back-rank mate. Vetoed.
  const fen = 'r3k3/p7/8/8/8/8/6PP/7K b - - 0 20';
  const c = find(generateHallucinations({ fen }).blindSpot, (x) => x.from === 'a8' && x.to === 'a1');
  assert.equal(referee(fen, c).reason, 'illegalMate');
});

test('referee: an illegal move that just gives check is vetoed', () => {
  // Queen slides through its own pawn on d7 to d2, next to your king.
  const fen = '3qk3/3p4/8/8/8/8/8/3K4 b - - 0 20';
  const c = find(generateHallucinations({ fen }).blindSpot, (x) => x.from === 'd8' && x.to === 'd2');
  assert.equal(referee(fen, c).reason, 'givesCheck');
});

test('annotate: it THINKS it gives check through a blocker (fake check)', () => {
  // Bishop "is a knight": c8 -> d6... the bishop on d6 looks at h2 through nothing; use rook instead:
  // Rook on a5 slides through its own pawn on a4 to a3; from a3 it "sees" your king on h3 past your pawn on e3.
  const fen = '4k3/8/8/r7/p7/4P2K/8/8 b - - 0 20';
  const c = annotate(fen, find(generateHallucinations({ fen }).blindSpot, (x) => x.from === 'a5' && x.to === 'a3'));
  assert.equal(referee(fen, c).ok, true, 'not a real check');
  assert.equal(c.fakeCheck, true);
  assert.equal(c.gain, 0);
  assert.equal(c.takesReal, false);
});

test('aimed picks never capture your real pieces, and respect the budget', () => {
  const level = { kinds: { blindSpot: 1, wrongType: 1, colorMixup: 1 }, aim: 1 };
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 0 20';
  for (let i = 0; i < 40; i++) {
    const c = pickHallucination({ fen }, level, Math.random, { budget: 0 });
    if (!c) continue;
    assert.ok(c.gain <= 0, 'within budget');
    if (c.aimed) {
      assert.equal(c.takesReal, false);
      assert.equal(referee(fen, c).ok, true);
    }
  }
});

test('reach: knight pattern and slider jumps', () => {
  const b = fenToBoard(new Chess().fen());
  assert.deepEqual(reach(b, 'g1', 'n', 'w').map((t) => t.to).sort(), ['e2', 'f3', 'h3']);
  const d5 = reach(b, 'd1', 'q', 'w').find((t) => t.to === 'd5');
  assert.equal(d5.jumped, 1);
  assert.equal(d5.blocker, 'd2');
});

test('fuzz: every hallucination of every kind keeps both kings and loads in chess.js', () => {
  const rng = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  const kinds = { stillAlive: 1, phantomCapture: 1, forgotMoved: 1, wrongType: 1, colorMixup: 1, blindSpot: 1, castlesAgain: 1, kingCapture: 1 };
  let fen = new Chess().fen();
  let lastPlayer = null;
  let applied = 0;
  for (let ply = 0; ply < 400; ply++) {
    const chess = new Chess(fen, { skipValidation: true });
    if (chess.isGameOver() || ply % 60 === 0) { fen = new Chess().fen(); lastPlayer = null; continue; }
    if (chess.turn() === 'w') {
      const moves = chess.moves({ verbose: true });
      const m = moves[Math.floor(rng() * moves.length)];
      lastPlayer = { from: m.from, to: m.to, piece: m.piece, captured: m.captured || null, fenBefore: fen };
      chess.move(m);
      fen = chess.fen();
    } else {
      const c = pickHallucination({ fen, lastPlayer, botTrail: [] }, { kinds, aim: 0 }, rng);
      const v = c && referee(fen, c);
      if (v && v.ok) {
        fen = v.fen;
        applied++;
      } else {
        const moves = chess.moves({ verbose: true });
        chess.move(moves[Math.floor(rng() * moves.length)]);
        fen = chess.fen();
      }
      const board = fen.split(' ')[0];
      assert.equal((board.match(/K/g) || []).length, 1, fen);
      assert.equal((board.match(/k/g) || []).length, 1, fen);
      new Chess(fen, { skipValidation: true }).moves();
    }
  }
  assert.ok(applied > 30, `applied ${applied}`);
});
