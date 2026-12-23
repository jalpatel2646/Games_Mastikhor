export type PlayerColor = 'red' | 'green' | 'yellow' | 'blue';

export type Difficulty = 'easy' | 'medium' | 'hard';

export type MatchMode = 'classic' | 'quick';

export type TurnTimerSeconds = 0 | 20 | 30;

export type ControllerType = 'human' | 'cpu';

export interface HouseRules {
  /** Must roll a 6 to move a token out of the home yard. Default: true */
  requireSixToStart: boolean;
  /** Bonus turn on rolling 6, capturing an opponent, or finishing a token. Default: true */
  extraTurnOnSixCaptureFinish: boolean;
  /** Three consecutive 6s in a turn forfeit the turn without moving. Default: true */
  tripleSixForfeits: boolean;
  /** Two or more same-color tokens on a track cell block opponent passage/capture. Default: false */
  sameColorBlockade: boolean;
  /** Must roll the exact count needed to reach the center finish triangle. Default: true */
  exactRollToFinish: boolean;
  /** Automatically execute a move after a brief pause when only 1 legal token exists. Default: false */
  autoMoveSingleOption: boolean;
}

export interface PlayerSlotConfig {
  color: PlayerColor;
  name: string;
  active: boolean;
  controller: ControllerType;
  difficulty: Difficulty;
}

export interface MatchConfig {
  mode: MatchMode;
  playerCount: 2 | 3 | 4;
  turnTimerSeconds: TurnTimerSeconds;
  seed: number;
  houseRules: HouseRules;
  slots: PlayerSlotConfig[];
}

export interface TokenState {
  /** Unique id: `${color}-${index}` (index 0..3) */
  id: string;
  color: PlayerColor;
  index: 0 | 1 | 2 | 3;
  /**
   * -1: sitting in home yard well
   * 0..50: on the 52-cell outer track relative to player's start index
   * 51..55: inside the 5 colored home-stretch cells
   * 56: finished inside the center home triangle
   */
  progress: number;
}

export interface PlayerStats {
  captures: number;
  captured: number;
  sixesRolled: number;
  distanceTraveled: number;
  turnsTaken: number;
  safeLandings: number;
}

export interface PlayerState {
  color: PlayerColor;
  name: string;
  controller: ControllerType;
  difficulty: Difficulty;
  tokens: TokenState[];
  finishedRank: number | null; // 1..4 when finished
  stats: PlayerStats;
}

export type TurnPhase = 'awaiting_roll' | 'awaiting_move' | 'game_over';

export interface GameState {
  config: MatchConfig;
  /** Deterministic PRNG state for server-verifiable dice rolls */
  rngState: number;
  /** Active colors in clockwise turn order */
  turnOrder: PlayerColor[];
  activeColorIndex: number;
  phase: TurnPhase;
  currentRoll: number | null;
  consecutiveSixes: number;
  /** True when bonus roll was earned from capture/finish/six in the current turn */
  bonusTurnPending: boolean;
  /** Monotonic sequence counter for action reconciliation & replay verification */
  sequence: number;
  /** Total turns started across all players */
  turnNumber: number;
  /** ISO-less monotonic timestamp / revision for UI updates */
  players: Record<PlayerColor, PlayerState>;
  rankings: PlayerColor[];
  winner: PlayerColor | null;
  /** Last status toast key/message emitted by engine */
  lastNotice: GameNotice | null;
}

export type GameNoticeKind =
  | 'info'
  | 'six'
  | 'triple_six'
  | 'no_moves'
  | 'capture'
  | 'home'
  | 'safe'
  | 'timeout'
  | 'win';

export interface GameNotice {
  kind: GameNoticeKind;
  color: PlayerColor;
  text: string;
  seq: number;
}

export interface LegalMove {
  tokenId: string;
  tokenIndex: 0 | 1 | 2 | 3;
  fromProgress: number;
  toProgress: number;
  /** Outer-track index at destination, or null if in home stretch / finished */
  toTrackIndex: number | null;
  exitsYard: boolean;
  reachesHome: boolean;
  landsOnSafe: boolean;
  capturesTokenIds: string[];
  formsBlockade: boolean;
}

export type GameAction =
  | { type: 'ROLL_DICE'; actorColor: PlayerColor; forcedValue?: number }
  | { type: 'MOVE_TOKEN'; actorColor: PlayerColor; tokenId: string }
  | { type: 'SKIP_TURN'; actorColor: PlayerColor; reason: 'no_moves' | 'triple_six' }
  | { type: 'TIMEOUT_MOVE'; actorColor: PlayerColor }
  | { type: 'REMATCH'; seed?: number }
  | { type: 'SET_CONFIG'; config: MatchConfig };

export interface HopStep {
  progress: number;
  trackIndex: number | null;
}

export type GameEvent =
  | {
      type: 'DICE_ROLLED';
      color: PlayerColor;
      value: number;
      consecutiveSixes: number;
      hasLegalMoves: boolean;
      forfeitedTripleSix: boolean;
    }
  | {
      type: 'TOKEN_MOVED';
      color: PlayerColor;
      tokenId: string;
      fromProgress: number;
      toProgress: number;
      path: HopStep[];
      exitedYard: boolean;
      enteredHomeStretch: boolean;
      landedOnSafe: boolean;
      reachedHome: boolean;
    }
  | {
      type: 'TOKEN_CAPTURED';
      attackerColor: PlayerColor;
      attackerTokenId: string;
      victimColor: PlayerColor;
      victimTokenId: string;
      atTrackIndex: number;
      victimFromProgress: number;
    }
  | {
      type: 'TURN_SKIPPED';
      color: PlayerColor;
      reason: 'no_moves' | 'triple_six';
    }
  | {
      type: 'EXTRA_TURN';
      color: PlayerColor;
      reason: 'six' | 'capture' | 'home';
    }
  | {
      type: 'TURN_CHANGED';
      previousColor: PlayerColor;
      nextColor: PlayerColor;
      turnNumber: number;
    }
  | {
      type: 'PLAYER_FINISHED';
      color: PlayerColor;
      rank: number;
    }
  | {
      type: 'GAME_OVER';
      winner: PlayerColor;
      rankings: PlayerColor[];
    }
  | {
      type: 'MATCH_RESET';
      seed: number;
    };

export interface ApplyActionResult {
  accepted: boolean;
  reason?: string;
  state: GameState;
  events: GameEvent[];
}
