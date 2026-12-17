// board.js — small helpers for treating a chess position as a plain object
// so chaos moves and the Tanner boss fight can bend the rules freely.
// A "board" here is: { 'e4': { type: 'p', color: 'w' }, ... } (only occupied squares).

export const FILES = 'abcdefgh';

export function sqToXY(sq) {
  return [FILES.indexOf(sq[0]), Number(sq[1]) - 1]; // x = file 0-7, y = rank 0-7
}

export function xyToSq(x, y) {
  if (x < 0 || x > 7 || y < 0 || y > 7) return null;
  return FILES[x] + (y + 1);
}

export function allSquares() {
  const out = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out.push(xyToSq(x, y));
  return out;
}

export function fenToBoard(fen) {
  const board = {};
  const rows = fen.split(' ')[0].split('/');
  rows.forEach((row, i) => {
    const y = 7 - i;
    let x = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { x += Number(ch); continue; }
      const color = ch === ch.toUpperCase() ? 'w' : 'b';
      board[xyToSq(x, y)] = { type: ch.toLowerCase(), color };
      x++;
    }
  });
  return board;
}

// Only keep castling rights whose king + rook are still on their home squares.
export function recomputeCastling(board, previous = 'KQkq') {
  const has = (sq, type, color) => board[sq] && board[sq].type === type && board[sq].color === color;
  let out = '';
  if (previous.includes('K') && has('e1', 'k', 'w') && has('h1', 'r', 'w')) out += 'K';
  if (previous.includes('Q') && has('e1', 'k', 'w') && has('a1', 'r', 'w')) out += 'Q';
  if (previous.includes('k') && has('e8', 'k', 'b') && has('h8', 'r', 'b')) out += 'k';
  if (previous.includes('q') && has('e8', 'k', 'b') && has('a8', 'r', 'b')) out += 'q';
  return out || '-';
}

export function boardToFen(board, turn = 'w', castling = '-', ep = '-', halfmove = 0, fullmove = 1) {
  const rows = [];
  for (let y = 7; y >= 0; y--) {
    let row = '';
    let empty = 0;
    for (let x = 0; x < 8; x++) {
      const p = board[xyToSq(x, y)];
      if (!p) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += p.color === 'w' ? p.type.toUpperCase() : p.type;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return `${rows.join('/')} ${turn} ${castling} ${ep} ${halfmove} ${fullmove}`;
}

export const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
