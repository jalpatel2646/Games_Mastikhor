import {
  FINISH_PROGRESS,
  YARD_PROGRESS,
  isSafeTrackIndex,
  progressToTrackIndex,
} from '../engine/board.ts';
import { getActiveColor, getLegalMoves, stepsFromOpponentToTrack } from '../engine/rules.ts';
import type { Difficulty, GameState, LegalMove, PlayerColor } from '../engine/types.ts';

function isCellThreatened(
  state: GameState,
  color: PlayerColor,
  trackIndex: number | null,
): { threatened: boolean; attackerCount: number; nearestSteps: number } {
  if (trackIndex === null || isSafeTrackIndex(trackIndex)) {
    return { threatened: false, attackerCount: 0, nearestSteps: 99 };
  }
  let attackerCount = 0;
  let nearestSteps = 99;
  for (const oppColor of state.turnOrder) {
    if (oppColor === color) continue;
    for (const token of state.players[oppColor].tokens) {
      const dist = stepsFromOpponentToTrack(token, trackIndex);
      if (dist !== null) {
        attackerCount += 1;
        if (dist < nearestSteps) nearestSteps = dist;
      }
    }
  }
  return { threatened: attackerCount > 0, attackerCount, nearestSteps };
}

function getOpponentDangerAtProgress(state: GameState, color: PlayerColor, progress: number): number {
  const trackIdx = progressToTrackIndex(color, progress);
  const info = isCellThreatened(state, color, trackIdx);
  if (!info.threatened) return 0;
  // Closer attackers and multiple attackers increase exposure risk.
  return info.attackerCount * 16 + (7 - info.nearestSteps) * 4;
}

function scoreEasy(move: LegalMove, jitter: number): number {
  return (
    (move.reachesHome ? 35 : 0) +
    move.capturesTokenIds.length * 25 +
    (move.exitsYard ? 18 : 0) +
    jitter * 40
  );
}

function scoreMedium(move: LegalMove, jitter: number): number {
  let score = 0;
  if (move.reachesHome) score += 160;
  score += move.capturesTokenIds.length * 140;
  if (move.exitsYard) score += 95;
  if (move.toProgress >= 51 && move.fromProgress <= 50) score += 90; // enter home lane!
  if (move.landsOnSafe && !move.exitsYard) score += 55;
  if (move.formsBlockade) score += 45;
  // Advance tokens modestly further along the loop
  score += move.toProgress * 0.8;
  score += jitter * 12;
  return score;
}

function scoreHard(state: GameState, color: PlayerColor, move: LegalMove, jitter: number): number {
  let score = 0;

  // Immediate high-value objectives
  if (move.reachesHome) score += 260;
  if (move.capturesTokenIds.length > 0) {
    // Prefer knocking back opponents who are furthest along!
    let victimBonus = 0;
    for (const id of move.capturesTokenIds) {
      const oppColor = id.split('-')[0] as PlayerColor;
      const oppToken = state.players[oppColor].tokens.find((t) => t.id === id);
      if (oppToken) victimBonus += oppToken.progress * 1.4;
    }
    score += 210 * move.capturesTokenIds.length + victimBonus;
  }

  // Escaping existing danger is huge
  const currentDanger =
    move.fromProgress === YARD_PROGRESS ? 0 : getOpponentDangerAtProgress(state, color, move.fromProgress);
  const targetDanger = move.formsBlockade
    ? 0
    : getOpponentDangerAtProgress(state, color, move.toProgress);

  score += currentDanger * 1.85;
  score -= targetDanger * 1.55;

  // Entering home stretch = permanent immunity
  if (move.fromProgress <= 50 && move.toProgress >= 51 && !move.reachesHome) {
    score += 145;
  }

  // Getting a piece out of yard expands options & reduces dead rolls
  if (move.exitsYard) {
    const yardCount = state.players[color].tokens.filter((t) => t.progress === YARD_PROGRESS).length;
    score += 105 + yardCount * 12;
  }

  // Avoid casually abandoning a safe star unless making a strong play or moving into home stretch
  const fromTrack = progressToTrackIndex(color, move.fromProgress);
  if (isSafeTrackIndex(fromTrack) && !move.landsOnSafe && move.toProgress <= 50 && move.capturesTokenIds.length === 0) {
    score -= targetDanger > 0 ? 48 : 16;
  }

  if (move.landsOnSafe && !move.exitsYard) {
    score += 68;
  }
  if (move.formsBlockade) {
    score += 75;
  }

  // Penalize pushing a piece right next to the finish when another piece needs development,
  // unless it avoids danger or finishes quickly.
  if (move.toProgress === FINISH_PROGRESS - 1) {
    score += 22;
  }

  // Hunting value: being 1..6 steps BEHIND an opponent on a non-safe cell creates pressure
  if (move.toTrackIndex !== null && !move.landsOnSafe) {
    for (const oppColor of state.turnOrder) {
      if (oppColor === color) continue;
      for (const oppToken of state.players[oppColor].tokens) {
        if (oppToken.progress < 0 || oppToken.progress > 50) continue;
        const oppTrack = progressToTrackIndex(oppColor, oppToken.progress);
        if (oppTrack === null || isSafeTrackIndex(oppTrack)) continue;
        const d = (oppTrack - move.toTrackIndex + 52) % 52;
        if (d >= 1 && d <= 6 && move.toProgress + d <= 50) {
          score += 16 + (7 - d) * 2;
        }
      }
    }
  }

  // Steady racing bias so the bot closes games cleanly
  score += move.toProgress * 0.9;
  score += jitter * 4;
  return score;
}

/**
 * Selects a legal move for the active CPU player according to difficulty.
 * Uses an optional deterministic random function so tests can reproduce bot decisions.
 */
export function chooseCpuMove(
  state: GameState,
  difficulty: Difficulty,
  rand: () => number = Math.random,
): LegalMove | null {
  const moves = getLegalMoves(state);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  const color = getActiveColor(state);
  let best = moves[0];
  let bestScore = -Infinity;

  for (const move of moves) {
    const jitter = rand();
    let score = 0;
    if (difficulty === 'easy') {
      score = scoreEasy(move, jitter);
    } else if (difficulty === 'medium') {
      score = scoreMedium(move, jitter);
    } else {
      score = scoreHard(state, color, move, jitter);
    }

    if (score > bestScore) {
      bestScore = score;
      best = move;
    }
  }

  return best;
}

/** Natural thinking delay in milliseconds before a CPU rolls or moves */
export function getCpuDelayMs(phase: 'roll' | 'move', difficulty: Difficulty, reducedMotion: boolean): number {
  if (reducedMotion) return phase === 'roll' ? 220 : 180;
  const base = phase === 'roll' ? 460 : 520;
  const spread = difficulty === 'hard' ? 320 : 240;
  return Math.round(base + Math.random() * spread);
}
