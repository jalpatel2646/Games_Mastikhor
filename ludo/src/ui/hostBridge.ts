import type { GameState, PlayerColor } from '../engine/types.ts';

export type HostEventPayload =
  | { type: 'mastikhor:ludo:ready'; version: string }
  | {
      type: 'mastikhor:ludo:match_start';
      mode: 'classic' | 'quick';
      playerCount: number;
      humanCount: number;
    }
  | {
      type: 'mastikhor:ludo:match_complete';
      mode: 'classic' | 'quick';
      winner: PlayerColor;
      winnerName: string;
      winnerIsHuman: boolean;
      rankings: PlayerColor[];
      durationSec: number;
      capturesByWinner: number;
      sixesByWinner: number;
      turnsTotal: number;
    }
  | {
      type: 'mastikhor:ludo:ad_break_ready';
      reason: 'rematch' | 'new_setup';
      matchesCompleted: number;
    }
  | {
      type: 'mastikhor:ludo:share';
      text: string;
      url: string;
    };

/**
 * Lightweight postMessage bridge for embedding inside MastiKhor (`mastikhor.cv`).
 * Parent page can listen for `message` events to trigger:
 *   - inter-match ad breaks with cooldowns (never mid-turn!)
 *   - XP / coin rewards and match history logging
 *   - social share tracking
 */
export function emitHostEvent(payload: HostEventPayload): void {
  try {
    if (typeof window === 'undefined' || !window.parent || window.parent === window) {
      return;
    }
    window.parent.postMessage(payload, '*');
  } catch {
    // Ignore cross-origin frame restrictions
  }
}

export function buildMatchCompleteEvent(
  state: GameState,
  durationSec: number,
): HostEventPayload | null {
  if (!state.winner) return null;
  const winnerPlayer = state.players[state.winner];
  return {
    type: 'mastikhor:ludo:match_complete',
    mode: state.config.mode,
    winner: state.winner,
    winnerName: winnerPlayer.name,
    winnerIsHuman: winnerPlayer.controller === 'human',
    rankings: state.rankings,
    durationSec: Math.max(1, Math.round(durationSec)),
    capturesByWinner: winnerPlayer.stats.captures,
    sixesByWinner: winnerPlayer.stats.sixesRolled,
    turnsTotal: state.turnNumber,
  };
}

export const MASTIKHOR_LUDO_SHARE_URL = 'https://www.mastikhor.cv/games/ludo';
