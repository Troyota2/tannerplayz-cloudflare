// presets.js — "Boss Rush" positions: you're way ahead, White to move,
// and one move stalemates the bot to summon Tanner.
// `solution` is just for testing/hints; any stalemating move works.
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
];
