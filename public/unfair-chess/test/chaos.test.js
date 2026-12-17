import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { generateChaosMoves, applyChaosMove, referee, pickChaosMove, chaosMaterialGain, GRACE_MOVES } from '../src/chaos.js';
import { botTurn } from '../src/bot.js';
import { fenToBoard } from '../src/board.js';

// Small seeded RNG so failures are reproducible.
function rngFrom(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
const START_BLACK = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

test('every chaos kind means what it says', () => {
  const { kinds } = generateChaosMoves(START_BLACK, 'b', ['n']);
  const board = fenToBoard(START_BLACK);
  assert.ok(kinds.jump.length > 0, 'rooks/bishops can jump their own pawns');
  for (const m of kinds.jump) assert.ok(!board[m.to] || board[m.to].color === 'w');
  for (const m of kinds.selfCapture) assert.equal(board[m.to].color, 'b');
  for (const m of kinds.selfCapture) assert.notEqual(board[m.to].type, 'k');
  for (const m of [...kinds.ghost, ...kinds.summon]) {
    assert.equal(m.from, null);
    assert.ok(!board[m.to] || (board[m.to].color === 'w' && board[m.to].type !== 'k'));
    if (m.piece === 'p') assert.ok(!['1', '8'].includes(m.to[1]));
  }
  assert.ok(kinds.ghost.every((m) => m.piece === 'n'));
  assert.equal(kinds.ignoreCheck.length, 0, 'not in check, so no ignore-check moves');
});

test('referee vetoes capturing the king', () => {
  // Black rook "jumps" its own pawn to take the white king on e1.
  const fen = '4k3/8/8/8/8/8/4p3/r3K3 b - - 0 1';
  const move = { kind: 'kingCapture', from: 'a1', to: 'e1', piece: 'r', captured: 'k' };
  assert.equal(referee(fen, move, 'b').reason, 'kingCapture');
});

test('referee vetoes ignoring check, allows legal-looking chaos', () => {
  // Black king e8 is in check from the white rook on e1.
  const fen = '4k3/8/8/8/8/8/8/K3R3 b - - 0 1';
  const { kinds, inCheck } = generateChaosMoves(fen, 'b', []);
  assert.ok(inCheck);
  assert.ok(kinds.ignoreCheck.length > 0);
  // Summoning a pawn on a3 doesn't block the check either.
  const summon = { kind: 'summon', from: null, to: 'a3', piece: 'p', captured: null };
  assert.equal(referee(fen, summon, 'b').reason, 'ignoredCheck');
  // Summoning a knight on e4 blocks the check, so it stands.
  const block = { kind: 'summon', from: null, to: 'e4', piece: 'n', captured: null };
  assert.equal(referee(fen, block, 'b').ok, true);
});

test('referee vetoes a chaos move that checkmates the player', () => {
  // White king h1 boxed in by its own pawns; black summons a rook on a1 = back-rank mate.
  const fen = '4k3/8/8/8/8/8/6PP/7K b - - 0 20'; // move 20: past the grace period
  const mate = { kind: 'summon', from: null, to: 'a1', piece: 'r', captured: null };
  assert.equal(referee(fen, mate, 'b').reason, 'illegalMate');
  // A summoned rook that only gives check is allowed.
  const fen2 = '4k3/8/8/8/8/8/7P/7K b - - 0 20';
  assert.equal(referee(fen2, mate, 'b').ok, true);
});

test('grace period: no big chaos gains in the bot\'s first 8 moves, allowed after', () => {
  const summonQueen = { kind: 'summon', from: null, to: 'd5', piece: 'q', captured: null };
  const early = '4k3/8/8/8/8/8/8/4K3 b - - 0 3';
  const late = '4k3/8/8/8/8/8/8/4K3 b - - 0 9';
  assert.equal(referee(early, summonQueen, 'b').reason, 'tooEarly');
  assert.equal(referee(late, summonQueen, 'b').ok, true);
  // Small stuff is fine early: summoning a pawn, or a bishop (3 points).
  assert.equal(referee(early, { ...summonQueen, piece: 'p' }, 'b').ok, true);
  assert.equal(referee(early, { ...summonQueen, piece: 'b' }, 'b').ok, true);
  // A ghost knight that also captures a rook = 8 points: vetoed early.
  const ghostGrab = { kind: 'ghost', from: null, to: 'a1', piece: 'n', captured: 'r' };
  assert.equal(referee('4k3/8/8/8/8/8/8/R3K3 b - - 0 2', ghostGrab, 'b').reason, 'tooEarly');
  // Self-captures lose material, so they're always allowed.
  assert.equal(chaosMaterialGain({ kind: 'selfCapture', from: 'a8', to: 'a7', piece: 'r', captured: 'p' }), -1);
});

test('chaos pawn reaching the last rank becomes a queen', () => {
  const fen = '4k3/8/8/8/8/8/p7/4K3 b - - 0 1';
  const after = applyChaosMove(fen, { kind: 'jump', from: 'a2', to: 'a1', piece: 'p' }, 'b');
  assert.equal(fenToBoard(after).a1.type, 'q');
  assert.equal(after.split(' ')[1], 'w');
});

test('castling rights drop when chaos moves a rook off its square', () => {
  const after = applyChaosMove(START_BLACK, { kind: 'jump', from: 'h8', to: 'h3', piece: 'r' }, 'b');
  assert.equal(after.split(' ')[2], 'KQq');
});

test('fuzz: 300 chaotic games never crash or lose a king', () => {
  const rng = rngFrom(42);
  const seen = { chaos: 0, veto: 0, real: 0 };
  const kindsSeen = new Set();
  const vetoReasons = {};
  for (let g = 0; g < 300; g++) {
    let fen = new Chess().fen();
    let captured = [];
    let lastType = null;
    const lastBotEvent = () => lastType;
    for (let ply = 0; ply < 60; ply++) {
      const chess = new Chess(fen, { skipValidation: true });
      const moves = chess.moves({ verbose: true });
      if (moves.length === 0) break;
      const moverWasBot = chess.turn() === 'b';
      if (chess.turn() === 'w') {
        const m = moves[Math.floor(rng() * moves.length)];
        if (m.captured) captured.push(m.captured);
        chess.move(m);
        fen = chess.fen();
      } else {
        // depth 1 here just to keep the fuzz quick; chaos is what's under test
        const res = botTurn(fen, { chaos: 0.6, depth: 1, margin: 30 }, captured, rng);
        for (const e of res.events) {
          seen[e.type]++;
          if (e.move.kind) kindsSeen.add(e.move.kind);
          if (e.type === 'chaos' && Number(fen.split(' ')[5]) <= GRACE_MOVES) {
            assert.ok(chaosMaterialGain(e.move) <= 3, `big chaos gain in grace period: ${JSON.stringify(e.move)}`);
          }
          if (e.type === 'veto') vetoReasons[e.reason] = (vetoReasons[e.reason] || 0) + 1;
        }
        fen = res.fen;
        captured = res.captured;
        lastType = res.events[res.events.length - 1].type;
      }
      if (moverWasBot && new Chess(fen, { skipValidation: true }).isCheckmate()) {
        // Only a REAL move may deliver mate to the player.
        assert.equal(lastBotEvent(), 'real', `chaos checkmated the player: ${fen}`);
      }
      const board = fenToBoard(fen);
      const kings = Object.values(board).filter((p) => p.type === 'k');
      assert.equal(kings.filter((k) => k.color === 'w').length, 1, `white king missing: ${fen}`);
      assert.equal(kings.filter((k) => k.color === 'b').length, 1, `black king missing: ${fen}`);
      // Whoever is NOT to move must never be left in check (that's what the referee prevents).
      const c = new Chess(fen, { skipValidation: true });
      const notToMove = c.turn() === 'w' ? 'b' : 'w';
      const ksq = Object.keys(board).find((s) => board[s].type === 'k' && board[s].color === notToMove);
      assert.ok(!c.isAttacked(ksq, c.turn()), `side not to move is in check: ${fen}`);
    }
  }
  console.log('  events:', seen, 'vetoes:', vetoReasons, 'chaos kinds seen:', [...kindsSeen].join(', '));
  for (const k of ['jump', 'selfCapture', 'ghost', 'summon', 'kingCapture']) assert.ok(kindsSeen.has(k), k);
  assert.ok(seen.veto > 0);
});

test('pickChaosMove returns something on a normal board', () => {
  assert.ok(pickChaosMove(START_BLACK, 'b', [], rngFrom(1)));
});
