import type { PlayerColor } from './types.ts';

/**
 * Single source of truth for the classic 15x15 Ludo board geometry,
 * track indices, home-lane paths, safe squares, yard wells, and visual palette.
 */

export const GRID_SIZE = 15;
export const OUTER_TRACK_LENGTH = 52;
export const HOME_STRETCH_LENGTH = 5; // 5 colored squares (progress 51..55)
export const FINISH_PROGRESS = 56; // 6th step from entry gate enters center triangle
export const YARD_PROGRESS = -1;
export const TOKENS_PER_PLAYER = 4;

export interface GridPoint {
  readonly col: number;
  readonly row: number;
}

export interface ColorPalette {
  readonly label: string;
  readonly shortName: string;
  readonly primary: string;
  readonly deep: string;
  readonly light: string;
  readonly highlight: string;
  readonly softTint: string;
  readonly yardBorder: string;
  readonly yardBg: string;
  readonly laneFill: string;
}

export const ALL_COLORS: readonly PlayerColor[] = ['red', 'green', 'yellow', 'blue'];

export const COLOR_PALETTE: Record<PlayerColor, ColorPalette> = {
  red: {
    label: 'Crimson Red',
    shortName: 'Red',
    primary: '#c9343e',
    deep: '#7c1820',
    light: '#e85b64',
    highlight: '#ffd0d3',
    softTint: '#fbe7e8',
    yardBorder: '#9b222a',
    yardBg: '#b82c36',
    laneFill: '#d84f58',
  },
  green: {
    label: 'Emerald Green',
    shortName: 'Green',
    primary: '#1e8a58',
    deep: '#0f5032',
    light: '#3fb07a',
    highlight: '#c5f4dc',
    softTint: '#e4f5ec',
    yardBorder: '#156640',
    yardBg: '#1c7c4f',
    laneFill: '#35a36e',
  },
  yellow: {
    label: 'Saffron Gold',
    shortName: 'Gold',
    primary: '#dca01a',
    deep: '#8e6106',
    light: '#f1c24c',
    highlight: '#fff2be',
    softTint: '#fcf3d8',
    yardBorder: '#a8740a',
    yardBg: '#c98f13',
    laneFill: '#e8b63a',
  },
  blue: {
    label: 'Royal Blue',
    shortName: 'Blue',
    primary: '#295bbd',
    deep: '#153474',
    light: '#4f82dc',
    highlight: '#cbe0ff',
    softTint: '#e5eefb',
    yardBorder: '#1c428f',
    yardBg: '#2351aa',
    laneFill: '#4576cf',
  },
};

/**
 * 52-cell outer loop traced strictly clockwise starting at Red's colored start cell (1,6).
 * Every pair is orthogonally adjacent except the 4 standard corner notches around the 3x3 center:
 *   4 (5,6) -> 5 (6,5)
 *   17 (8,5) -> 18 (9,6)
 *   30 (9,8) -> 31 (8,9)
 *   43 (6,9) -> 44 (5,8)
 */
export const OUTER_TRACK: readonly GridPoint[] = [
  // 0..4: top-left horizontal arm moving right
  { col: 1, row: 6 }, // 0: RED START
  { col: 2, row: 6 },
  { col: 3, row: 6 },
  { col: 4, row: 6 },
  { col: 5, row: 6 },
  // 5..10: top vertical arm left side moving up
  { col: 6, row: 5 },
  { col: 6, row: 4 },
  { col: 6, row: 3 },
  { col: 6, row: 2 }, // 8: STAR SAFE
  { col: 6, row: 1 },
  { col: 6, row: 0 },
  // 11: top center turn (Green home-lane gate)
  { col: 7, row: 0 },
  // 12..17: top vertical arm right side moving down
  { col: 8, row: 0 },
  { col: 8, row: 1 }, // 13: GREEN START
  { col: 8, row: 2 },
  { col: 8, row: 3 },
  { col: 8, row: 4 },
  { col: 8, row: 5 },
  // 18..23: right horizontal arm top side moving right
  { col: 9, row: 6 },
  { col: 10, row: 6 },
  { col: 11, row: 6 },
  { col: 12, row: 6 }, // 21: STAR SAFE
  { col: 13, row: 6 },
  { col: 14, row: 6 },
  // 24: right center turn (Yellow home-lane gate)
  { col: 14, row: 7 },
  // 25..30: right horizontal arm bottom side moving left
  { col: 14, row: 8 },
  { col: 13, row: 8 }, // 26: YELLOW START
  { col: 12, row: 8 },
  { col: 11, row: 8 },
  { col: 10, row: 8 },
  { col: 9, row: 8 },
  // 31..36: bottom vertical arm right side moving down
  { col: 8, row: 9 },
  { col: 8, row: 10 },
  { col: 8, row: 11 },
  { col: 8, row: 12 }, // 34: STAR SAFE
  { col: 8, row: 13 },
  { col: 8, row: 14 },
  // 37: bottom center turn (Blue home-lane gate)
  { col: 7, row: 14 },
  // 38..43: bottom vertical arm left side moving up
  { col: 6, row: 14 },
  { col: 6, row: 13 }, // 39: BLUE START
  { col: 6, row: 12 },
  { col: 6, row: 11 },
  { col: 6, row: 10 },
  { col: 6, row: 9 },
  // 44..49: left horizontal arm bottom side moving left
  { col: 5, row: 8 },
  { col: 4, row: 8 },
  { col: 3, row: 8 },
  { col: 2, row: 8 }, // 47: STAR SAFE
  { col: 1, row: 8 },
  { col: 0, row: 8 },
  // 50: left center turn (Red home-lane gate)
  { col: 0, row: 7 },
  // 51: wrap back to 0 (1,6)
  { col: 0, row: 6 },
];

export const START_TRACK_INDEX: Record<PlayerColor, number> = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39,
};

/** Home-lane entry gate index on the outer track (progress === 50) */
export const HOME_ENTRY_GATE_INDEX: Record<PlayerColor, number> = {
  red: 50,
  green: 11,
  yellow: 24,
  blue: 37,
};

/** The 4 inlaid gold star safe cells on the outer track */
export const STAR_SAFE_INDICES: readonly number[] = [8, 21, 34, 47];

/** The 4 colored start safe cells on the outer track */
export const START_SAFE_INDICES: readonly number[] = [0, 13, 26, 39];

/** All 8 safe squares on the outer track */
export const SAFE_TRACK_INDICES: ReadonlySet<number> = new Set([
  ...START_SAFE_INDICES,
  ...STAR_SAFE_INDICES,
]);

/** Colored start square ownership for board rendering */
export const TRACK_START_COLOR: Readonly<Record<number, PlayerColor>> = {
  0: 'red',
  13: 'green',
  26: 'yellow',
  39: 'blue',
};

/** The 5 colored home-stretch tiles per player (progress 51..55) */
export const HOME_STRETCH_CELLS: Record<PlayerColor, readonly GridPoint[]> = {
  red: [
    { col: 1, row: 7 },
    { col: 2, row: 7 },
    { col: 3, row: 7 },
    { col: 4, row: 7 },
    { col: 5, row: 7 },
  ],
  green: [
    { col: 7, row: 1 },
    { col: 7, row: 2 },
    { col: 7, row: 3 },
    { col: 7, row: 4 },
    { col: 7, row: 5 },
  ],
  yellow: [
    { col: 13, row: 7 },
    { col: 12, row: 7 },
    { col: 11, row: 7 },
    { col: 10, row: 7 },
    { col: 9, row: 7 },
  ],
  blue: [
    { col: 7, row: 13 },
    { col: 7, row: 12 },
    { col: 7, row: 11 },
    { col: 7, row: 10 },
    { col: 7, row: 9 },
  ],
};

/** 6x6 corner yard bounds (in grid units) */
export const YARD_BOUNDS: Record<PlayerColor, { col: number; row: number; size: number }> = {
  red: { col: 0, row: 0, size: 6 },
  green: { col: 9, row: 0, size: 6 },
  yellow: { col: 9, row: 9, size: 6 },
  blue: { col: 0, row: 9, size: 6 },
};

/**
 * Exact center coordinates (in grid units, where cell (c,r) spans [c..c+1, r..r+1])
 * of the 4 recessed circular token wells inside each 6x6 corner yard.
 */
export const YARD_WELLS: Record<PlayerColor, readonly GridPoint[]> = {
  red: [
    { col: 2.0, row: 2.0 },
    { col: 4.0, row: 2.0 },
    { col: 2.0, row: 4.0 },
    { col: 4.0, row: 4.0 },
  ],
  green: [
    { col: 11.0, row: 2.0 },
    { col: 13.0, row: 2.0 },
    { col: 11.0, row: 4.0 },
    { col: 13.0, row: 4.0 },
  ],
  yellow: [
    { col: 11.0, row: 11.0 },
    { col: 13.0, row: 11.0 },
    { col: 11.0, row: 13.0 },
    { col: 13.0, row: 13.0 },
  ],
  blue: [
    { col: 2.0, row: 11.0 },
    { col: 4.0, row: 11.0 },
    { col: 2.0, row: 13.0 },
    { col: 4.0, row: 13.0 },
  ],
};

/** Center finish slot coordinates inside each player's center triangle (grid units) */
export const FINISH_SLOTS: Record<PlayerColor, readonly GridPoint[]> = {
  red: [
    { col: 6.32, row: 7.5 },
    { col: 6.66, row: 7.05 },
    { col: 6.66, row: 7.95 },
    { col: 6.86, row: 7.5 },
  ],
  green: [
    { col: 7.5, row: 6.32 },
    { col: 7.05, row: 6.66 },
    { col: 7.95, row: 6.66 },
    { col: 7.5, row: 6.86 },
  ],
  yellow: [
    { col: 8.68, row: 7.5 },
    { col: 8.34, row: 7.05 },
    { col: 8.34, row: 7.95 },
    { col: 8.14, row: 7.5 },
  ],
  blue: [
    { col: 7.5, row: 8.68 },
    { col: 7.05, row: 8.34 },
    { col: 7.95, row: 8.34 },
    { col: 7.5, row: 8.14 },
  ],
};

/** Center target of each player's finish triangle (used for landing/burst effects) */
export const FINISH_CENTERS: Record<PlayerColor, GridPoint> = {
  red: { col: 6.62, row: 7.5 },
  green: { col: 7.5, row: 6.62 },
  yellow: { col: 8.38, row: 7.5 },
  blue: { col: 7.5, row: 8.38 },
};

/** Directional arrows inside the 4 home-lane entry gates */
export const HOME_GATE_DIRECTION: Record<PlayerColor, { dx: number; dy: number }> = {
  red: { dx: 1, dy: 0 },
  green: { dx: 0, dy: 1 },
  yellow: { dx: -1, dy: 0 },
  blue: { dx: 0, dy: -1 },
};

/**
 * Converts a player's token progress to the outer loop index (0..51),
 * or null if the token is still in the yard (-1) or inside the home stretch/center (51..56).
 */
export function progressToTrackIndex(color: PlayerColor, progress: number): number | null {
  if (progress < 0 || progress > 50) return null;
  return (START_TRACK_INDEX[color] + progress) % OUTER_TRACK_LENGTH;
}

/**
 * Returns true if the given outer track index is a safe square (colored start or gold star).
 */
export function isSafeTrackIndex(trackIndex: number | null): boolean {
  return trackIndex !== null && SAFE_TRACK_INDICES.has(trackIndex);
}

/**
 * Returns the exact grid CENTER coordinate (in [0..15] space) for any token state.
 */
export function getTokenGridCenter(color: PlayerColor, tokenIndex: 0 | 1 | 2 | 3, progress: number): GridPoint {
  if (progress === YARD_PROGRESS) {
    return YARD_WELLS[color][tokenIndex];
  }
  if (progress >= 0 && progress <= 50) {
    const idx = (START_TRACK_INDEX[color] + progress) % OUTER_TRACK_LENGTH;
    const cell = OUTER_TRACK[idx];
    return { col: cell.col + 0.5, row: cell.row + 0.5 };
  }
  if (progress >= 51 && progress <= 55) {
    const cell = HOME_STRETCH_CELLS[color][progress - 51];
    return { col: cell.col + 0.5, row: cell.row + 0.5 };
  }
  return FINISH_SLOTS[color][tokenIndex];
}

/**
 * Returns the active turn order for 2P, 3P, or 4P.
 * In 2P mode, players sit diagonally opposite (Red top-left vs Yellow bottom-right).
 */
export function getDefaultActiveColors(playerCount: 2 | 3 | 4): PlayerColor[] {
  if (playerCount === 2) return ['red', 'yellow'];
  if (playerCount === 3) return ['red', 'green', 'yellow'];
  return ['red', 'green', 'yellow', 'blue'];
}

/**
 * Computes forward steps from `fromTrackIndex` to `toTrackIndex` going clockwise around the 52-cell loop.
 */
export function clockwiseDistance(fromTrackIndex: number, toTrackIndex: number): number {
  return (toTrackIndex - fromTrackIndex + OUTER_TRACK_LENGTH) % OUTER_TRACK_LENGTH;
}
