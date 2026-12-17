// presets.js — stalemate-mode positions ("???" card in the lobby): you're way ahead,
// White to move. Each has at least one checkmate (what the bot begs you to play) and at
// least one stalemate (the secret: summons Tanner). Only those moves are allowed.
// `solution` is one stalemating move (tests).
export const BOSS_RUSH = [
  {
    name: 'Corner Trap',
    fen: '7k/5K2/8/p5Q1/P7/8/1PP5/R7 w - - 0 1',
    solution: 'g5g6',
    hint: 'His king is in the corner. Take away every square without giving check.',
  },
  {
    name: 'Pawn Wall',
    fen: 'k7/p7/P7/8/8/8/2Q3PP/6K1 w - - 0 1',
    solution: 'c2c7',
    hint: 'His pawn is blocked. Cover b7 and b8 without checking him.',
  },
  {
    name: 'Corner King',
    fen: 'k7/2K5/8/8/8/8/8/1Q6 w - - 0 1',
    solution: 'b1b6',
    hint: 'Your king already guards b7 and b8. Take a7 away.',
  },
  {
    name: 'Long Diagonal',
    fen: 'k7/8/1K6/8/8/8/8/2Q5 w - - 0 1',
    solution: 'c1f4',
    hint: 'From far away, cover b8 without touching his king.',
  },
];

/** The same position from the other side: flip the board top-to-bottom and swap colors.
 *  Used so the ??? mode works when you play Black. */
export function mirrorFen(fen) {
  const [board, turn] = fen.split(' ');
  const flipped = board.split('/').reverse()
    .map((row) => [...row].map((ch) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase())).join(''))
    .join('/');
  return `${flipped} ${turn === 'w' ? 'b' : 'w'} - - 0 1`;
}
