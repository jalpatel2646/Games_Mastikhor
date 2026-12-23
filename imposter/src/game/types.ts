export type GameMode = 'classic' | 'undercover';

export type RoomPhase =
  | 'lobby'
  | 'role_reveal'
  | 'clues'
  | 'voting'
  | 'elimination_reveal'
  | 'imposter_guess'
  | 'round_summary';

export type PlayerRole = 'civilian' | 'imposter';

export type WordPackId =
  | 'all'
  | 'india'
  | 'food'
  | 'places'
  | 'movies'
  | 'tech'
  | 'animals'
  | 'sports'
  | 'daily';

export type AvatarColorId =
  | 'ruby'
  | 'emerald'
  | 'sapphire'
  | 'amber'
  | 'plum'
  | 'teal'
  | 'coral'
  | 'indigo';

export interface RoomSettings {
  mode: GameMode;
  packId: WordPackId;
  imposterCount: 1 | 2;
  clueRounds: 1 | 2;
  showCategoryHintToImposter: boolean;
  allowLastChanceGuess: boolean;
  clueTimerSec: 0 | 20 | 30 | 45;
  voteTimerSec: 0 | 30 | 45 | 60;
}

export interface PlayerPublic {
  id: string;
  name: string;
  color: AvatarColorId;
  isHost: boolean;
  isBot: boolean;
  connected: boolean;
  eliminated: boolean;
  readyForClues: boolean;
  hasVoted: boolean;
  score: number;
  wins: number;
  /** Revealed only after elimination_reveal / round_summary! */
  revealedRole: PlayerRole | null;
}

export interface ClueEntry {
  playerId: string;
  playerName: string;
  color: AvatarColorId;
  roundNumber: number;
  text: string;
  timedOut: boolean;
  timestamp: number;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  color: AvatarColorId;
  text: string;
  kind: 'chat' | 'reaction' | 'system';
  timestamp: number;
}

export interface SecretCardView {
  role: PlayerRole;
  /** Null for classic Imposter — NEVER crosses the wire! */
  word: string | null;
  /** Hint shown if civilian, or if imposter & showCategoryHintToImposter is ON, or undercover */
  categoryHint: string | null;
  packLabel: string;
}

export interface EliminationInfo {
  eliminatedPlayerId: string | null; // null = tie or skip
  eliminatedPlayerName: string | null;
  wasImposter: boolean;
  reason: 'voted' | 'tie' | 'skip';
  voteTally: Record<string, number>; // targetId or 'skip' -> count
  votesByVoter: Record<string, string>; // voterId -> targetId or 'skip'
}

export interface RoundSummary {
  winner: PlayerRole;
  winReason:
    | 'imposters_eliminated'
    | 'imposter_guessed_word'
    | 'imposter_survived'
    | 'imposter_outnumbered'
    | 'tie_escape';
  secretWord: string;
  decoyWord: string | null;
  categoryLabel: string;
  imposterIds: string[];
  imposterGuessAttempt: string | null;
  imposterGuessCorrect: boolean | null;
  pointsAwarded: Record<string, number>;
  voteTally: Record<string, number>;
  votesByVoter: Record<string, string>;
}

/**
 * Per-player sanitized room snapshot sent by the authoritative server.
 * Guarantees Classic Imposters can NEVER inspect DevTools to read the secret word.
 */
export interface RoomView {
  roomCode: string;
  phase: RoomPhase;
  roundNumber: number;
  cluePass: number; // 1 or 2 (or 3 on tie-breaker bonus round)
  maxCluePasses: number;
  settings: RoomSettings;
  hostId: string;
  yourPlayerId: string;
  players: PlayerPublic[];
  turnOrder: string[];
  activeCluePlayerId: string | null;
  clues: ClueEntry[];
  chat: ChatMessage[];
  phaseEndsAt: number | null;
  yourSecret: SecretCardView | null;
  yourVote: string | null; // playerId or 'skip'
  elimination: EliminationInfo | null;
  caughtImposterId: string | null;
  summary: RoundSummary | null;
  serverNow: number;
}

export const AVATAR_COLORS: Record<
  AvatarColorId,
  { hex: string; deep: string; soft: string; label: string }
> = {
  ruby: { hex: '#d43d48', deep: '#821922', soft: '#fbe7e9', label: 'Ruby' },
  emerald: { hex: '#1e965e', deep: '#105434', soft: '#e4f5ed', label: 'Emerald' },
  sapphire: { hex: '#2f6ad6', deep: '#183d82', soft: '#e7eefa', label: 'Sapphire' },
  amber: { hex: '#df9d18', deep: '#8a5d07', soft: '#fcf3db', label: 'Amber' },
  plum: { hex: '#8b4ac9', deep: '#4f2278', soft: '#f2eafb', label: 'Plum' },
  teal: { hex: '#18989e', deep: '#0d575b', soft: '#e3f4f5', label: 'Teal' },
  coral: { hex: '#e46842', deep: '#91381c', soft: '#fcebe5', label: 'Coral' },
  indigo: { hex: '#4f54c9', deep: '#292d7a', soft: '#eaeafb', label: 'Indigo' },
};

export const AVATAR_COLOR_IDS: readonly AvatarColorId[] = [
  'ruby',
  'emerald',
  'sapphire',
  'amber',
  'plum',
  'teal',
  'coral',
  'indigo',
];
