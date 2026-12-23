import { cloneState } from '../engine/rules.ts';
import type { ApplyActionResult, GameAction, GameState, PlayerColor } from '../engine/types.ts';
import type {
  ConnectionListener,
  ConnectionStatus,
  MatchTransport,
  RoomActionEnvelope,
  RoomServerMessage,
  TransportListener,
} from './types.ts';

export interface RoomTransportOptions {
  /** WebSocket endpoint, e.g. wss://www.mastikhor.cv/api/rooms/ludo */
  wsUrl: string;
  /** 5-character room code matching MastiKhor's private room convention */
  roomCode: string;
  /** Which color seat this client controls */
  assignedColor: PlayerColor;
  /** Initial server-provided snapshot hydrated on room join */
  initialState: GameState;
}

const ROOM_CODE_PATTERN = /^[A-Z0-9]{5}$/;

export function isValidMastiKhorRoomCode(code: string): boolean {
  return ROOM_CODE_PATTERN.test(code.trim().toUpperCase());
}

/**
 * Typed WebSocket transport stub ready to plug into MastiKhor's
 * server-authoritative 5-character room code infrastructure.
 * Dice rolls are NEVER computed locally — actions carry no forcedValue and
 * the server owns rngState, sequence validation, and reconnect snapshots.
 */
export class MastiKhorRoomTransport implements MatchTransport {
  readonly mode = 'room' as const;
  readonly roomCode: string;
  readonly localSeatColors: readonly PlayerColor[];

  private state: GameState;
  private socket: WebSocket | null = null;
  private clientSeq = 0;
  private listeners = new Set<TransportListener>();
  private connectionListeners = new Set<ConnectionListener>();
  private pending = new Map<number, (result: ApplyActionResult) => void>();
  private readonly wsUrl: string;

  constructor(options: RoomTransportOptions) {
    const normalizedCode = options.roomCode.trim().toUpperCase();
    if (!isValidMastiKhorRoomCode(normalizedCode)) {
      throw new Error('Room code must be exactly 5 alphanumeric characters.');
    }
    this.roomCode = normalizedCode;
    this.wsUrl = options.wsUrl;
    this.localSeatColors = [options.assignedColor];
    this.state = cloneState(options.initialState);
  }

  connect(): void {
    this.emitConnection('connecting');
    const url = new URL(this.wsUrl);
    url.searchParams.set('room', this.roomCode);

    const ws = new WebSocket(url.toString());
    this.socket = ws;

    ws.addEventListener('open', () => {
      this.emitConnection('connected');
    });

    ws.addEventListener('message', (event) => {
      this.handleServerMessage(String(event.data));
    });

    ws.addEventListener('close', () => {
      this.emitConnection('disconnected', 'Room connection closed.');
    });

    ws.addEventListener('error', () => {
      this.emitConnection('reconnecting', 'Unable to reach room server.');
    });
  }

  getState(): GameState {
    return this.state;
  }

  dispatch(action: GameAction): Promise<ApplyActionResult> {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return Promise.resolve({
        accepted: false,
        reason: 'Room server not connected.',
        state: this.state,
        events: [],
      });
    }

    // Never transmit client-supplied forced dice values in server-authoritative rooms.
    const sanitizedAction: GameAction =
      action.type === 'ROLL_DICE'
        ? { type: 'ROLL_DICE', actorColor: action.actorColor }
        : action;

    const seq = ++this.clientSeq;
    const envelope: RoomActionEnvelope = {
      roomCode: this.roomCode,
      clientSeq: seq,
      expectedSequence: this.state.sequence,
      action: sanitizedAction,
    };

    return new Promise((resolve) => {
      this.pending.set(seq, resolve);
      this.socket!.send(JSON.stringify(envelope));
    });
  }

  subscribe(listener: TransportListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onConnectionChange(listener: ConnectionListener): () => void {
    this.connectionListeners.add(listener);
    return () => this.connectionListeners.delete(listener);
  }

  exportSnapshot(): string {
    return JSON.stringify({
      version: 1,
      roomCode: this.roomCode,
      state: this.state,
    });
  }

  applySnapshot(snapshotJson: string): boolean {
    try {
      const parsed = JSON.parse(snapshotJson) as { state?: GameState };
      if (!parsed.state) return false;
      this.state = cloneState(parsed.state);
      for (const listener of this.listeners) {
        listener({
          state: this.state,
          events: [],
          roomCode: this.roomCode,
          serverTimestamp: Date.now(),
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  private handleServerMessage(raw: string): void {
    try {
      const msg = JSON.parse(raw) as RoomServerMessage;
      if ((msg.type === 'STATE_SYNC' || msg.type === 'ACTION_RESULT') && msg.state) {
        this.state = cloneState(msg.state);
        const events = msg.events ?? [];
        for (const listener of this.listeners) {
          listener({
            state: this.state,
            events,
            roomCode: this.roomCode,
            serverTimestamp: msg.serverTimestamp,
          });
        }
        // Resolve oldest pending promise if server replied sequentially
        const firstKey = this.pending.keys().next().value;
        if (typeof firstKey === 'number') {
          const resolver = this.pending.get(firstKey);
          this.pending.delete(firstKey);
          resolver?.({
            accepted: msg.accepted !== false,
            reason: msg.reason,
            state: this.state,
            events,
          });
        }
      }
    } catch {
      // Ignore malformed frames
    }
  }

  private emitConnection(status: ConnectionStatus, detail?: string): void {
    for (const listener of this.connectionListeners) {
      listener(status, detail);
    }
  }

  dispose(): void {
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
    for (const resolver of this.pending.values()) {
      resolver({
        accepted: false,
        reason: 'Transport disposed.',
        state: this.state,
        events: [],
      });
    }
    this.pending.clear();
    this.listeners.clear();
    this.connectionListeners.clear();
  }
}
