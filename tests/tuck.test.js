import assert from 'node:assert/strict';
import { ACTIONS, GAME_STATES, LOCK_DELAY_FRAMES, MAX_LOCK_RESETS } from '../js/constants.js';
import { InputHandler } from '../js/input.js';
import { GameEngine } from '../js/engine.js';
import { ReplayPlayer, REPLAY_VERSION } from '../js/replay.js';

function clearGrid(engine) {
    for (const row of engine.board.grid) row.fill(0);
}

function fill(engine, cells) {
    for (const [x, y] of cells) engine.board.grid[y][x] = 8;
}

function stepUntilGrounded(engine, maxFrames = 5000) {
    const piece = engine.activePiece;
    for (let i = 0; i < maxFrames; i++) {
        engine.stepFrame();
        assert.equal(engine.activePiece, piece, `piece locked on first ground contact (frame ${i})`);
        if (engine.isGrounded) return;
    }
    throw new Error('piece never grounded');
}

function lockedBlocks(engine, id) {
    const out = [];
    engine.board.grid.forEach((row, y) => row.forEach((v, x) => { if (v === id) out.push(`${x},${y}`); }));
    return out.sort();
}

export function runTuckTests() {
    // 1. Screenshot setup: T falls naturally at level 1 (~20s, well past any spawn-based cap),
    //    lands on cols 5..7, then must still be able to tuck +1 under the overhang at (8, 1).
    const engine = new GameEngine();
    engine.startNewGame(4242);
    assert.equal(engine.state, GAME_STATES.PLAYING);
    clearGrid(engine);
    fill(engine, [
        [0, 0], [1, 0], [2, 0], [9, 0],
        [0, 1], [1, 1], [2, 1], [8, 1], [9, 1],
        [0, 2], [8, 2],
        [0, 3]
    ]);
    engine.spawnNextPiece('T');
    assert.equal(engine.move(1), true);
    assert.equal(engine.move(1), true);
    assert.equal(engine.activePiece.x, 5);

    stepUntilGrounded(engine);
    assert.ok(engine.activePiece, 'Naturally-falling piece must not lock on first ground contact');
    assert.equal(engine.activePiece.type, 'T');
    assert.equal(engine.move(1), true, 'T must tuck right under the overhang');

    for (let i = 0; i < LOCK_DELAY_FRAMES; i++) engine.stepFrame();
    assert.deepEqual(lockedBlocks(engine, 3), ['6,0', '7,0', '7,1', '8,0']);

    // 2. Lock-reset budget refreshes when the piece reaches a new lowest row:
    //    exhaust resets on a ledge, slide off, fall lower — must not lock on landing.
    const e2 = new GameEngine();
    e2.startNewGame(777);
    clearGrid(e2);
    // Ledge 4 high under cols 0..4, open floor at cols 5..9
    for (let y = 0; y < 4; y++) fill(e2, [[0, y], [1, y], [2, y], [3, y], [4, y]]);
    e2.spawnNextPiece('O'); // O occupies cols x+1..x+2
    e2.softDropping = true;
    stepUntilGrounded(e2);
    e2.softDropping = false;
    // Wiggle on the ledge until the reset budget is spent
    for (let i = 0; i < MAX_LOCK_RESETS - 1; i++) {
        assert.ok(e2.move(i % 2 === 0 ? -1 : 1));
    }
    assert.equal(e2.lockResets, MAX_LOCK_RESETS - 1);
    // Slide off the ledge (O at cols 4..5 still grounded on col 4, then cols 5..6 are open air)
    while (e2.activePiece.x + 1 <= 4) e2.move(1);
    assert.ok(e2.activePiece, 'piece should still be active after sliding off');
    e2.softDropping = true;
    stepUntilGrounded(e2);
    e2.softDropping = false;
    assert.ok(e2.activePiece, 'Falling to a new lowest row must refresh the lock-reset budget');
    assert.equal(e2.lockResets, 0);
    assert.equal(e2.move(1), true);
    assert.ok(e2.activePiece);

    // 3. Pre-v3 replays keep the old lock rules so recorded inputs hit the same pieces.
    const legacyData = { version: 2, seed: 4242, mode: 'marathon', tuning: {}, inputs: [] };
    const legacy = new GameEngine();
    const legacyPlayer = new ReplayPlayer(legacy, legacyData);
    legacyPlayer.start();
    assert.equal(legacy.legacyLockRules, true, 'v2 replay must run with legacy lock rules');
    const firstPiece = legacy.activePiece;
    let groundedWhileActive = false;
    for (let i = 0; i < 3000 && legacy.activePiece === firstPiece; i++) {
        legacyPlayer.step();
        if (legacy.activePiece === firstPiece && legacy.isGrounded) groundedWhileActive = true;
    }
    assert.notEqual(legacy.activePiece, firstPiece, 'legacy piece should have locked');
    assert.equal(groundedWhileActive, false, 'legacy rules lock a slow piece on first ground contact');

    const current = new GameEngine();
    new ReplayPlayer(current, { version: REPLAY_VERSION, seed: 4242, inputs: [] }).start();
    assert.equal(current.legacyLockRules, false);

    // A normal game after watching an old replay must not inherit legacy rules
    legacy.startNewGame(1);
    assert.equal(legacy.legacyLockRules, false);
}

export function runInputResetTests() {
    // Pausing / opening a modal calls resetHeld(); it must release soft drop, never press it.
    const actions = [];
    const input = new InputHandler({ keybindings: {}, onAction: (id) => actions.push(id) });
    input.heldDirections.softDrop = true;
    input.resetHeld();
    assert.deepEqual(actions, [ACTIONS.SOFT_DROP_END]);
    assert.equal(input.heldDirections.softDrop, false);
}
