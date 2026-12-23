import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_COLORS,
  FINISH_PROGRESS,
  GRID_SIZE,
  HOME_ENTRY_GATE_INDEX,
  HOME_STRETCH_CELLS,
  OUTER_TRACK,
  OUTER_TRACK_LENGTH,
  SAFE_TRACK_INDICES,
  STAR_SAFE_INDICES,
  START_TRACK_INDEX,
  YARD_BOUNDS,
  YARD_WELLS,
  getDefaultActiveColors,
  isSafeTrackIndex,
  progressToTrackIndex,
} from '../src/engine/board.ts';
import {
  applyAction,
  computeLegalMoves,
  createDefaultConfig,
  createInitialState,
  getActiveColor,
  getLegalMoves,
} from '../src/engine/rules.ts';
import { chooseCpuMove } from '../src/ai/bot.ts';
import { LocalMatchTransport } from '../src/transport/localTransport.ts';
import { isValidMastiKhorRoomCode } from '../src/transport/roomTransportStub.ts';

test('board geometry invariants: 52 unique outer cells, 8 safe squares, exact home entries', () => {
  assert.equal(OUTER_TRACK.length, OUTER_TRACK_LENGTH);
  assert.equal(OUTER_TRACK_LENGTH, 52);

  const seen = new Set<string>();
  for (let i = 0; i < OUTER_TRACK.length; i += 1) {
    const c = OUTER_TRACK[i];
    assert.ok(c.col >= 0 && c.col < GRID_SIZE, `col out of range at ${i}`);
    assert.ok(c.row >= 0 && c.row < GRID_SIZE, `row out of range at ${i}`);
    const key = `${c.col},${c.row}`;
    assert.ok(!seen.has(key), `duplicate outer track coordinate ${key} at ${i}`);
    seen.add(key);

    // Every step connects orthogonally (distance 1) except the 4 corner notches (dx=1, dy=1)
    const next = OUTER_TRACK[(i + 1) % OUTER_TRACK_LENGTH];
    const dx = Math.abs(next.col - c.col);
    const dy = Math.abs(next.row - c.row);
    const isCornerNotch = dx === 1 && dy === 1;
    assert.ok(dx + dy === 1 || isCornerNotch, `disconnected step from ${i} to ${(i + 1) % 52}`);
  }

  // Exact 8 safe squares: 4 start + 4 star
  assert.equal(SAFE_TRACK_INDICES.size, 8);
  assert.equal(STAR_SAFE_INDICES.length, 4);
  for (const color of ALL_COLORS) {
    assert.ok(isSafeTrackIndex(START_TRACK_INDEX[color]));
    assert.equal(progressToTrackIndex(color, 0), START_TRACK_INDEX[color]);
    assert.equal(progressToTrackIndex(color, 50), HOME_ENTRY_GATE_INDEX[color]);
    assert.equal(progressToTrackIndex(color, 51), null);

    // First home-stretch tile sits directly adjacent to the entry gate
    const gate = OUTER_TRACK[HOME_ENTRY_GATE_INDEX[color]];
    const firstLane = HOME_STRETCH_CELLS[color][0];
    assert.equal(Math.abs(firstLane.col - gate.col) + Math.abs(firstLane.row - gate.row), 1);
    assert.equal(HOME_STRETCH_CELLS[color].length, 5);

    // Every yard well lies strictly inside its 6x6 corner yard
    const b = YARD_BOUNDS[color];
    for (const w of YARD_WELLS[color]) {
      assert.ok(w.col > b.col && w.col < b.col + b.size);
      assert.ok(w.row > b.row && w.row < b.row + b.size);
    }
  }

  // No overlap between outer track and home-stretch cells
  for (const color of ALL_COLORS) {
    for (const h of HOME_STRETCH_CELLS[color]) {
      assert.ok(!seen.has(`${h.col},${h.row}`), `home cell overlaps outer track for ${color}`);
    }
  }
});

test('2P mode seats opposite corners (red vs yellow) and skips inactive colors', () => {
  assert.deepEqual(getDefaultActiveColors(2), ['red', 'yellow']);
  const cfg = createDefaultConfig(2, 42);
  let state = createInitialState(cfg);
  assert.deepEqual(state.turnOrder, ['red', 'yellow']);
  assert.equal(getActiveColor(state), 'red');

  // Non-6 roll with all tokens in yard skips cleanly straight to yellow
  const r1 = applyAction(state, { type: 'ROLL_DICE', actorColor: 'red', forcedValue: 3 });
  assert.ok(r1.accepted);
  assert.equal(getActiveColor(r1.state), 'yellow');
  assert.ok(r1.events.some((e) => e.type === 'TURN_SKIPPED' && e.reason === 'no_moves'));

  // Roll non-6 for yellow returns straight to red
  const r2 = applyAction(r1.state, { type: 'ROLL_DICE', actorColor: 'yellow', forcedValue: 4 });
  assert.ok(r2.accepted);
  assert.equal(getActiveColor(r2.state), 'red');
});

test('rolling 6 unlocks yard token, grants extra turn, and triple-6 forfeits turn', () => {
  const cfg = createDefaultConfig(2, 123);
  let state = createInitialState(cfg);

  // First 6 -> move red-0 out of yard -> stays red's turn!
  let res = applyAction(state, { type: 'ROLL_DICE', actorColor: 'red', forcedValue: 6 });
  assert.equal(res.state.phase, 'awaiting_move');
  assert.equal(res.state.consecutiveSixes, 1);
  res = applyAction(res.state, { type: 'MOVE_TOKEN', actorColor: 'red', tokenId: 'red-0' });
  assert.equal(res.state.players.red.tokens[0].progress, 0);
  assert.equal(getActiveColor(res.state), 'red');
  assert.ok(res.events.some((e) => e.type === 'EXTRA_TURN' && e.reason === 'six'));

  // Second 6 -> move red-1 out -> still red's turn!
  res = applyAction(res.state, { type: 'ROLL_DICE', actorColor: 'red', forcedValue: 6 });
  assert.equal(res.state.consecutiveSixes, 2);
  res = applyAction(res.state, { type: 'MOVE_TOKEN', actorColor: 'red', tokenId: 'red-1' });
  assert.equal(res.state.players.red.tokens[1].progress, 0);
  assert.equal(getActiveColor(res.state), 'red');

  // Third consecutive 6 -> forfeits turn immediately to yellow!
  res = applyAction(res.state, { type: 'ROLL_DICE', actorColor: 'red', forcedValue: 6 });
  assert.ok(res.events.some((e) => e.type === 'TURN_SKIPPED' && e.reason === 'triple_six'));
  assert.equal(getActiveColor(res.state), 'yellow');
  assert.equal(res.state.consecutiveSixes, 0);
});

test('capture sends opponent back to yard, increments stats, and grants extra turn', () => {
  const cfg = createDefaultConfig(2, 7);
  const state = createInitialState(cfg);
  // Place red-0 at track 4 (progress 4) and yellow-0 at track 7 (yellow progress: (7 - 26 + 52) % 52 = 33)
  state.players.red.tokens[0].progress = 4;
  state.players.yellow.tokens[0].progress = 33;

  let res = applyAction(state, { type: 'ROLL_DICE', actorColor: 'red', forcedValue: 3 });
  assert.ok(res.accepted);
  const move = getLegalMoves(res.state).find((m) => m.tokenId === 'red-0');
  assert.ok(move);
  assert.deepEqual(move!.capturesTokenIds, ['yellow-0']);

  res = applyAction(res.state, { type: 'MOVE_TOKEN', actorColor: 'red', tokenId: 'red-0' });
  assert.equal(res.state.players.yellow.tokens[0].progress, -1);
  assert.equal(res.state.players.red.stats.captures, 1);
  assert.equal(res.state.players.yellow.stats.captured, 1);
  assert.equal(getActiveColor(res.state), 'red'); // Extra turn from capture!
  assert.ok(res.events.some((e) => e.type === 'TOKEN_CAPTURED' && e.victimTokenId === 'yellow-0'));
});

test('safe stars and start squares prevent capture', () => {
  const cfg = createDefaultConfig(2, 9);
  const state = createInitialState(cfg);
  // Red-0 at progress 5 (track 5); Yellow-0 sitting on gold star track 8 (yellow progress 34)
  state.players.red.tokens[0].progress = 5;
  state.players.yellow.tokens[0].progress = 34;

  let res = applyAction(state, { type: 'ROLL_DICE', actorColor: 'red', forcedValue: 3 });
  res = applyAction(res.state, { type: 'MOVE_TOKEN', actorColor: 'red', tokenId: 'red-0' });
  assert.equal(res.state.players.red.tokens[0].progress, 8);
  assert.equal(res.state.players.yellow.tokens[0].progress, 34); // NOT captured!
  assert.equal(res.state.players.red.stats.captures, 0);
  assert.equal(getActiveColor(res.state), 'yellow');
});

test('same-color blockade blocks opponent passing and landing when enabled', () => {
  const cfg = createDefaultConfig(2, 11);
  cfg.houseRules.sameColorBlockade = true;
  const state = createInitialState(cfg);
  // Yellow forms a wall on track 6 (yellow progress = (6 - 26 + 52)%52 = 32)
  state.players.yellow.tokens[0].progress = 32;
  state.players.yellow.tokens[1].progress = 32;
  state.players.red.tokens[0].progress = 4; // track 4

  // Rolling 2 (lands on 6) and rolling 4 (passes through 6) must both be blocked
  assert.equal(computeLegalMoves(state, 'red', 2).length, 0);
  assert.equal(computeLegalMoves(state, 'red', 4).length, 0);
  // Rolling 1 (lands on 5) is allowed
  assert.equal(computeLegalMoves(state, 'red', 1).length, 1);
});

test('exact roll prevents overshooting finish; Quick mode ends at 2 tokens home', () => {
  const cfg = createDefaultConfig(2, 5);
  cfg.mode = 'quick';
  const state = createInitialState(cfg);
  state.players.red.tokens[0].progress = FINISH_PROGRESS;
  state.players.red.tokens[1].progress = 54; // Needs exactly 2

  // Roll 3 overshoots 56 -> no legal moves
  assert.equal(computeLegalMoves(state, 'red', 3).length, 0);

  // Roll 2 finishes second token -> game over, red wins!
  let res = applyAction(state, { type: 'ROLL_DICE', actorColor: 'red', forcedValue: 2 });
  res = applyAction(res.state, { type: 'MOVE_TOKEN', actorColor: 'red', tokenId: 'red-1' });
  assert.equal(res.state.phase, 'game_over');
  assert.equal(res.state.winner, 'red');
  assert.deepEqual(res.state.rankings, ['red', 'yellow']);
  assert.equal(res.state.players.red.finishedRank, 1);
  assert.equal(res.state.players.yellow.finishedRank, 2);

  // Turning off exact roll allows overshooting finish
  const looseCfg = createDefaultConfig(2, 5);
  looseCfg.houseRules.exactRollToFinish = false;
  const looseState = createInitialState(looseCfg);
  looseState.players.red.tokens[0].progress = 54;
  const looseMoves = computeLegalMoves(looseState, 'red', 5);
  assert.equal(looseMoves.length, 1);
  assert.equal(looseMoves[0].toProgress, FINISH_PROGRESS);
});

test('hard CPU AI picks capture over passive advance and completes full deterministic match', () => {
  const cfg = createDefaultConfig(4, 2026);
  cfg.mode = 'quick';
  cfg.slots.forEach((s) => {
    s.controller = 'cpu';
    s.difficulty = 'hard';
  });
  let state = createInitialState(cfg);

  // Capture preference check
  state.players.red.tokens[0].progress = 4;
  state.players.red.tokens[1].progress = 20;
  state.players.green.tokens[0].progress = 46; // track (13+46)%52 = 7
  const capRoll = applyAction(state, { type: 'ROLL_DICE', actorColor: 'red', forcedValue: 3 });
  const choice = chooseCpuMove(capRoll.state, 'hard', () => 0.1);
  assert.equal(choice?.tokenId, 'red-0');

  // Run full 4-bot deterministic simulation to verify zero deadlocks or invalid states
  state = createInitialState(cfg);
  let steps = 0;
  while (state.phase !== 'game_over' && steps < 4000) {
    steps += 1;
    const active = getActiveColor(state);
    if (state.phase === 'awaiting_roll') {
      const r = applyAction(state, { type: 'ROLL_DICE', actorColor: active });
      assert.ok(r.accepted, r.reason);
      state = r.state;
    } else {
      const move = chooseCpuMove(state, 'hard', () => 0.5);
      assert.ok(move, 'Expected at least one legal move in awaiting_move');
      const r = applyAction(state, { type: 'MOVE_TOKEN', actorColor: active, tokenId: move!.tokenId });
      assert.ok(r.accepted, r.reason);
      state = r.state;
    }
  }
  assert.equal(state.phase, 'game_over', `Match did not finish in ${steps} steps`);
  assert.ok(state.winner !== null);
  assert.equal(state.rankings.length, 4);
});

test('LocalMatchTransport snapshot round-trip and MastiKhor room code validator', async () => {
  assert.ok(isValidMastiKhorRoomCode('AB3X9'));
  assert.ok(isValidMastiKhorRoomCode('k7m2p'));
  assert.ok(!isValidMastiKhorRoomCode('AB12'));
  assert.ok(!isValidMastiKhorRoomCode('AB12-9'));

  const transport = new LocalMatchTransport(createInitialState(createDefaultConfig(2, 999)));
  await transport.dispatch({ type: 'ROLL_DICE', actorColor: 'red', forcedValue: 6 });
  const snap = transport.exportSnapshot();

  const restored = new LocalMatchTransport(createInitialState(createDefaultConfig(2, 1)));
  assert.ok(restored.applySnapshot(snap));
  assert.equal(restored.getState().currentRoll, 6);
  assert.equal(restored.getState().phase, 'awaiting_move');
  assert.equal(restored.getState().sequence, 1);
});
