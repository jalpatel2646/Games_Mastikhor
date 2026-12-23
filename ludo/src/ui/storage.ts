import type { GameState, PlayerColor } from '../engine/types.ts';

const STATS_KEY = 'mastikhor_ludo_stats_v1';
const AUTOSAVE_KEY = 'mastikhor_ludo_autosave_v1';
const SPEED_KEY = 'mastikhor_ludo_speed_v1';

export interface LifetimeStats {
  matchesPlayed: number;
  humanWins: number;
  currentStreak: number;
  bestStreak: number;
  totalCaptures: number;
  totalSixes: number;
}

const DEFAULT_STATS: LifetimeStats = {
  matchesPlayed: 0,
  humanWins: 0,
  currentStreak: 0,
  bestStreak: 0,
  totalCaptures: 0,
  totalSixes: 0,
};

export function loadLifetimeStats(): LifetimeStats {
  try {
    const raw = globalThis.localStorage?.getItem(STATS_KEY);
    if (!raw) return { ...DEFAULT_STATS };
    const parsed = JSON.parse(raw) as Partial<LifetimeStats>;
    return {
      matchesPlayed: Math.max(0, Number(parsed.matchesPlayed) || 0),
      humanWins: Math.max(0, Number(parsed.humanWins) || 0),
      currentStreak: Math.max(0, Number(parsed.currentStreak) || 0),
      bestStreak: Math.max(0, Number(parsed.bestStreak) || 0),
      totalCaptures: Math.max(0, Number(parsed.totalCaptures) || 0),
      totalSixes: Math.max(0, Number(parsed.totalSixes) || 0),
    };
  } catch {
    return { ...DEFAULT_STATS };
  }
}

export function recordMatchResult(state: GameState): LifetimeStats {
  const stats = loadLifetimeStats();
  const winner: PlayerColor | null = state.winner;
  if (!winner) return stats;

  const humanColors = state.turnOrder.filter((c) => state.players[c].controller === 'human');
  const hasHuman = humanColors.length > 0;
  const winnerIsHuman = state.players[winner].controller === 'human';

  stats.matchesPlayed += 1;
  if (hasHuman) {
    if (winnerIsHuman) {
      stats.humanWins += 1;
      stats.currentStreak += 1;
      if (stats.currentStreak > stats.bestStreak) {
        stats.bestStreak = stats.currentStreak;
      }
    } else {
      stats.currentStreak = 0;
    }
    for (const c of humanColors) {
      stats.totalCaptures += state.players[c].stats.captures;
      stats.totalSixes += state.players[c].stats.sixesRolled;
    }
  }

  try {
    globalThis.localStorage?.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota / iframe restrictions
  }
  return stats;
}

export function saveMatchSnapshot(snapshotJson: string): void {
  try {
    globalThis.localStorage?.setItem(AUTOSAVE_KEY, snapshotJson);
  } catch {
    // Ignore storage errors
  }
}

export function loadSavedMatchSnapshot(): string | null {
  try {
    const raw = globalThis.localStorage?.getItem(AUTOSAVE_KEY);
    return raw && raw.length > 20 ? raw : null;
  } catch {
    return null;
  }
}

export function clearSavedMatchSnapshot(): void {
  try {
    globalThis.localStorage?.removeItem(AUTOSAVE_KEY);
  } catch {
    // Ignore
  }
}

export function loadFastMode(): boolean {
  try {
    return globalThis.localStorage?.getItem(SPEED_KEY) === 'fast';
  } catch {
    return false;
  }
}

export function saveFastMode(fast: boolean): void {
  try {
    globalThis.localStorage?.setItem(SPEED_KEY, fast ? 'fast' : 'normal');
  } catch {
    // Ignore
  }
}
