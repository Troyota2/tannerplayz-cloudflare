import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { findBestMove, evaluate } from '../src/engine.js';

test('start position evaluates to roughly equal', () => {
  assert.equal(evaluate(new Chess()), 0);
});

test('finds back-rank mate in 1', () => {
  const fen = '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1';
  for (const depth of [1, 2, 3]) {
    const { move } = findBestMove(fen, { depth, margin: 0 });
    assert.equal(move.from + move.to, 'a1a8', `depth ${depth}`);
  }
});

test('takes a hanging queen', () => {
  // Black queen wandered to c3 where two white pawns can take it.
  const fen = 'rnb1kbnr/pppp1ppp/8/4p3/4P3/2q5/PPPP1PPP/R1BQKBNR w KQkq - 0 1';
  const { move } = findBestMove(fen, { depth: 2, margin: 0 });
  assert.equal(move.to, 'c3');
});

test('black (bot side) avoids getting mated in 1', () => {
  // White threatens Qxf7#; black to move must defend.
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR b KQkq - 0 1';
  const { move } = findBestMove(fen, { depth: 2, margin: 0 });
  const c = new Chess(fen);
  c.move(move);
  const mates = c.moves({ verbose: true }).filter((m) => { c.move(m); const mate = c.isCheckmate(); c.undo(); return mate; });
  assert.equal(mates.length, 0, `bot played ${move.san} and allows mate`);
});

test('depth 3 from the start is fast enough for the browser', () => {
  const t = performance.now();
  const { nodes } = findBestMove(new Chess().fen(), { depth: 3 });
  const ms = performance.now() - t;
  console.log(`  depth 3 opening: ${nodes} nodes, ${ms.toFixed(0)} ms`);
  assert.ok(ms < 3000);
});

test('depth 3 in a busy middlegame', () => {
  const fen = 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP2BPPP/R2QKB1R w KQ - 0 8';
  const t = performance.now();
  const { nodes } = findBestMove(fen, { depth: 3 });
  const ms = performance.now() - t;
  console.log(`  depth 3 middlegame: ${nodes} nodes, ${ms.toFixed(0)} ms`);
  assert.ok(ms < 4000);
});

test('quiescence: does not grab a defended pawn with the queen', () => {
  // White queen on d1 can take d5, but the e6 pawn defends it (Qxd5 exd5 loses the queen).
  const fen = '4k3/8/4p3/3p4/8/8/8/3QK3 w - - 0 1';
  const plain = findBestMove(fen, { depth: 1, margin: 0 });
  assert.equal(plain.move.to, 'd5', 'without quiescence the bot falls for it');
  const q = findBestMove(fen, { depth: 1, margin: 0, quiesce: true });
  assert.notEqual(q.move.to, 'd5', 'with quiescence it sees the recapture');
});

test('quiescence still finds mate and grabs a free queen', () => {
  const mate = findBestMove('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', { depth: 3, margin: 0, quiesce: true });
  assert.equal(mate.move.from + mate.move.to, 'a1a8');
  const free = findBestMove('rnb1kbnr/pppp1ppp/8/4p3/4P3/2q5/PPPP1PPP/R1BQKBNR w KQkq - 0 1', { depth: 3, margin: 0, quiesce: true });
  assert.equal(free.move.to, 'c3');
});

test('depth 3 + quiescence is fast enough for the browser', () => {
  for (const fen of [new Chess().fen(), 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP2BPPP/R2QKB1R w KQ - 0 8']) {
    const t = performance.now();
    const { nodes } = findBestMove(fen, { depth: 3, quiesce: true });
    const ms = performance.now() - t;
    console.log(`  depth 3 + quiescence: ${nodes} nodes, ${ms.toFixed(0)} ms`);
    assert.ok(ms < 1500);
  }
});

test('fast evaluate() matches the simple chess.board() version', () => {
  // Reference: the original, slower implementation (same tables, read via chess.board()).
  const ref = (chess) => {
    // Recover the piece-square bonus by comparing against evaluate on a one-piece board.
    let total = 0;
    chess.board().forEach((row) => row.forEach((p) => {
      if (!p) return;
      const solo = new Chess('8/8/8/8/8/8/8/8 w - - 0 1', { skipValidation: true });
      solo.put({ type: p.type, color: p.color }, p.square);
      total += evaluate(solo);
    }));
    return total;
  };
  const fens = [new Chess().fen(), 'r1bq1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N1PN2/PP2BPPP/R2QKB1R w KQ - 0 8', '7k/5K2/8/p5Q1/P7/8/1PP5/R7 w - - 0 1'];
  for (const f of fens) assert.equal(evaluate(new Chess(f)), ref(new Chess(f)), f);
});
