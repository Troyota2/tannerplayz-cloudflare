// bot.js — one full bot turn for the normal (pre-boss) game.
// Rolls for a hallucination based on the level. If the referee vetoes it,
// the bot (grumbling) plays a real move instead.
import { Chess } from 'chess.js';
import { findBestMove } from './engine.js';
import { pickHallucination, referee } from './hallucinate.js';

// chaos   = chance per turn that it hallucinates
// aim     = chance a hallucination is "aimed": what it BELIEVES is a great move (fake checks,
//           fake threats, the center). Aimed cheats never capture your real pieces.
// careful = chance an aimed cheat avoids leaving the moved piece hanging
// sharp   = how much aimed cheats care about the REAL position (0 = only what it believes)
// greedy  = chance an aimed cheat may capture one of your real pieces (budget still applies)
// kinds   = how likely each kind of hallucination is (0 = never)
// accuse  = chance per move that its bad memory makes it call your legal move illegal
// budget  = SECRET: the most material its cheats can net it at once (cheats that cost it
//           material earn budget back, up to this cap). Players never see it.
// depth / quiesce / margin = its real chess strength (see engine.js)
export const LEVELS = {
  confused: {
    name: 'Mildly Confused', chaos: 0.15, aim: 0, accuse: 0.06, budget: 1,
    depth: 2, margin: 40, quiesce: false,
    // Mostly harmless memory slips.
    kinds: { forgotMoved: 30, phantomCapture: 30, wrongType: 15, castlesAgain: 10, stillAlive: 10, colorMixup: 3, blindSpot: 2, kingCapture: 0 },
  },
  overconfident: {
    name: 'Overconfident', chaos: 0.30, aim: 0.6, careful: 0.7, sharp: 0.5, greedy: 0.1, accuse: 0.10, budget: 4,
    depth: 3, margin: 20, quiesce: true,
    kinds: { stillAlive: 15, phantomCapture: 15, forgotMoved: 18, wrongType: 15, colorMixup: 8, blindSpot: 15, castlesAgain: 10, kingCapture: 2 },
  },
  hallucination: {
    name: 'Full Hallucination', chaos: 0.50, aim: 0.8, careful: 0.9, sharp: 1, greedy: 0.25, accuse: 0.15, budget: 6,
    depth: 3, margin: 15, quiesce: true,
    kinds: { stillAlive: 15, phantomCapture: 14, forgotMoved: 20, wrongType: 14, colorMixup: 10, blindSpot: 15, castlesAgain: 8, kingCapture: 3 },
  },
};

/**
 * @param {object} ctx  { fen (bot to move), lastPlayer, botTrail, budget }  (see hallucinate.js)
 * @returns {{ fen, events }}
 *   events: { type: 'hallucination', cand, gain } | { type: 'veto', cand, reason } | { type: 'real', move }
 */
export function botTurn(ctx, levelKey, rng = Math.random) {
  const level = typeof levelKey === 'string' ? LEVELS[levelKey] : levelKey; // object = custom (tests)
  const { fen } = ctx;
  const events = [];

  // In check, it mostly just deals with the check (otherwise nearly every try gets vetoed).
  const inCheck = new Chess(fen, { skipValidation: true }).isCheck();
  if (rng() < level.chaos * (inCheck ? 0.3 : 1)) {
    const budget = ctx.budget ?? level.budget ?? Infinity;
    const cand = pickHallucination(ctx, level, rng, { budget });
    if (cand) {
      const verdict = referee(fen, cand);
      if (verdict.ok) {
        events.push({ type: 'hallucination', cand, gain: verdict.gain });
        return { fen: verdict.fen, events };
      }
      events.push({ type: 'veto', cand, reason: verdict.reason });
    }
  }

  const { move } = findBestMove(fen, { depth: level.depth, margin: level.margin, quiesce: !!level.quiesce, rng });
  if (!move) return { fen, events }; // no legal moves: match.js handles mate/stalemate
  const chess = new Chess(fen, { skipValidation: true });
  const played = chess.move({ from: move.from, to: move.to, promotion: move.promotion });
  events.push({ type: 'real', move: played });
  return { fen: chess.fen(), events };
}
