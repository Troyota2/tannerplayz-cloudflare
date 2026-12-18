import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  startBoss, bossFromFen, layoutLife, retryLife, tannerMoves, playerMoves, applyPlayerMove,
  tannerTurn, currentForm, lifeConfig, LIVES, PLAYER_ARMY,
  checkers, inCheck, checkPlayerStatus, chargeSize, GROW_EVERY, kingSquare, safeTannerMoves, isPromotion, kingShare, dangerSquares, pieceDangerSquares, BURN_AT, rankFromPlayer, isBurnt, burnRank, checksTanner,
} from '../src/tanner.js';
import { sqToXY } from '../src/board.js';
import { BOSS_RUSH } from '../src/presets.js';

function rngFrom(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}
const always = (v) => () => v;
const countBy = (arr) => arr.reduce((m, x) => ((m[x] = (m[x] || 0) + 1), m), {});

test('Boss Rush presets: the solution stalemates', () => {
  for (const p of BOSS_RUSH) {
    const c = new Chess(p.fen);
    assert.ok(!c.isCheck(), `${p.name}: bot already in check`);
    c.move({ from: p.solution.slice(0, 2), to: p.solution.slice(2, 4) });
    assert.ok(c.isStalemate(), `${p.name}: solution is not stalemate`);
  }
});

test('layouts: 3000 random boards per life all follow the fairness rules', () => {
  const rng = rngFrom(5);
  for (let life = 1; life <= LIVES.length; life++) {
    for (let i = 0; i < 1000; i++) {
      const s = startBoss('b', rng);
      s.life = life;
      layoutLife(s, rng);
      const pieces = Object.entries(s.board);
      const mine = pieces.filter(([, p]) => p.color === 'w').map(([, p]) => p.type);
      assert.deepEqual(countBy(mine), countBy(PLAYER_ARMY), 'same army every life');
      assert.equal(pieces.filter(([, p]) => p.frozen).length, lifeConfig(s).frozen);
      assert.equal(pieces.filter(([, p]) => p.type === 't').length, 1);
      for (const [sq, p] of pieces) {
        const y = sqToXY(sq)[1];
        if (p.type === 'p') assert.ok(y !== 0 && y !== 7, `pawn on back rank ${sq}`);
        if (p.color === 'w' && p.type === 'p') assert.ok(y === 3 || y === 4, `your pawn not on rank 4/5 ${sq}`);
        else if (p.color === 'w') assert.ok(y <= 2, `your piece outside home ranks ${sq}`);
        else if (p.type === 't') assert.ok(y >= 6, `Tanner too close ${sq}`);
        else assert.ok(y >= 5, `his piece on your side ${sq}`);
      }
      const pawnRanks = pieces.filter(([, p]) => p.color === 'w' && p.type === 'p').map(([sq]) => sqToXY(sq)[1]).sort();
      assert.deepEqual(pawnRanks, [3, 3, 4, 4], '2 pawns on rank 4, 2 on rank 5');
      assert.ok(!playerMoves(s).some((m) => m.to === s.tanner), 'Tanner capturable on move 1');
      assert.ok(safeTannerMoves(s).length >= 2, 'Tanner starts with at least 2 safe moves');
      assert.deepEqual(s.marked, []);
      assert.equal(s.formIndex, 0);
    }
  }
});

test('form cycle is rook -> knight -> bishop -> rook', () => {
  const s = bossFromFen('8/8/8/3k4/8/8/8/K7 w - - 0 1', 'b');
  const forms = [];
  for (let i = 0; i < 4; i++) { forms.push(currentForm(s)); tannerTurn(s, always(0.99)); }
  assert.deepEqual(forms, ['r', 'n', 'b', 'r']);
});

test('rook form is blocked by pieces; knight form jumps; never takes the king or own pieces', () => {
  const s = bossFromFen('8/8/8/3p4/3k4/8/3R4/3K4 w - - 0 1', 'b');
  const rook = tannerMoves(s);
  assert.ok(rook.includes('d3') && rook.includes('d2'));
  assert.ok(!rook.includes('d1'));
  assert.ok(!rook.includes('d5') && !rook.includes('d6'));
  s.formIndex = 1;
  assert.deepEqual(tannerMoves(s).sort(), ['b3', 'b5', 'c2', 'c6', 'e2', 'e6', 'f3', 'f5']);
  const s2 = bossFromFen('8/8/8/8/3k4/8/2K5/8 w - - 0 1', 'b');
  s2.formIndex = 1;
  assert.ok(!tannerMoves(s2).includes('c2'));
});

test('frozen pieces block your moves and can be captured', () => {
  const s = bossFromFen('8/8/8/8/3k4/3p4/8/3RK3 w - - 0 1', 'b');
  const moves = playerMoves(s).filter((m) => m.from === 'd1');
  assert.ok(moves.some((m) => m.to === 'd3' && m.captured === 'p'));
  assert.ok(!moves.some((m) => m.to === 'd4'));
});

test('hitting Tanner: lives 1 and 2 reshuffle to a harder life, life 3 wins', () => {
  const rng = rngFrom(3);
  const s = bossFromFen('8/8/8/8/3k4/8/8/3RK3 w - - 0 1', 'b');
  const r1 = applyPlayerMove(s, playerMoves(s).find((m) => m.to === 'd4'), rng);
  assert.deepEqual(r1, { hit: true, livesLeft: 2, fizzled: false });
  assert.equal(s.life, 2);
  assert.equal(s.status, 'playing');
  assert.equal(Object.values(s.board).filter((p) => p.frozen).length, LIVES[1].frozen);
  // Fake a capturable Tanner on the new board for the next two hits.
  for (const expectLeft of [1, 0]) {
    const t = bossFromFen('8/8/8/8/3k4/8/8/3RK3 w - - 0 1', 'b', s.life);
    Object.assign(s, { board: t.board, tanner: t.tanner, shield: 0 }); // skip the new life's spawn shield
    const r = applyPlayerMove(s, playerMoves(s).find((m) => m.to === 'd4'), rng);
    assert.equal(r.livesLeft, expectLeft);
  }
  assert.equal(s.status, 'won');
  assert.equal(s.life, 3);
});

test('a hit clears any marked laser squares', () => {
  const s = bossFromFen('8/8/8/8/3k4/8/8/3RK3 w - - 0 1', 'b');
  s.marked = ['a1', 'b1', 'c1', 'd1', 'e1'];
  applyPlayerMove(s, playerMoves(s).find((m) => m.to === 'd4'), rngFrom(1));
  assert.deepEqual(s.marked, []);
});

test('checkmate: laser on your king and every escape covered = you lose; retry keeps the life', () => {
  // King a1 (+ a stuck pawn); crosshairs on a1, a2, b1, b2; Tanner far away (not attacking).
  const s = bossFromFen('8/8/8/3p3k/3P4/8/8/K7 w - - 0 1', 'b', 2);
  s.marked = ['a1', 'a2', 'b1', 'b2'];
  assert.deepEqual(checkers(s), ['laser']);
  assert.equal(playerMoves(s).length, 0);
  assert.equal(checkPlayerStatus(s), 'lost');
  assert.equal(s.reason, 'checkmate');
  retryLife(s, rngFrom(9));
  assert.equal(s.status, 'playing');
  assert.equal(s.life, 2);
  assert.equal(Object.values(s.board).filter((p) => p.color === 'w').length, PLAYER_ARMY.length);
});

test('stalemate: no legal moves while NOT in check also loses the life', () => {
  const s = bossFromFen('8/8/8/3p3k/3P4/8/8/K7 w - - 0 1', 'b');
  s.marked = ['a2', 'b1', 'b2'];
  assert.equal(inCheck(s), false);
  assert.equal(checkPlayerStatus(s), 'lost');
  assert.equal(s.reason, 'stalemate');
});

test("check from Tanner's NEXT form: you must get out of it", () => {
  // Tanner on d8; his current form index 0 = rook -> d-file to your king on d1 is open.
  const s = bossFromFen('3k4/8/8/8/8/8/P7/3K4 w - - 0 1', 'b');
  assert.deepEqual(checkers(s), ['tanner']);
  const moves = playerMoves(s);
  assert.ok(moves.length > 0);
  assert.ok(moves.every((m) => m.piece === 'k' && m.to[0] !== 'd'), 'only king moves off the d-file');
});

test('checking Tanner makes his armed lasers fizzle (and is a legal way out of a laser check)', () => {
  // Your king on a1 is under a crosshair. Rook a2-a8? No: rook b2 -> b8 attacks Tanner on h8 along rank 8.
  const s = bossFromFen('7k/8/8/8/8/8/1R6/K7 w - - 0 1', 'b');
  s.formIndex = 1; // knight form: Tanner on h8 doesn't reach a1
  s.marked = ['a1', 'a2', 'b1'];
  assert.deepEqual(checkers(s), ['laser']);
  const check = playerMoves(s).find((m) => m.from === 'b2' && m.to === 'b8');
  assert.ok(check, 'a rook move that checks Tanner is legal even though the king stays on a crosshair');
  const res = applyPlayerMove(s, check, rngFrom(1));
  assert.equal(res.fizzled, true);
  assert.deepEqual(s.marked, []);
});

test("spawn shield: you can't capture Tanner during your first 2 moves of a life", () => {
  const s = bossFromFen('8/8/8/8/3k4/8/8/3RK3 w - - 0 1', 'b');
  s.shield = 2;
  assert.ok(!playerMoves(s).some((m) => m.to === s.tanner), 'shielded');
  applyPlayerMove(s, playerMoves(s).find((m) => m.piece === 'k'), rngFrom(1));
  applyPlayerMove(s, playerMoves(s).find((m) => m.piece === 'k'), rngFrom(1));
  assert.equal(s.shield, 0);
  assert.ok(playerMoves(s).some((m) => m.to === s.tanner), 'shield gone after 2 moves');
  const fresh = startBoss('b', rngFrom(2));
  assert.equal(fresh.shield, 2, 'every life starts shielded');
});

test('promotion: you pick the piece', () => {
  const s = bossFromFen('7k/P7/8/8/8/8/8/K7 w - - 0 1', 'b');
  s.formIndex = 1;
  const m = playerMoves(s).find((x) => x.from === 'a7' && x.to === 'a8');
  assert.ok(isPromotion(s, m));
  applyPlayerMove(s, { ...m, promotion: 'n' }, rngFrom(1));
  assert.equal(s.board.a8.type, 'n');
});

test('early in a round the lasers never target your king; later they do', () => {
  assert.equal(kingShare(1), 0);
  assert.equal(kingShare(4), 0);
  assert.ok(kingShare(5) > 0 && kingShare(7) > kingShare(5));
  // 300 early charges: the king's square is never marked.
  const rng = rngFrom(4);
  for (let i = 0; i < 300; i++) {
    const s = startBoss('b', rng);
    for (let t = 0; t < 4 && s.status === 'playing'; t++) {
      tannerTurn(s, rng);
      assert.ok(!s.marked.includes(kingSquare(s)), 'king targeted on Tanner turn ' + s.turns);
      const moves = playerMoves(s).filter((m) => m.to !== s.tanner);
      if (!moves.length) break;
      applyPlayerMove(s, moves[Math.floor(rng() * moves.length)], rng);
    }
  }
});

test("danger squares: Tanner's next-form moves plus what awake pieces attack", () => {
  const s = bossFromFen('k6r/8/8/8/8/8/8/3t3K w - - 0 1'.replace('3t', '3k'), 'b');
  // (black king on d1 becomes Tanner; rook h8 frozen)
  const before = dangerSquares(s);
  assert.ok(!before.has('h5'), 'frozen rook: no danger');
  s.board.h8.frozen = false; s.board.h8.awake = true;
  assert.ok(dangerSquares(s).has('h5'), 'awake rook: its file is dangerous');
  for (const sq of tannerMoves(s)) assert.ok(dangerSquares(s).has(sq));
});

test('arena: your back rank burns at turn 10 after a warning; pieces on it fall off', () => {
  const s = bossFromFen('3k4/8/8/8/8/8/1P6/R3K3 w - - 0 1', 'b');
  s.turns = BURN_AT[0] - 4;
  let ev = tannerTurn(s, rngFrom(1));
  assert.ok(ev.some((e) => e.type === 'burnWarn' && e.rank === 0 && e.squares.includes('a1') && e.turns === 3));
  s.turns = BURN_AT[0] - 1;
  s.marked = [];
  applyPlayerMove(s, { from: 'e1', to: 'e2' }, rngFrom(1)); // king steps off; rook stays
  ev = tannerTurn(s, rngFrom(1));
  const burn = ev.find((e) => e.type === 'burn');
  assert.ok(burn && burn.fallen.some((f) => f.square === 'a1') && !burn.kingFell);
  assert.equal(s.board.a1, undefined);
  assert.ok(isBurnt(s, 'h1') && !isBurnt(s, 'h2'));
  assert.ok(playerMoves(s).every((m) => !isBurnt(s, m.to)), 'nobody can enter the fire');
  assert.ok(tannerMoves(s).every((sq) => !isBurnt(s, sq)));
});

test('arena: if your king is on the rank when it burns, you lose the life', () => {
  const s = bossFromFen('3k4/8/8/8/8/8/8/4K3 w - - 0 1', 'b');
  s.turns = BURN_AT[0] - 1;
  tannerTurn(s, rngFrom(2));
  assert.equal(s.status, 'lost');
  assert.equal(s.reason, 'burned');
});

test('arena burns from the player\'s side when you play Black too', () => {
  const s = bossFromFen('4k3/8/8/8/8/8/8/3K4 b - - 0 1', 'w');
  s.playerColor = 'b'; s.botColor = 'w';
  assert.equal(rankFromPlayer(s, 'e8'), 0);
  assert.ok(burnRank(s, 0).every((sq) => sq[1] === '8'));
});

test("your king next to Tanner fizzles his lasers and can capture him", () => {
  const s = bossFromFen('8/8/8/8/3k4/3K4/P7/8 w - - 0 1', 'b');
  assert.equal(checksTanner(s), true, 'king next to him');
  assert.ok(playerMoves(s).some((m) => m.to === 'd4' && m.piece === 'k'), 'king can take Tanner');
  s.board.a4 = { type: 'r', color: 'w' };
  assert.equal(checksTanner(s), true, 'rook on the 4th rank');
});

test('charges grow the longer a life lasts', () => {
  const s = bossFromFen('7k/8/8/8/8/8/PPPP4/K7 w - - 0 1', 'b', 1);
  s.turns = 0;
  assert.equal(chargeSize(s), LIVES[0].laserSquares);
  s.turns = GROW_EVERY * 2;
  assert.equal(chargeSize(s), LIVES[0].laserSquares + 2);
});

test('laser timing: charge, fire, cooldown turn, then can charge again', () => {
  const s = bossFromFen('8/8/8/3k4/8/8/PPPP4/K7 w - - 0 1', 'b');
  const types = [];
  for (let i = 0; i < 4; i++) types.push(tannerTurn(s, always(0)).map((e) => e.type).join('+'));
  assert.deepEqual(types, ['move+charge', 'fire+move', 'move', 'move+charge']);
});

test('marked square count grows per life (5, 6, 7) and is weighted onto your pieces', () => {
  const rng = rngFrom(7);
  for (let life = 1; life <= 3; life++) {
    let onPieces = 0, total = 0;
    for (let i = 0; i < 200; i++) {
      const s = bossFromFen('8/8/8/3k4/8/8/PPPPPPPP/RNBQ1BNR w - - 0 1', 'b', life);
      const ev = tannerTurn(s, () => (rng() < 0.5 ? 0 : rng()));
      const charge = ev.find((e) => e.type === 'charge');
      if (!charge) continue;
      assert.equal(charge.squares.length, LIVES[life - 1].laserSquares);
      assert.equal(new Set(charge.squares).size, charge.squares.length);
      assert.ok(!charge.squares.includes(s.tanner));
      for (const sq of charge.squares) { total++; if (s.board[sq] && s.board[sq].color === 'w') onPieces++; }
    }
    console.log(`  life ${life}: ${((100 * onPieces) / total).toFixed(0)}% of marked squares had a piece`);
    assert.ok(onPieces / total > 0.5);
  }
});

test('fire destroys pieces but not the king (while you have other pieces)', () => {
  const s = bossFromFen('8/8/8/7k/8/2P5/8/KR6 w - - 0 1', 'b');
  s.marked = ['a1', 'b1'];
  const fire = tannerTurn(s, always(0.99)).find((e) => e.type === 'fire');
  assert.deepEqual(fire.destroyed, [{ square: 'b1', type: 'r' }]);
  assert.equal(s.board.a1.type, 'k');
  assert.equal(s.status, 'playing');
});

test('no-softlock: boxed-in Tanner is forced to charge, even on cooldown', () => {
  const s = bossFromFen('kn6/p7/8/8/8/8/8/4K2R w - - 0 1', 'b');
  s.cooldown = 1;
  const ev = tannerTurn(s, always(0.99));
  assert.deepEqual(ev.map((e) => e.type), ['stuck', 'charge']);
  assert.equal(ev[1].forced, true);
});

test('waking: none in life 1; in life 2 a piece un-grays on his turn 2, then moves the turn after', () => {
  const fen = '6k1/8/r7/8/8/8/N7/7K w - - 0 1'; // frozen rook a6, your knight a2, king h1
  const s1 = bossFromFen(fen, 'b', 1);
  for (let i = 0; i < 4; i++) assert.ok(!tannerTurn(s1, always(0.99)).some((e) => e.type === 'wake'));
  const s = bossFromFen(fen, 'b', 2);
  tannerTurn(s, always(0.99));                       // his turn 1: nothing wakes
  const ev2 = tannerTurn(s, always(0.99));            // turn 2: the rook wakes
  const wake = ev2.find((e) => e.type === 'wake');
  assert.ok(wake, 'a piece wakes on turn 2');
  const woke = s.board[wake.square];
  assert.ok(woke.awake && woke.waking && !woke.frozen, 'un-grayed, in its warning turn');
  assert.ok(!ev2.some((e) => e.type === 'awakeMove'), "doesn't move on the turn it wakes");
  const ev3 = tannerTurn(s, always(0.99));
  const mv = ev3.find((e) => e.type === 'awakeMove');
  assert.ok(mv, 'moves the next turn');
  assert.ok(Object.values(s.board).every((p) => p.type !== 'k' || p.color === 'w'), 'never takes your king');
});

test('awake pieces give check (but not during their warning turn)', () => {
  // Awake black rook on h5 attacks your king on h1 down the h-file.
  const s = bossFromFen('k7/8/8/7r/8/8/8/7K w - - 0 1', 'b');
  s.board.h5.frozen = false; s.board.h5.awake = true; s.board.h5.waking = true;
  s.formIndex = 1;
  assert.deepEqual(checkers(s), [], 'warning turn: no check yet');
  delete s.board.h5.waking;
  assert.deepEqual(checkers(s), ['h5']);
  assert.ok(playerMoves(s).every((m) => m.to[0] !== 'h'), 'king must leave the h-file');
});

test('fuzz: 500 full 3-life fights with random players never get stuck or break', () => {
  const rng = rngFrom(99);
  const results = { won: 0, gaveUp: 0 };
  let hits = 0, losses = 0;
  for (let g = 0; g < 500; g++) {
    const s = startBoss('b', rng);
    let turns = 0;
    while (s.status !== 'won' && turns < 600) {
      turns++;
      tannerTurn(s, rng);
      if (s.status === 'lost') { losses++; retryLife(s, rng); continue; }
      const moves = playerMoves(s);
      assert.ok(moves.length > 0, 'status is lost whenever you have no moves');
      assert.ok(!moves.some((m) => m.captured === 'k'));
      const win = moves.find((m) => m.to === s.tanner);
      const res = applyPlayerMove(s, win && rng() < 0.3 ? win : pick(moves, rng), rng);
      if (res.hit) hits++;
      if (s.status !== 'won') {
        assert.equal(Object.values(s.board).filter((p) => p.type === 't').length, 1);
        assert.ok(Object.values(s.board).some((p) => p.type === 'k' && p.color === 'w'));
      }
    }
    results[s.status === 'won' ? 'won' : 'gaveUp']++;
  }
  console.log('  random players:', results, `hits: ${hits}, losses (retried): ${losses}`);
  assert.ok(results.won > 0);
});

function pick(arr, rng) { return arr[Math.floor(rng() * arr.length)]; }

test("promotion still works after burns (his back rank never burns)", () => {
  const s = bossFromFen('7k/4P3/8/8/K7/8/8/8 w - - 0 1', 'b');
  s.burned = 3;
  const m = playerMoves(s).find((x) => x.from === 'e7' && x.to === 'e8');
  assert.ok(m && !isBurnt(s, 'e8'));
  applyPlayerMove(s, { ...m, promotion: 'q' });
  assert.equal(s.board.e8.type, 'q');
});

test("awake pieces' danger is reported separately from Tanner's", () => {
  const s = bossFromFen('8/8/8/8/3k4/8/7r/K7 w - - 0 1', 'b');
  s.board.h2.awake = true;
  const pieces = pieceDangerSquares(s);
  assert.ok(pieces.has('h5') && pieces.has('b2'));
  for (const sq of pieces) assert.ok(dangerSquares(s).has(sq));
});

test("only your king left = you lose the life ('alone')", () => {
  const s = bossFromFen('8/8/8/7k/8/8/8/KR6 w - - 0 1', 'b');
  s.marked = ['b1'];
  tannerTurn(s, always(0.99));
  assert.equal(s.status, 'lost');
  assert.equal(s.reason, 'alone');
});

test('frozen pieces are immortal: they respawn once their square is empty', () => {
  const s = bossFromFen('7k/8/8/8/8/2p5/8/K1R5 w - - 0 1', 'b');
  s.board.c3.frozen = true;
  applyPlayerMove(s, { from: 'c1', to: 'c3' });
  assert.equal(s.board.c3.color, 'w', 'your rook stands there for now');
  const r = applyPlayerMove(s, { from: 'c3', to: 'f3' });
  assert.deepEqual(r.respawned.map((x) => x.square), ['c3']);
  assert.ok(s.board.c3.frozen && s.board.c3.color === 'b');
});

test('an awake piece moves once, then freezes again', () => {
  const s = bossFromFen('7k/8/8/8/8/8/r7/K1R5 w - - 0 1', 'b');
  s.board.a2.awake = true;
  s.marked = []; s.cooldown = 1;
  const ev = tannerTurn(s, always(0.99));
  const m = ev.find((e) => e.type === 'awakeMove');
  assert.ok(m, 'it moved');
  assert.ok(s.board[m.to].frozen && !s.board[m.to].awake, 'frozen again');
});

test("crosshairs never target the cracked rank that's about to fall (no double laser)", () => {
  for (let i = 0; i < 40; i++) {
    const s = bossFromFen('3k4/8/8/8/8/8/PPP5/K1R1B1N1 w - - 0 1', 'b');
    s.turns = BURN_AT[0] - 2; // countdown running; he charges at the end of this turn
    s.cooldown = 0;
    tannerTurn(s, rngFrom(i + 1));
    assert.ok(s.marked.every((sq) => rankFromPlayer(s, sq) !== 0), 'marked: ' + s.marked);
  }
});
