import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { generateHallucinations, applyPlan, fenAfterPlan, referee, pickHallucination, reach } from '../src/hallucinate.js';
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

test('forgotMoved: bishop that went c8-g4 moves from c8 again, now there are two', () => {
  const fen = '4k3/8/8/8/6b1/8/8/4K3 b - - 0 20';
  const all = generateHallucinations({ fen, botTrail: [{ from: 'c8', to: 'g4', type: 'b' }] });
  const c = find(all.forgotMoved, (x) => x.to === 'e6');
  assert.equal(c.san, 'Be6');
  const b = after(fen, c);
  assert.ok(b.g4 && b.e6 && b.g4.type === 'b' && b.e6.type === 'b');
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

test('phantomPawn: a queen appears on the last rank with promotion notation', () => {
  const fen = '4k3/8/8/8/8/8/8/R3K3 b - - 0 20';
  const all = generateHallucinations({ fen });
  const empty = find(all.phantomPawn, (x) => x.to === 'c1' && x.piece === 'q');
  assert.equal(empty.san, 'c1=Q');
  const cap = find(all.phantomPawn, (x) => x.to === 'a1' && x.piece === 'q');
  assert.equal(cap.san, 'bxa1=Q');
  assert.deepEqual(after(fen, cap).a1, { type: 'q', color: 'b' });
  assert.ok(!all.phantomPawn.some((x) => x.to === 'e1'), 'never on the king');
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
  const early = '4k3/8/8/8/8/8/8/R3K3 b - - 0 3';
  const late = '4k3/8/8/8/8/8/8/R3K3 b - - 0 20';
  const q = (fen) => generateHallucinations({ fen }).phantomPawn.find((x) => x.to === 'c1' && x.piece === 'q');
  assert.equal(referee(early, q(early)).reason, 'tooEarly');
  assert.equal(referee(late, q(late)).ok, true);
});

test('referee: ignoring check is vetoed', () => {
  // Black king in check from the rook on e1; a phantom queen on a1 does nothing about it.
  const fen = '4k3/8/8/8/8/8/8/2K1R3 b - - 0 20';
  const c = generateHallucinations({ fen }).phantomPawn.find((x) => x.to === 'a1');
  assert.equal(referee(fen, c).reason, 'ignoredCheck');
});

test('referee: a hallucination that checkmates you is vetoed', () => {
  // White king h1 boxed in by its own pawns; a phantom queen on a1... is mate. Vetoed.
  const fen = '4k3/8/8/8/8/8/6PP/7K b - - 0 20';
  const c = generateHallucinations({ fen }).phantomPawn.find((x) => x.to === 'a1' && x.piece === 'q');
  assert.equal(referee(fen, c).reason, 'illegalMate');
});

test('aimed picks only return moves the referee allows', () => {
  const level = { kinds: { blindSpot: 1 }, aim: 1 };
  const fen = new Chess().fen().replace(' w ', ' b ');
  for (let i = 0; i < 20; i++) {
    const c = pickHallucination({ fen }, level, Math.random, () => Math.random());
    assert.ok(c.aimed);
    assert.equal(referee(fen, c).ok, true);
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
  const kinds = { stillAlive: 1, phantomCapture: 1, forgotMoved: 1, wrongType: 1, colorMixup: 1, blindSpot: 1, phantomPawn: 1, castlesAgain: 1, kingCapture: 1 };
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
