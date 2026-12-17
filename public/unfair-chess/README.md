# Unfair Chess

Static page at tannerplayz.com/unfair-chess/. No server: the bot runs in your browser.

## Files
| File | What it does |
|---|---|
| `index.html` | Markup + page styles (`<style id="uc-theme">`). Shared look from `/tp.css`. |
| `ui.js` | Everything on screen: lobby, board, clicks, bot panel, move log, game-over card. |
| `src/match.js` | One normal game: turns, captures, end detection (win / loss / draw / boss). No DOM. |
| `src/bot.js` | One bot turn: roll for chaos, ask the referee, else play a real move. |
| `src/engine.js` | The bot's real moves (negamax + alpha-beta, depth 2–3). |
| `src/chaos.js` | Illegal "hallucinated" moves and the referee that vetoes the worst ones. |
| `src/lines.js` | The bot's trash talk. |
| `src/tanner.js` | Boss fight rules (UI not built yet). |
| `src/presets.js` | Boss Rush positions (UI not built yet). |
| `src/board.js` | FEN <-> plain board object helpers. |
| `vendor/chess.js` | chess.js 1.4.0, copied from npm. The import map in `index.html` points `'chess.js'` here. |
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
