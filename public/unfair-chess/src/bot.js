// bot.js — one full bot turn for the normal (pre-boss) game.
// Rolls for a hallucination based on the level. If the referee vetoes it,
// the bot (grumbling) plays a real move instead.
import { Chess } from 'chess.js';
import { findBestMove } from './engine.js';
import { pickHallucination, referee } from './hallucinate.js';

// chaos   = chance per turn that it hallucinates
// aim     = chance a hallucination is one its engine thinks helps it (the rest are pure delusions)
// kinds   = how likely each kind of hallucination is (0 = never)
// accuse  = chance per move that its bad memory makes it call your legal move illegal
// depth / quiesce / margin = its real chess strength (see engine.js)
export const LEVELS = {
  confused: {
    name: 'Mildly Confused', chaos: 0.15, aim: 0, accuse: 0.06,
    depth: 2, margin: 40, quiesce: false,
    // Mostly harmless memory slips.
    kinds: { forgotMoved: 30, phantomCapture: 30, wrongType: 15, castlesAgain: 10, stillAlive: 10, colorMixup: 3, blindSpot: 2, phantomPawn: 0, kingCapture: 0 },
  },
  overconfident: {
    name: 'Overconfident', chaos: 0.30, aim: 0.5, accuse: 0.10,
    depth: 3, margin: 20, quiesce: true,
    kinds: { stillAlive: 15, phantomCapture: 15, forgotMoved: 15, wrongType: 15, colorMixup: 8, blindSpot: 15, phantomPawn: 7, castlesAgain: 10, kingCapture: 2 },
  },
  hallucination: {
    name: 'Full Hallucination', chaos: 0.50, aim: 0.7, accuse: 0.15,
    depth: 3, margin: 15, quiesce: true,
    kinds: { stillAlive: 15, phantomCapture: 12, forgotMoved: 15, wrongType: 12, colorMixup: 8, blindSpot: 15, phantomPawn: 12, castlesAgain: 8, kingCapture: 3 },
  },
};

/** How good a position is for the bot, after one quick look ahead. */
function scoreForBot(fenAfter) {
  const { score } = findBestMove(fenAfter, { depth: 1, margin: 0, quiesce: true });
  return -score; // findBestMove scores for the side to move, which is you
}

/**
 * @param {object} ctx  { fen (bot to move), lastPlayer, botTrail }  (see hallucinate.js)
 * @returns {{ fen, events }}
 *   events: { type: 'hallucination', cand } | { type: 'veto', cand, reason } | { type: 'real', move }
 */
export function botTurn(ctx, levelKey, rng = Math.random) {
  const level = typeof levelKey === 'string' ? LEVELS[levelKey] : levelKey; // object = custom (tests)
  const { fen } = ctx;
  const events = [];

  if (rng() < level.chaos) {
    const cand = pickHallucination(ctx, level, rng, scoreForBot);
    if (cand) {
      const verdict = referee(fen, cand);
      if (verdict.ok) {
        events.push({ type: 'hallucination', cand });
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
