import type {
  GameAction,
  GameEvent,
  GameState,
  HouseRules,
  MatchMode,
  PlayerColor,
  TurnTimerSeconds,
} from '../src/engine/types.ts';

export interface LobbySeatInfo {
  color: PlayerColor;
  occupied: boolean;
  name: string;
  isHost: boolean;
  isBot: boolean;
  connected: boolean;
}

export interface RoomLobbyState {
  roomCode: string;
  phase: 'lobby' | 'playing' | 'game_over';
  hostColor: PlayerColor;
  playerCount: 2 | 3 | 4;
  mode: MatchMode;
  turnTimerSeconds: TurnTimerSeconds;
  fillBots: boolean;
  houseRules: HouseRules;
  seats: LobbySeatInfo[];
}

export interface CreateRoomPayload {
  name: string;
  playerCount: 2 | 3 | 4;
  mode: MatchMode;
  turnTimerSeconds: TurnTimerSeconds;
  fillBots: boolean;
  houseRules: HouseRules;
}

export interface JoinRoomPayload {
  roomCode: string;
  name: string;
  playerToken?: string;
}

export interface UpdateLobbyPayload {
  playerCount?: 2 | 3 | 4;
  mode?: MatchMode;
  turnTimerSeconds?: TurnTimerSeconds;
  fillBots?: boolean;
  houseRules?: Partial<HouseRules>;
}

export type ClientToServerMessage =
  | { type: 'CREATE_ROOM'; requestId: string; payload: CreateRoomPayload }
  | { type: 'JOIN_ROOM'; requestId: string; payload: JoinRoomPayload }
  | { type: 'UPDATE_LOBBY'; requestId: string; payload: UpdateLobbyPayload }
  | { type: 'START_MATCH'; requestId: string }
  | { type: 'LEAVE_ROOM'; requestId: string }
  | {
      type: 'GAME_ACTION';
      requestId: string;
      expectedSequence: number;
      action: GameAction;
    }
  | { type: 'REMATCH'; requestId: string }
  | { type: 'PING'; ts: number };

export type ServerToClientMessage =
  | {
      type: 'ROOM_JOINED';
      requestId: string;
      roomCode: string;
      assignedColor: PlayerColor;
      playerToken: string;
      isHost: boolean;
      reconnected: boolean;
      lobby: RoomLobbyState;
      state: GameState | null;
      serverTimestamp: number;
    }
  | {
      type: 'LOBBY_UPDATE';
      roomCode: string;
      lobby: RoomLobbyState;
      serverTimestamp: number;
    }
  | {
      type: 'MATCH_STARTED';
      requestId?: string;
      roomCode: string;
      lobby: RoomLobbyState;
      state: GameState;
      events: GameEvent[];
      serverTimestamp: number;
    }
  | {
      type: 'ACTION_BROADCAST';
      requestId?: string;
      roomCode: string;
      state: GameState;
      events: GameEvent[];
      accepted: boolean;
      reason?: string;
      serverTimestamp: number;
    }
  | {
      type: 'STATE_SYNC';
      roomCode: string;
      lobby: RoomLobbyState;
      state: GameState | null;
      serverTimestamp: number;
    }
  | {
      type: 'ERROR';
      requestId?: string;
      code: string;
      message: string;
      serverTimestamp: number;
    }
  | {
      type: 'LEFT_ROOM';
      requestId: string;
      serverTimestamp: number;
    }
  | {
      type: 'PONG';
      ts: number;
      serverTimestamp: number;
    };

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;
export const ROOM_CODE_REGEX = /^[A-Z0-9]{5}$/;

export function sanitizePlayerName(raw: string, fallback: string): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, 14);
  return cleaned || fallback;
}
