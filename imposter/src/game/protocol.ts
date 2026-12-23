import type { AvatarColorId, RoomSettings, RoomView } from './types.ts';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;
export const ROOM_CODE_REGEX = /^[A-Z0-9]{5}$/;

export interface CreateRoomPayload {
  name: string;
  color: AvatarColorId;
  settings: Partial<RoomSettings>;
}

export interface JoinRoomPayload {
  roomCode: string;
  name: string;
  color: AvatarColorId;
  playerToken?: string;
}

export type ClientMessage =
  | { type: 'CREATE_ROOM'; requestId: string; payload: CreateRoomPayload }
  | { type: 'JOIN_ROOM'; requestId: string; payload: JoinRoomPayload }
  | { type: 'UPDATE_SETTINGS'; requestId: string; payload: Partial<RoomSettings> }
  | { type: 'ADD_BOT'; requestId: string }
  | { type: 'REMOVE_PLAYER'; requestId: string; targetPlayerId: string }
  | { type: 'START_GAME'; requestId: string }
  | { type: 'MARK_READY'; requestId: string }
  | { type: 'SUBMIT_CLUE'; requestId: string; text: string }
  | { type: 'CAST_VOTE'; requestId: string; targetId: string } // playerId or 'skip'
  | { type: 'SUBMIT_GUESS'; requestId: string; guess: string }
  | { type: 'SEND_CHAT'; requestId: string; text: string; kind: 'chat' | 'reaction' }
  | { type: 'NEXT_ROUND'; requestId: string }
  | { type: 'BACK_TO_LOBBY'; requestId: string }
  | { type: 'LEAVE_ROOM'; requestId: string }
  | { type: 'PING'; ts: number };

export type ServerMessage =
  | {
      type: 'ROOM_JOINED';
      requestId: string;
      roomCode: string;
      playerId: string;
      playerToken: string;
      reconnected: boolean;
      view: RoomView;
    }
  | {
      type: 'ROOM_VIEW';
      requestId?: string;
      roomCode: string;
      view: RoomView;
      eventTag?:
        | 'player_joined'
        | 'player_left'
        | 'round_started'
        | 'clues_started'
        | 'clue_submitted'
        | 'voting_started'
        | 'vote_cast'
        | 'elimination'
        | 'imposter_guess'
        | 'round_over'
        | 'chat';
    }
  | { type: 'LEFT_ROOM'; requestId: string }
  | { type: 'ERROR'; requestId?: string; code: string; message: string }
  | { type: 'PONG'; ts: number };

export function sanitizeName(raw: string, fallback: string): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, 14);
  return cleaned || fallback;
}

export function sanitizeClue(raw: string): string {
  // Single word / short phrase clue (max 24 chars, strip control chars)
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 24);
  // Enforce single clue word (allow hyphens for words like "Wi-Fi")
  const firstWord = cleaned.split(' ')[0] ?? '';
  return firstWord;
}

export function sanitizeChatText(raw: string): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, 120);
}
