// bot.js — one full bot turn for the normal (pre-boss) game.
// Rolls for chaos based on difficulty; if the referee vetoes the chaos move,
// the bot is forced to play a real move instead.
import { Chess } from 'chess.js';
import { findBestMove } from './engine.js';
import { pickChaosMove, referee } from './chaos.js';

export const LEVELS = {
  confused:      { name: 'Mildly Confused',    chaos: 0.15, depth: 2, margin: 40 },
  overconfident: { name: 'Overconfident',      chaos: 0.30, depth: 2, margin: 20 },
  hallucination: { name: 'Full Hallucination', chaos: 0.50, depth: 3, margin: 15 },
};

/**
 * @param {string} fen          position with the bot to move
 * @param {string} levelKey     key of LEVELS
 * @param {string[]} captured   types of the bot's pieces that are off the board (for ghosts)
 * @returns {{ fen, events: object[], captured: string[] }}
 *   events: { type: 'chaos', move } | { type: 'veto', move, reason } | { type: 'real', move }
 */
export function botTurn(fen, levelKey, captured = [], rng = Math.random) {
  const level = typeof levelKey === 'string' ? LEVELS[levelKey] : levelKey; // object = custom (tests)
  const botColor = fen.split(' ')[1];
  const events = [];
  let pool = [...captured];

  if (rng() < level.chaos) {
    const chaos = pickChaosMove(fen, botColor, pool, rng);
    if (chaos) {
      const verdict = referee(fen, chaos, botColor);
      if (verdict.ok) {
        if (chaos.kind === 'ghost') pool.splice(pool.indexOf(chaos.piece), 1);
        if (chaos.kind === 'selfCapture') pool.push(chaos.captured); // it can ghost that one back later
        events.push({ type: 'chaos', move: chaos });
        return { fen: verdict.fen, events, captured: pool };
      }
      events.push({ type: 'veto', move: chaos, reason: verdict.reason });
    }
  }

  const { move } = findBestMove(fen, { depth: level.depth, margin: level.margin, rng });
  if (!move) return { fen, events, captured: pool }; // no legal moves: caller handles mate/stalemate
  const chess = new Chess(fen, { skipValidation: true });
  chess.move(move);
  events.push({ type: 'real', move });
  return { fen: chess.fen(), events, captured: pool };
}
