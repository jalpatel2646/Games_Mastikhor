import type { ApplyActionResult, GameAction, GameEvent, GameState, PlayerColor } from '../engine/types.ts';

export type TransportMode = 'local' | 'room';

export type ConnectionStatus = 'connected' | 'connecting' | 'reconnecting' | 'disconnected';

export interface StateSnapshotPayload {
  state: GameState;
  events: GameEvent[];
  roomCode?: string;
  serverTimestamp: number;
}

export type TransportListener = (payload: StateSnapshotPayload) => void;
export type ConnectionListener = (status: ConnectionStatus, detail?: string) => void;

/**
 * Abstract match transport contract.
 * - LocalMatchTransport runs the deterministic engine directly in-browser.
 * - RoomMatchTransportStub connects to MastiKhor's server-authoritative 5-character
 *   room code WebSocket API without changing a single line of engine, renderer, or UI code.
 */
export interface MatchTransport {
  readonly mode: TransportMode;
  readonly roomCode: string | null;
  readonly localSeatColors: readonly PlayerColor[] | null; // null = all human seats local
  getState(): GameState;
  dispatch(action: GameAction): Promise<ApplyActionResult>;
  subscribe(listener: TransportListener): () => void;
  onConnectionChange(listener: ConnectionListener): () => void;
  /** Read-only snapshot export for replay verification, reconnect hydration, or tests */
  exportSnapshot(): string;
  /** Hydrates state from a serialized server snapshot */
  applySnapshot(snapshotJson: string): boolean;
  dispose(): void;
}

export interface RoomActionEnvelope {
  roomCode: string;
  clientSeq: number;
  expectedSequence: number;
  action: GameAction;
}

export interface RoomServerMessage {
  type: 'STATE_SYNC' | 'ACTION_RESULT' | 'ROOM_ERROR' | 'PLAYER_PRESENCE';
  roomCode: string;
  state?: GameState;
  events?: GameEvent[];
  accepted?: boolean;
  reason?: string;
  serverTimestamp: number;
}
