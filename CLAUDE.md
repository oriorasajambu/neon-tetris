# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `npm test` — runs `tests/runner.js`, which imports every `tests/*.test.js` suite and runs them in sequence (plain `node:assert`, no framework).
- Run one suite: `node -e "import('./tests/tuck.test.js').then(m => m.runTuckTests())"` (each file exports a `run…Tests()` function).
- `npm run lint` — ESLint on `js/` only (flat config, browser globals are whitelisted in `eslint.config.js`; add new globals there).
- Serve locally (ES modules need HTTP, not `file://`): `python -m http.server 8000` or `npx http-server -p 5173 -c-1 .`.

No build step: the site is the static `index.html` + `styles.css` + `js/*.js` with zero runtime dependencies.

New test files must be imported and added to the `suites` list in `tests/runner.js`, or they never run.

## Architecture

**Coordinates:** board `y` runs bottom-up (`y = 0` is the floor; rows 0–19 visible, 20–23 hidden buffer). Renderers convert with `(VISIBLE_ROWS - 1 - y) * cellSize`. Pieces are lists of `[lx, ly]` block offsets per rotation (`PIECE_SHAPES` in `constants.js`), and collision is per block — never a bounding-box matrix.

**Engine (`engine.js`)** is DOM-free and deterministic. All game logic advances in `stepFrame()` at a fixed logical 60 Hz (`FRAME_DURATION`), with timers counted in frames (lock delay, ARE, line-clear delay). It communicates outward only via `emit(event, payload)` callbacks (`boardChanged`, `hudChanged`, `lineClearStart`, `sound`, `stateChanged`, `attack`, …) supplied to the constructor. Player actions are engine methods (`move`, `rotate`, `hardDrop`, `hold`, `wallSnap`, `bufferInput` for IRS/IHS).

**Wiring (`main.js`)** owns two engines (player + opponent for VS AI/ghost), two `Renderer`s, input, audio, storage and UI, and connects engine events to them. The rAF loop accumulates time and calls `input.update()` then `engine.stepFrame()` per logical frame, then renders once per display frame.

**Rendering (`renderer.js`)** uses three stacked canvases per board: background grid, locked stack (redrawn only on `boardChanged`), and active layer (redrawn every frame: effects/particles first, then ghost and active piece on top so they are never hidden). `particles.js` is a pooled, dt-based (seconds) system — avoid per-particle `shadowBlur`.

**Determinism & replays:** `rng.js` is a seeded xorshift used for the 7-bag and garbage. Replays (`replay.js`) store only `[frame, actionId]` inputs plus seed/mode/tuning, and `ReplayPlayer` re-simulates them through the current engine. Any change that alters simulation of the same inputs (lock rules, gravity, kicks, randomizer) must bump `REPLAY_VERSION` and keep old versions reproducible (see `legacyLockRules`). Replays and ghost races share this path.

**AI (`ai-core.js`)** is a pure heuristic evaluator on a flat `Uint8Array` board, run in a module Web Worker (`ai-worker.js`) with a synchronous fallback in `main.js`. `stepAiController()` turns its plan into engine actions on the opponent engine.

**Persistence (`storage.js`)**: settings, high scores, stats and replay slots in `localStorage`, with safe get/set wrappers.

## Branching & CI

Branch names must be `feature|bug|chore|docs|refactor|hotfix/<lowercase-kebab>`. Allowed PR flows (enforced by the `branch-validation` check): working branches → `rc` (or `dev` if it exists); `dev` → `rc`; `rc` → `main`; `hotfix/*` → `rc` or `main`. Opening a feature/bug PR against `main` fails CI.

CI (`.github/workflows/ci.yml`, Node 22) runs `npm ci`, lint, tests and static-site checks for code changes; docs-only changes skip them. Merges to `main` deploy to Firebase Hosting (GCP) via the `deploy-firebase` job: CI copies the site into `_site/` (the `public` dir in `firebase.json`), authenticates with Workload Identity Federation (repo variables `GCP_PROJECT_ID`, `GCP_WIF_PROVIDER`, optional `SITE_URL`), and runs `firebase-tools deploy --only hosting`. New top-level runtime assets must be added to the "Prepare site artifact" copy step.
