import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { createMatch, playerMove, botMove, movesFrom, movablePieces, isPlayerTurn, chaosText } from '../src/match.js';
import { LINES, pickLine } from '../src/lines.js';

// Small seeded RNG so random games are repeatable.
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('player move updates fen, log and turn; illegal move is rejected', () => {
  const s = createMatch({ level: 'confused', playerColor: 'w' });
  assert.equal(isPlayerTurn(s), true);
  assert.equal(playerMove(s, { from: 'e2', to: 'e5' }), null);
  const m = playerMove(s, { from: 'e2', to: 'e4' });
  assert.equal(m.san, 'e4');
  assert.equal(isPlayerTurn(s), false);
  assert.deepEqual(s.log.at(-1), { by: 'player', text: 'e4', kind: 'real' });
});

test('movesFrom / movablePieces only work on your turn', () => {
  const s = createMatch({ playerColor: 'b' });
  assert.equal(movesFrom(s, 'e7').length, 0); // White (bot) moves first
  botMove(s, mulberry32(1));
  assert.ok(movesFrom(s, 'e7').length >= 1);
  assert.ok(movablePieces(s).has('g8'));
});

test('promotion picker choice is respected', () => {
  const s = createMatch({ playerColor: 'w', fen: '7k/P7/8/8/8/8/8/K7 w - - 0 1' });
  const m = playerMove(s, { from: 'a7', to: 'a8', promotion: 'n' });
  assert.equal(m.promotion, 'n');
});

test('stalemating the bot starts the boss fight', () => {
  const s = createMatch({ playerColor: 'w', fen: '7k/5K2/8/p5Q1/P7/8/1PP5/R7 w - - 0 1' });
  playerMove(s, { from: 'g5', to: 'g6' });
  assert.equal(s.status, 'boss');
  assert.equal(s.reason, 'stalemate');
});

test('checkmating the bot is a win', () => {
  const s = createMatch({ playerColor: 'w', fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1' });
  playerMove(s, { from: 'a1', to: 'a8' });
  assert.equal(s.status, 'won');
});

test('bot checkmating you is a loss', () => {
  // Bot (black) to move, Qh4# style: back-rank mate with Ra1 -> a8 mirrored.
  const s = createMatch({ playerColor: 'w', fen: 'r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1' });
  const noChaos = () => 0.99; // never roll chaos
  botMove(s, noChaos);
  assert.equal(s.status, 'lost');
});

test('bot stalemating you is a draw (chaos summon Q@b3)', () => {
  // Lone white king on a1, bot to move with only its king, so its only chaos kind is summon.
  // Scripted rolls: chaos yes (0.1) -> kind (only summon) -> queen (0.97) -> landing square b3 (0.265).
  const rolls = [0.1, 0.5, 0.97, 0.265];
  const rng = () => rolls.shift() ?? 0.5;
  const s = createMatch({ playerColor: 'w', fen: '7k/8/8/8/8/8/8/K7 b - - 0 40', level: 'hallucination' });
  const r = botMove(s, rng);
  assert.equal(chaosText(r.move), 'Q@b3');
  assert.equal(s.status, 'draw');
  assert.equal(s.reason, 'stalemate');
});

test('threefold repetition is a draw', () => {
  const s = createMatch({ playerColor: 'w', fen: '7k/8/8/8/8/8/8/KQ6 w - - 0 1' });
  // Pretend the position after Qb2 has already happened twice.
  s.positions.set('7k/8/8/8/8/8/1Q6/K7 b - -', 2);
  playerMove(s, { from: 'b1', to: 'b2' });
  assert.equal(s.status, 'draw');
  assert.equal(s.reason, 'repetition');
});

test('captures are tracked for both sides and feed the ghost pool', () => {
  const s = createMatch({ playerColor: 'w', fen: '4k3/8/8/3n4/4P3/8/8/4K3 w - - 0 1' });
  playerMove(s, { from: 'e4', to: 'd5' });
  assert.deepEqual(s.playerTook, ['n']);
  assert.deepEqual(s.botPool, ['n']);
});

test('chaosText formats each kind', () => {
  assert.equal(chaosText({ kind: 'summon', piece: 'q', from: null, to: 'b3' }), 'Q@b3');
  assert.equal(chaosText({ kind: 'selfCapture', piece: 'b', from: 'f8', to: 'g7', captured: 'p' }), 'Bf8xg7');
  assert.equal(chaosText({ kind: 'jump', piece: 'r', from: 'a8', to: 'a1', captured: 'r' }), 'Ra8xa1');
  assert.equal(chaosText({ kind: 'jump', piece: 'p', from: 'e7', to: 'e5', captured: null }), 'e7-e5');
});

test('pickLine fills {move} and avoids repeating', () => {
  const a = pickLine(LINES.real, { move: 'Nf3' }, () => 0);
  const b = pickLine(LINES.real, { move: 'Nf3' }, () => 0);
  assert.ok(a.includes('Nf3'));
  assert.notEqual(a, b);
});

test('fuzz: 60 random games at every level always end cleanly or keep going legally', () => {
  const rng = mulberry32(42);
  const levels = ['confused', 'overconfident', 'hallucination'];
  const tally = {};
  for (let g = 0; g < 60; g++) {
    const s = createMatch({ level: levels[g % 3], playerColor: g % 2 ? 'w' : 'b' });
    for (let ply = 0; ply < 160 && s.status === 'playing'; ply++) {
      if (isPlayerTurn(s)) {
        const moves = new Chess(s.fen, { skipValidation: true }).moves({ verbose: true });
        assert.ok(moves.length > 0, 'player has moves while playing: ' + s.fen);
        const m = moves[Math.floor(rng() * moves.length)];
        assert.ok(playerMove(s, m), 'legal move accepted');
      } else {
        const r = botMove(s, rng);
        assert.ok(r && r.move, 'bot always lands a move: ' + s.fen);
      }
      // Both kings always on the board.
      const board = s.fen.split(' ')[0];
      assert.ok(board.includes('K') && board.includes('k'), 'kings present: ' + s.fen);
    }
    tally[s.status] = (tally[s.status] || 0) + 1;
  }
  assert.ok(Object.keys(tally).length >= 2, JSON.stringify(tally));
});
