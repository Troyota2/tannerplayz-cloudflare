# Unfair Chess

Static page at tannerplayz.com/unfair-chess/. No server: the bot runs in your browser.

## Files
| File | What it does |
|---|---|
| `index.html` | Markup + page styles (`<style id="uc-theme">`). Shared look from `/tp.css`. |
| `ui.js` | Everything on screen: lobby, board, animations (`animateSteps()`), bot + referee panel, veto card, move log, game over. |
| `fx.js` | Boss fight effects: thunder, laser and hit sounds (Web Audio, no files), lightning flash, bolts, beams, shakes. |
| `src/match.js` | One normal game: turns, the bot's drifting memory, accusations, captures, end detection. Saves every move as a "ply" (steps + speech + referee note). No DOM. |
| `src/bot.js` | Level settings + one bot turn: roll for a hallucination, ask the referee, else play a real move. |
| `src/engine.js` | The bot's real moves (negamax + alpha-beta, depth 2–3). |
| `src/hallucinate.js` | The bot's 8 kinds of hallucination (each a wrong belief + the notation it says), as animation "plans"; the referee. |
| `src/lines.js` | What the bot (per level, per mood) and the referee say. |
| `src/tanner.js` | Boss fight rules (lives, forms, lasers, thawing). The screen for it is the TANNER BOSS FIGHT section of `ui.js`. |
| `src/presets.js` | Stalemate-mode positions (the "???" lobby card): each has a mate and a stalemate. |
| `src/board.js` | FEN <-> plain board object helpers. |
| `vendor/chess.js` | chess.js 1.4.0, copied from npm. The import map in `index.html` points `'chess.js'` here. |
| `vendor/espeak.js` | The bot's voice: eSpeak speech engine compiled to JS (meSpeak, GPL; see `vendor/ESPEAK-LICENSE.txt`). Loaded only when the bot first speaks with sound on. |
| `pieces/` | cburnett piece SVGs (see `pieces/CREDITS.txt`). |

## Tests
```
cd public/unfair-chess
npm install
npm test
```
`engine.js` uses chess.js internals, so chess.js stays pinned to 1.4.0. If you ever upgrade it,
copy the new `node_modules/chess.js/dist/esm/chess.js` into `vendor/` and re-run the tests.

## Run locally
Serve `public/` (not this folder) so `/tp.css` resolves, e.g. `npx serve public` and open `/unfair-chess/`.

Inspired by GothamChess (Levy Rozman) and his videos and memes about chatbots playing chess. Fan-made, not affiliated. The referee's and Tanner's lines are original.
