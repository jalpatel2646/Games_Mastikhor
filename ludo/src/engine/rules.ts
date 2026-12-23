import {
  ALL_COLORS,
  FINISH_PROGRESS,
  OUTER_TRACK_LENGTH,
  TOKENS_PER_PLAYER,
  YARD_PROGRESS,
  getDefaultActiveColors,
  isSafeTrackIndex,
  progressToTrackIndex,
} from './board.ts';
import { normalizeSeed, randomSeed, rollSeededDie } from './prng.ts';
import type {
  ApplyActionResult,
  GameAction,
  GameEvent,
  GameNotice,
  GameState,
  HopStep,
  HouseRules,
  LegalMove,
  MatchConfig,
  MatchMode,
  PlayerColor,
  PlayerState,
  TokenState,
} from './types.ts';

export const DEFAULT_HOUSE_RULES: HouseRules = {
  requireSixToStart: true,
  extraTurnOnSixCaptureFinish: true,
  tripleSixForfeits: true,
  sameColorBlockade: false,
  exactRollToFinish: true,
  autoMoveSingleOption: false,
};

const DEFAULT_NAMES: Record<PlayerColor, { human: string; cpu: string }> = {
  red: { human: 'Player 1', cpu: 'Aarav Bot' },
  green: { human: 'Player 2', cpu: 'Meera Bot' },
  yellow: { human: 'Player 3', cpu: 'Kabir Bot' },
  blue: { human: 'Player 4', cpu: 'Diya Bot' },
};

export function getTokensNeededToWin(mode: MatchMode): number {
  return mode === 'quick' ? 2 : TOKENS_PER_PLAYER;
}

export function createDefaultConfig(playerCount: 2 | 3 | 4 = 4, seed?: number): MatchConfig {
  const activeColors = new Set(getDefaultActiveColors(playerCount));
  return {
    mode: 'classic',
    playerCount,
    turnTimerSeconds: 0,
    seed: normalizeSeed(seed ?? randomSeed()),
    houseRules: { ...DEFAULT_HOUSE_RULES },
    slots: ALL_COLORS.map((color) => {
      const isHuman = color === 'red';
      return {
        color,
        name: isHuman ? 'You' : DEFAULT_NAMES[color].cpu,
        active: activeColors.has(color),
        controller: isHuman ? 'human' : 'cpu',
        difficulty: 'medium',
      };
    }),
  };
}

function createTokens(color: PlayerColor): TokenState[] {
  return ([0, 1, 2, 3] as const).map((index) => ({
    id: `${color}-${index}`,
    color,
    index,
    progress: YARD_PROGRESS,
  }));
}

function createPlayerState(config: MatchConfig, color: PlayerColor): PlayerState {
  const slot = config.slots.find((s) => s.color === color);
  const name = slot?.name.trim() || DEFAULT_NAMES[color].human;
  return {
    color,
    name,
    controller: slot?.controller ?? 'cpu',
    difficulty: slot?.difficulty ?? 'medium',
    tokens: createTokens(color),
    finishedRank: null,
    stats: {
      captures: 0,
      captured: 0,
      sixesRolled: 0,
      distanceTraveled: 0,
      turnsTaken: 0,
      safeLandings: 0,
    },
  };
}

export function cloneState(state: GameState): GameState {
  const players = {} as Record<PlayerColor, PlayerState>;
  for (const color of ALL_COLORS) {
    const p = state.players[color];
    players[color] = {
      ...p,
      tokens: p.tokens.map((t) => ({ ...t })),
      stats: { ...p.stats },
    };
  }
  return {
    ...state,
    config: {
      ...state.config,
      houseRules: { ...state.config.houseRules },
      slots: state.config.slots.map((s) => ({ ...s })),
    },
    turnOrder: [...state.turnOrder],
    players,
    rankings: [...state.rankings],
    lastNotice: state.lastNotice ? { ...state.lastNotice } : null,
  };
}

export function createInitialState(config: MatchConfig): GameState {
  const normalizedSeed = normalizeSeed(config.seed);
  const turnOrder = ALL_COLORS.filter((color) => {
    const slot = config.slots.find((s) => s.color === color);
    return slot ? slot.active : false;
  });

  if (turnOrder.length < 2) {
    throw new Error('Ludo requires at least 2 active players.');
  }

  const normalizedConfig: MatchConfig = {
    ...config,
    playerCount: turnOrder.length as 2 | 3 | 4,
    seed: normalizedSeed,
    houseRules: { ...config.houseRules },
    slots: config.slots.map((s) => ({
      ...s,
      active: turnOrder.includes(s.color),
      name: s.name.trim() || DEFAULT_NAMES[s.color].human,
    })),
  };

  const players = {} as Record<PlayerColor, PlayerState>;
  for (const color of ALL_COLORS) {
    players[color] = createPlayerState(normalizedConfig, color);
  }

  return {
    config: normalizedConfig,
    rngState: normalizedSeed,
    turnOrder,
    activeColorIndex: 0,
    phase: 'awaiting_roll',
    currentRoll: null,
    consecutiveSixes: 0,
    bonusTurnPending: false,
    sequence: 0,
    turnNumber: 1,
    players,
    rankings: [],
    winner: null,
    lastNotice: {
      kind: 'info',
      color: turnOrder[0],
      text: `${players[turnOrder[0]].name} to roll`,
      seq: 0,
    },
  };
}

export function getActiveColor(state: GameState): PlayerColor {
  return state.turnOrder[state.activeColorIndex];
}

export function getActivePlayer(state: GameState): PlayerState {
  return state.players[getActiveColor(state)];
}

export function getFinishedTokenCount(player: PlayerState): number {
  let count = 0;
  for (const t of player.tokens) {
    if (t.progress === FINISH_PROGRESS) count += 1;
  }
  return count;
}

export function getTokensOnTrackIndex(
  state: GameState,
  trackIndex: number,
  excludeColor?: PlayerColor,
): TokenState[] {
  const result: TokenState[] = [];
  for (const color of state.turnOrder) {
    if (color === excludeColor) continue;
    for (const token of state.players[color].tokens) {
      if (progressToTrackIndex(color, token.progress) === trackIndex) {
        result.push(token);
      }
    }
  }
  return result;
}

/**
 * Returns true if any opponent color has 2+ tokens forming a blockade at `trackIndex`.
 */
export function hasOpponentBlockadeAt(
  state: GameState,
  movingColor: PlayerColor,
  trackIndex: number,
): boolean {
  if (!state.config.houseRules.sameColorBlockade) return false;
  for (const color of state.turnOrder) {
    if (color === movingColor) continue;
    let count = 0;
    for (const token of state.players[color].tokens) {
      if (progressToTrackIndex(color, token.progress) === trackIndex) {
        count += 1;
        if (count >= 2) return true;
      }
    }
  }
  return false;
}

export function computeLegalMoves(
  state: GameState,
  color: PlayerColor,
  roll: number,
): LegalMove[] {
  if (roll < 1 || roll > 6) return [];
  const player = state.players[color];
  if (!player || !state.turnOrder.includes(color)) return [];

  const rules = state.config.houseRules;
  const moves: LegalMove[] = [];

  for (const token of player.tokens) {
    if (token.progress === FINISH_PROGRESS) continue;

    // Token sitting in yard
    if (token.progress === YARD_PROGRESS) {
      if (rules.requireSixToStart && roll !== 6) continue;
      const toProgress = 0;
      const toTrackIndex = progressToTrackIndex(color, toProgress);
      if (toTrackIndex !== null && hasOpponentBlockadeAt(state, color, toTrackIndex)) {
        continue;
      }
      const friendlyCount =
        toTrackIndex !== null
          ? player.tokens.filter((t) => progressToTrackIndex(color, t.progress) === toTrackIndex).length
          : 0;
      moves.push({
        tokenId: token.id,
        tokenIndex: token.index,
        fromProgress: YARD_PROGRESS,
        toProgress,
        toTrackIndex,
        exitsYard: true,
        reachesHome: false,
        landsOnSafe: isSafeTrackIndex(toTrackIndex),
        capturesTokenIds: [],
        formsBlockade: rules.sameColorBlockade && toTrackIndex !== null && friendlyCount >= 1,
      });
      continue;
    }

    // Token on board or home stretch
    const rawTarget = token.progress + roll;
    if (rules.exactRollToFinish && rawTarget > FINISH_PROGRESS) {
      continue;
    }
    const toProgress = Math.min(rawTarget, FINISH_PROGRESS);

    // Check intermediate & destination blockades on outer track
    let blocked = false;
    if (rules.sameColorBlockade) {
      for (let step = token.progress + 1; step <= Math.min(toProgress, 50); step += 1) {
        const trackIdx = progressToTrackIndex(color, step);
        if (trackIdx !== null && hasOpponentBlockadeAt(state, color, trackIdx)) {
          blocked = true;
          break;
        }
      }
    }
    if (blocked) continue;

    const toTrackIndex = progressToTrackIndex(color, toProgress);
    const reachesHome = toProgress === FINISH_PROGRESS;
    const landsOnSafe = isSafeTrackIndex(toTrackIndex);

    // Determine captures (only possible on non-safe outer track squares)
    const capturesTokenIds: string[] = [];
    if (toTrackIndex !== null && !landsOnSafe) {
      const opponents = getTokensOnTrackIndex(state, toTrackIndex, color);
      for (const opp of opponents) {
        capturesTokenIds.push(opp.id);
      }
    }

    const friendlyCount =
      toTrackIndex !== null
        ? player.tokens.filter(
            (t) => t.id !== token.id && progressToTrackIndex(color, t.progress) === toTrackIndex,
          ).length
        : 0;

    moves.push({
      tokenId: token.id,
      tokenIndex: token.index,
      fromProgress: token.progress,
      toProgress,
      toTrackIndex,
      exitsYard: false,
      reachesHome,
      landsOnSafe,
      capturesTokenIds,
      formsBlockade: rules.sameColorBlockade && toTrackIndex !== null && friendlyCount >= 1,
    });
  }

  return moves;
}

export function getLegalMoves(state: GameState): LegalMove[] {
  if (state.phase !== 'awaiting_move' || state.currentRoll === null) return [];
  return computeLegalMoves(state, getActiveColor(state), state.currentRoll);
}

function makeNotice(state: GameState, kind: GameNotice['kind'], color: PlayerColor, text: string): GameNotice {
  return { kind, color, text, seq: state.sequence };
}

function buildRankings(state: GameState, winnerColor: PlayerColor): PlayerColor[] {
  const remaining = state.turnOrder.filter((c) => c !== winnerColor);
  remaining.sort((a, b) => {
    const pa = state.players[a];
    const pb = state.players[b];
    const homeDiff = getFinishedTokenCount(pb) - getFinishedTokenCount(pa);
    if (homeDiff !== 0) return homeDiff;
    const progA = pa.tokens.reduce((sum, t) => sum + (t.progress >= 0 ? t.progress + 1 : 0), 0);
    const progB = pb.tokens.reduce((sum, t) => sum + (t.progress >= 0 ? t.progress + 1 : 0), 0);
    if (progB !== progA) return progB - progA;
    if (pb.stats.captures !== pa.stats.captures) return pb.stats.captures - pa.stats.captures;
    return state.turnOrder.indexOf(a) - state.turnOrder.indexOf(b);
  });
  return [winnerColor, ...remaining];
}

function advanceTurn(state: GameState, events: GameEvent[]): void {
  const prevColor = getActiveColor(state);
  const count = state.turnOrder.length;
  for (let offset = 1; offset <= count; offset += 1) {
    const candidateIdx = (state.activeColorIndex + offset) % count;
    const candidateColor = state.turnOrder[candidateIdx];
    if (state.players[candidateColor].finishedRank === null) {
      state.activeColorIndex = candidateIdx;
      state.currentRoll = null;
      state.consecutiveSixes = 0;
      state.bonusTurnPending = false;
      state.phase = 'awaiting_roll';
      state.turnNumber += 1;
      events.push({
        type: 'TURN_CHANGED',
        previousColor: prevColor,
        nextColor: candidateColor,
        turnNumber: state.turnNumber,
      });
      return;
    }
  }
}

function buildHopPath(color: PlayerColor, fromProgress: number, toProgress: number): HopStep[] {
  if (fromProgress === YARD_PROGRESS) {
    return [{ progress: 0, trackIndex: progressToTrackIndex(color, 0) }];
  }
  const steps: HopStep[] = [];
  for (let p = fromProgress + 1; p <= toProgress; p += 1) {
    steps.push({ progress: p, trackIndex: progressToTrackIndex(color, p) });
  }
  return steps;
}

function pickTimeoutMove(moves: LegalMove[]): LegalMove {
  return [...moves].sort((a, b) => {
    const score = (m: LegalMove): number =>
      (m.reachesHome ? 500 : 0) +
      m.capturesTokenIds.length * 300 +
      (m.exitsYard ? 180 : 0) +
      (m.landsOnSafe ? 120 : 0) +
      m.toProgress;
    return score(b) - score(a);
  })[0];
}

/**
 * Computes exact shortest distance (1..6) for `threatColor` to reach `targetTrackIndex`
 * on the outer loop (ignoring yard exits and blockades). Returns null if unreachable in 1..6.
 */
export function stepsFromOpponentToTrack(
  oppToken: TokenState,
  targetTrackIndex: number,
): number | null {
  if (oppToken.progress < 0 || oppToken.progress > 50) return null;
  const oppTrack = progressToTrackIndex(oppToken.color, oppToken.progress);
  if (oppTrack === null) return null;
  const dist = (targetTrackIndex - oppTrack + OUTER_TRACK_LENGTH) % OUTER_TRACK_LENGTH;
  if (dist < 1 || dist > 6) return null;
  // Make sure opponent wouldn't turn into their own home stretch before reaching targetTrackIndex
  if (oppToken.progress + dist > 50) return null;
  return dist;
}

/**
 * Pure deterministic reducer. Validates legality, returns immutable next state + ordered event log.
 */
export function applyAction(inputState: GameState, action: GameAction): ApplyActionResult {
  const reject = (reason: string): ApplyActionResult => ({
    accepted: false,
    reason,
    state: inputState,
    events: [],
  });

  if (action.type === 'SET_CONFIG') {
    const nextState = createInitialState(action.config);
    return {
      accepted: true,
      state: nextState,
      events: [{ type: 'MATCH_RESET', seed: nextState.config.seed }],
    };
  }

  if (action.type === 'REMATCH') {
    const nextConfig: MatchConfig = {
      ...inputState.config,
      seed: normalizeSeed(action.seed ?? randomSeed()),
      houseRules: { ...inputState.config.houseRules },
      slots: inputState.config.slots.map((s) => ({ ...s })),
    };
    const nextState = createInitialState(nextConfig);
    return {
      accepted: true,
      state: nextState,
      events: [{ type: 'MATCH_RESET', seed: nextState.config.seed }],
    };
  }

  if (inputState.phase === 'game_over') {
    return reject('Match is already over.');
  }

  const activeColor = getActiveColor(inputState);
  if (action.actorColor !== activeColor) {
    return reject(`It is ${activeColor}'s turn, not ${action.actorColor}'s.`);
  }

  if (action.type === 'TIMEOUT_MOVE') {
    if (inputState.phase === 'awaiting_roll') {
      return applyAction(inputState, { type: 'ROLL_DICE', actorColor: activeColor });
    }
    const moves = getLegalMoves(inputState);
    if (moves.length === 0) {
      return applyAction(inputState, {
        type: 'SKIP_TURN',
        actorColor: activeColor,
        reason: 'no_moves',
      });
    }
    return applyAction(inputState, {
      type: 'MOVE_TOKEN',
      actorColor: activeColor,
      tokenId: pickTimeoutMove(moves).tokenId,
    });
  }

  if (action.type === 'ROLL_DICE') {
    if (inputState.phase !== 'awaiting_roll') {
      return reject('Cannot roll dice during move phase.');
    }

    const state = cloneState(inputState);
    const events: GameEvent[] = [];
    const player = state.players[activeColor];
    state.sequence += 1;

    let value: number;
    if (
      typeof action.forcedValue === 'number' &&
      Number.isInteger(action.forcedValue) &&
      action.forcedValue >= 1 &&
      action.forcedValue <= 6
    ) {
      value = action.forcedValue;
    } else {
      const rolled = rollSeededDie(state.rngState);
      value = rolled.value;
      state.rngState = rolled.nextRngState;
    }

    state.currentRoll = value;
    player.stats.turnsTaken += 1;
    if (value === 6) {
      player.stats.sixesRolled += 1;
      state.consecutiveSixes += 1;
    } else {
      state.consecutiveSixes = 0;
    }

    const forfeitedTripleSix =
      state.config.houseRules.tripleSixForfeits && state.consecutiveSixes >= 3;

    const legalMoves = forfeitedTripleSix ? [] : computeLegalMoves(state, activeColor, value);

    events.push({
      type: 'DICE_ROLLED',
      color: activeColor,
      value,
      consecutiveSixes: state.consecutiveSixes,
      hasLegalMoves: legalMoves.length > 0,
      forfeitedTripleSix,
    });

    if (forfeitedTripleSix) {
      events.push({
        type: 'TURN_SKIPPED',
        color: activeColor,
        reason: 'triple_six',
      });
      state.lastNotice = makeNotice(
        state,
        'triple_six',
        activeColor,
        `${player.name} rolled three 6s — Turn forfeited!`,
      );
      advanceTurn(state, events);
      return { accepted: true, state, events };
    }

    if (legalMoves.length === 0) {
      events.push({
        type: 'TURN_SKIPPED',
        color: activeColor,
        reason: 'no_moves',
      });
      state.lastNotice = makeNotice(
        state,
        'no_moves',
        activeColor,
        `${player.name} rolled ${value} — No valid moves`,
      );
      advanceTurn(state, events);
      return { accepted: true, state, events };
    }

    state.phase = 'awaiting_move';
    state.bonusTurnPending =
      state.config.houseRules.extraTurnOnSixCaptureFinish && value === 6;

    if (value === 6) {
      state.lastNotice = makeNotice(
        state,
        'six',
        activeColor,
        `${player.name} rolled a 6! Pick a token`,
      );
    } else {
      state.lastNotice = makeNotice(
        state,
        'info',
        activeColor,
        `${player.name} rolled ${value}`,
      );
    }

    return { accepted: true, state, events };
  }

  if (action.type === 'SKIP_TURN') {
    if (inputState.phase === 'awaiting_roll') {
      return reject('Must roll before skipping turn.');
    }
    const moves = getLegalMoves(inputState);
    if (moves.length > 0 && action.reason === 'no_moves') {
      return reject('Cannot skip while legal moves exist.');
    }
    const state = cloneState(inputState);
    state.sequence += 1;
    const events: GameEvent[] = [{ type: 'TURN_SKIPPED', color: activeColor, reason: action.reason }];
    state.lastNotice = makeNotice(
      state,
      action.reason === 'triple_six' ? 'triple_six' : 'no_moves',
      activeColor,
      `${state.players[activeColor].name} — Turn skipped`,
    );
    advanceTurn(state, events);
    return { accepted: true, state, events };
  }

  if (action.type === 'MOVE_TOKEN') {
    if (inputState.phase !== 'awaiting_move' || inputState.currentRoll === null) {
      return reject('Must roll dice before moving a token.');
    }
    const legalMoves = getLegalMoves(inputState);
    const chosen = legalMoves.find((m) => m.tokenId === action.tokenId);
    if (!chosen) {
      return reject(`Token ${action.tokenId} is not a legal move.`);
    }

    const state = cloneState(inputState);
    const events: GameEvent[] = [];
    const player = state.players[activeColor];
    const token = player.tokens.find((t) => t.id === action.tokenId)!;
    const rolledValue = state.currentRoll!;
    state.sequence += 1;

    const path = buildHopPath(activeColor, chosen.fromProgress, chosen.toProgress);
    const enteredHomeStretch = chosen.fromProgress <= 50 && chosen.toProgress >= 51;

    token.progress = chosen.toProgress;
    player.stats.distanceTraveled += chosen.exitsYard ? 1 : chosen.toProgress - chosen.fromProgress;
    if (chosen.landsOnSafe && !chosen.exitsYard) {
      player.stats.safeLandings += 1;
    }

    events.push({
      type: 'TOKEN_MOVED',
      color: activeColor,
      tokenId: token.id,
      fromProgress: chosen.fromProgress,
      toProgress: chosen.toProgress,
      path,
      exitedYard: chosen.exitsYard,
      enteredHomeStretch,
      landedOnSafe: chosen.landsOnSafe,
      reachedHome: chosen.reachesHome,
    });

    // Execute captures if landing on vulnerable opponent tokens
    let capturedCount = 0;
    if (chosen.capturesTokenIds.length > 0 && chosen.toTrackIndex !== null) {
      for (const victimId of chosen.capturesTokenIds) {
        const victimColor = victimId.split('-')[0] as PlayerColor;
        const victimPlayer = state.players[victimColor];
        const victimToken = victimPlayer.tokens.find((t) => t.id === victimId);
        if (!victimToken) continue;
        const victimFromProgress = victimToken.progress;
        victimToken.progress = YARD_PROGRESS;
        capturedCount += 1;
        player.stats.captures += 1;
        victimPlayer.stats.captured += 1;
        events.push({
          type: 'TOKEN_CAPTURED',
          attackerColor: activeColor,
          attackerTokenId: token.id,
          victimColor,
          victimTokenId: victimToken.id,
          atTrackIndex: chosen.toTrackIndex,
          victimFromProgress,
        });
      }
    }

    // Check victory condition
    const finishedCount = getFinishedTokenCount(player);
    const neededToWin = getTokensNeededToWin(state.config.mode);

    if (finishedCount >= neededToWin) {
      const rankings = buildRankings(state, activeColor);
      rankings.forEach((c, idx) => {
        state.players[c].finishedRank = idx + 1;
      });
      state.rankings = rankings;
      state.winner = activeColor;
      state.phase = 'game_over';
      state.currentRoll = null;
      state.bonusTurnPending = false;
      events.push({ type: 'PLAYER_FINISHED', color: activeColor, rank: 1 });
      events.push({ type: 'GAME_OVER', winner: activeColor, rankings });
      state.lastNotice = makeNotice(
        state,
        'win',
        activeColor,
        `${player.name} wins the match!`,
      );
      return { accepted: true, state, events };
    }

    // Extra turn resolution
    const rules = state.config.houseRules;
    let extraReason: 'six' | 'capture' | 'home' | null = null;
    if (rules.extraTurnOnSixCaptureFinish) {
      if (capturedCount > 0) extraReason = 'capture';
      else if (chosen.reachesHome) extraReason = 'home';
      else if (rolledValue === 6) extraReason = 'six';
    }

    if (capturedCount > 0) {
      state.lastNotice = makeNotice(
        state,
        'capture',
        activeColor,
        `${player.name} captured ${capturedCount > 1 ? `${capturedCount} tokens` : 'a token'}! Bonus roll`,
      );
    } else if (chosen.reachesHome) {
      state.lastNotice = makeNotice(
        state,
        'home',
        activeColor,
        `${player.name} reached home! Bonus roll`,
      );
    } else if (chosen.landsOnSafe && !chosen.exitsYard) {
      state.lastNotice = makeNotice(
        state,
        'safe',
        activeColor,
        `${player.name} landed on a safe star`,
      );
    }

    if (extraReason !== null) {
      state.phase = 'awaiting_roll';
      state.currentRoll = null;
      state.bonusTurnPending = false;
      events.push({ type: 'EXTRA_TURN', color: activeColor, reason: extraReason });
      if (capturedCount === 0 && !chosen.reachesHome && extraReason === 'six') {
        state.lastNotice = makeNotice(
          state,
          'six',
          activeColor,
          `${player.name} gets another roll!`,
        );
      }
      return { accepted: true, state, events };
    }

    advanceTurn(state, events);
    if (!state.lastNotice || state.lastNotice.seq !== state.sequence) {
      state.lastNotice = makeNotice(
        state,
        'info',
        getActiveColor(state),
        `${state.players[getActiveColor(state)].name} to roll`,
      );
    }
    return { accepted: true, state, events };
  }

  return reject('Unknown action.');
}
