import type {
  ClientToServerMessage,
  CreateRoomPayload,
  RoomLobbyState,
  ServerToClientMessage,
  UpdateLobbyPayload,
} from '../../server/protocol.ts';
import type { GameAction, GameEvent, GameState, PlayerColor } from '../engine/types.ts';
import type { ConnectionStatus } from './types.ts';

const SESSION_KEY = 'mastikhor_ludo_online_session_v1';

export interface SavedRoomSession {
  roomCode: string;
  playerToken: string;
  name: string;
  wsUrl: string;
}

export interface RoomActionEventPayload {
  state: GameState;
  events: GameEvent[];
  accepted: boolean;
  reason?: string;
}

export interface OnlineClientCallbacks {
  onConnection: (status: ConnectionStatus, detail?: string) => void;
  onLobbyUpdate: (lobby: RoomLobbyState) => void;
  onMatchStarted: (lobby: RoomLobbyState, state: GameState, events: GameEvent[]) => void;
  onActionBroadcast: (payload: RoomActionEventPayload) => void;
  onStateSync: (lobby: RoomLobbyState, state: GameState | null) => void;
  onError: (code: string, message: string) => void;
}

export function resolveDefaultWsUrl(): string {
  // 1) Explicit query override (?ws=wss://...)
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const paramWs = params.get('ws');
    if (paramWs && /^wss?:\/\//i.test(paramWs)) {
      return paramWs;
    }
  }
  // 2) Vite build-time env var
  const envUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_LUDO_WS_URL;
  if (envUrl && /^wss?:\/\//i.test(envUrl)) {
    return envUrl;
  }
  // 3) Smart local default when testing on localhost / 127.0.0.1
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return `ws://${host}:8787`;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ludo-ws`;
  }
  return 'ws://127.0.0.1:8787';
}

export function readInviteRoomCode(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('room')?.trim().toUpperCase() ?? '';
  return /^[A-Z0-9]{5}$/.test(code) ? code : null;
}

export function saveRoomSession(session: SavedRoomSession): void {
  try {
    globalThis.sessionStorage?.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage access errors
  }
}

export function loadRoomSession(): SavedRoomSession | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedRoomSession>;
    if (!parsed.roomCode || !parsed.playerToken || !parsed.wsUrl) return null;
    return {
      roomCode: parsed.roomCode,
      playerToken: parsed.playerToken,
      name: parsed.name || 'Player',
      wsUrl: parsed.wsUrl,
    };
  } catch {
    return null;
  }
}

export function clearRoomSession(): void {
  try {
    globalThis.sessionStorage?.removeItem(SESSION_KEY);
  } catch {
    // Ignore
  }
}

interface PendingRequest {
  resolve: (msg: ServerToClientMessage) => void;
  reject: (err: Error) => void;
  timer: number;
}

/**
 * Full-featured browser WebSocket client for MastiKhor's 5-character Ludo rooms.
 * Supports room creation, joining, invite links, host lobby config, live server-authoritative
 * action broadcasts, automatic ping keep-alive, and seamless reconnect via sessionStorage token.
 */
export class LudoOnlineClient {
  private wsUrl: string;
  private socket: WebSocket | null = null;
  private callbacks: OnlineClientCallbacks;
  private pending = new Map<string, PendingRequest>();
  private reqCounter = 0;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private manuallyClosed = false;

  roomCode: string | null = null;
  assignedColor: PlayerColor | null = null;
  playerToken: string | null = null;
  isHost = false;
  lobby: RoomLobbyState | null = null;
  lastState: GameState | null = null;

  constructor(wsUrl: string, callbacks: OnlineClientCallbacks) {
    this.wsUrl = wsUrl;
    this.callbacks = callbacks;
  }

  getWsUrl(): string {
    return this.wsUrl;
  }

  setWsUrl(url: string): void {
    const clean = url.trim();
    if (clean === this.wsUrl && this.isConnected()) return;
    this.wsUrl = clean;
    this.disconnect();
  }

  isConnected(): boolean {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  private nextReqId(): string {
    this.reqCounter += 1;
    return `r-${this.reqCounter}-${Date.now().toString(36)}`;
  }

  connect(): Promise<void> {
    if (this.isConnected()) return Promise.resolve();
    if (this.socket && this.socket.readyState === WebSocket.CONNECTING) {
      return new Promise((resolve, reject) => {
        const ws = this.socket!;
        const onOpen = () => {
          cleanup();
          resolve();
        };
        const onErr = () => {
          cleanup();
          reject(new Error('Could not connect to multiplayer server.'));
        };
        const cleanup = () => {
          ws.removeEventListener('open', onOpen);
          ws.removeEventListener('error', onErr);
        };
        ws.addEventListener('open', onOpen);
        ws.addEventListener('error', onErr);
      });
    }

    this.manuallyClosed = false;
    this.callbacks.onConnection('connecting');

    return new Promise((resolve, reject) => {
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(this.wsUrl);
      } catch {
        this.callbacks.onConnection('disconnected', 'Invalid server URL.');
        reject(new Error('Invalid WebSocket server URL.'));
        return;
      }
      this.socket = ws;

      const connectTimeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          ws.close();
          this.callbacks.onConnection('disconnected', 'Server timed out.');
          reject(new Error(`Unable to reach room server at ${this.wsUrl}`));
        }
      }, 6500);

      ws.addEventListener('open', () => {
        window.clearTimeout(connectTimeout);
        this.reconnectAttempts = 0;
        this.callbacks.onConnection('connected');
        this.startPing();
        if (!settled) {
          settled = true;
          resolve();
        }
        // Auto-reconnect into active room if socket bounced mid-game
        if (this.roomCode && this.playerToken) {
          void this.rejoinSilently();
        }
      });

      ws.addEventListener('message', (event) => {
        this.handleIncoming(String(event.data));
      });

      ws.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(connectTimeout);
          this.callbacks.onConnection('disconnected', 'Server unreachable.');
          reject(new Error(`Unable to reach room server at ${this.wsUrl}`));
        }
      });

      ws.addEventListener('close', () => {
        window.clearTimeout(connectTimeout);
        this.stopPing();
        if (this.socket === ws) this.socket = null;
        this.rejectAllPending('Connection closed.');
        if (!this.manuallyClosed && this.roomCode && this.playerToken) {
          this.scheduleReconnect();
        } else {
          this.callbacks.onConnection('disconnected');
        }
      });
    });
  }

  private async rejoinSilently(): Promise<void> {
    if (!this.roomCode || !this.playerToken) return;
    try {
      const saved = loadRoomSession();
      const res = await this.sendRequest({
        type: 'JOIN_ROOM',
        requestId: this.nextReqId(),
        payload: {
          roomCode: this.roomCode,
          name: saved?.name ?? 'Player',
          playerToken: this.playerToken,
        },
      });
      if (res.type === 'ROOM_JOINED') {
        this.applyJoinedPayload(res, saved?.name ?? 'Player');
        this.callbacks.onStateSync(res.lobby, res.state);
      }
    } catch {
      // Handled by reconnect backoff
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectAttempts += 1;
    const waitMs = Math.min(8000, 1000 * Math.pow(1.6, this.reconnectAttempts - 1));
    this.callbacks.onConnection('reconnecting', `Reconnecting (${this.reconnectAttempts})…`);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.manuallyClosed || !this.roomCode) return;
      void this.connect().catch(() => {
        if (!this.manuallyClosed && this.roomCode) this.scheduleReconnect();
      });
    }, waitMs);
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (this.isConnected()) {
        this.socket!.send(JSON.stringify({ type: 'PING', ts: Date.now() }));
      }
    }, 20_000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private rejectAllPending(reason: string): void {
    for (const [, p] of this.pending) {
      window.clearTimeout(p.timer);
      p.reject(new Error(reason));
    }
    this.pending.clear();
  }

  private sendRequest(msg: ClientToServerMessage & { requestId: string }): Promise<ServerToClientMessage> {
    if (!this.isConnected()) {
      return Promise.reject(new Error('Not connected to multiplayer server.'));
    }
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(msg.requestId);
        reject(new Error('Server request timed out.'));
      }, 8000);
      this.pending.set(msg.requestId, { resolve, reject, timer });
      this.socket!.send(JSON.stringify(msg));
    });
  }

  private handleIncoming(raw: string): void {
    let msg: ServerToClientMessage;
    try {
      msg = JSON.parse(raw) as ServerToClientMessage;
    } catch {
      return;
    }

    if (msg.type === 'PONG') return;

    // Resolve matching RPC request if present
    if ('requestId' in msg && msg.requestId && this.pending.has(msg.requestId)) {
      const entry = this.pending.get(msg.requestId)!;
      this.pending.delete(msg.requestId);
      window.clearTimeout(entry.timer);
      if (msg.type === 'ERROR') {
        entry.reject(new Error(msg.message));
      } else {
        entry.resolve(msg);
      }
    }

    // Handle live push broadcasts
    switch (msg.type) {
      case 'LOBBY_UPDATE':
        this.lobby = msg.lobby;
        if (this.assignedColor) {
          this.isHost = msg.lobby.hostColor === this.assignedColor;
        }
        this.callbacks.onLobbyUpdate(msg.lobby);
        return;
      case 'MATCH_STARTED':
        this.lobby = msg.lobby;
        this.lastState = msg.state;
        this.callbacks.onMatchStarted(msg.lobby, msg.state, msg.events);
        return;
      case 'ACTION_BROADCAST':
        this.lastState = msg.state;
        this.callbacks.onActionBroadcast({
          state: msg.state,
          events: msg.events,
          accepted: msg.accepted,
          reason: msg.reason,
        });
        return;
      case 'STATE_SYNC':
        this.lobby = msg.lobby;
        this.lastState = msg.state;
        this.callbacks.onStateSync(msg.lobby, msg.state);
        return;
      case 'ERROR':
        this.callbacks.onError(msg.code, msg.message);
        return;
    }
  }

  private applyJoinedPayload(
    res: Extract<ServerToClientMessage, { type: 'ROOM_JOINED' }>,
    displayName: string,
  ): void {
    this.roomCode = res.roomCode;
    this.assignedColor = res.assignedColor;
    this.playerToken = res.playerToken;
    this.isHost = res.isHost;
    this.lobby = res.lobby;
    this.lastState = res.state;
    saveRoomSession({
      roomCode: res.roomCode,
      playerToken: res.playerToken,
      name: displayName,
      wsUrl: this.wsUrl,
    });
  }

  async createRoom(payload: CreateRoomPayload): Promise<RoomLobbyState> {
    await this.connect();
    const res = await this.sendRequest({
      type: 'CREATE_ROOM',
      requestId: this.nextReqId(),
      payload,
    });
    if (res.type !== 'ROOM_JOINED') {
      throw new Error('Unexpected response while creating room.');
    }
    this.applyJoinedPayload(res, payload.name);
    return res.lobby;
  }

  async joinRoom(roomCode: string, name: string, playerToken?: string): Promise<{
    lobby: RoomLobbyState;
    state: GameState | null;
    reconnected: boolean;
  }> {
    await this.connect();
    const res = await this.sendRequest({
      type: 'JOIN_ROOM',
      requestId: this.nextReqId(),
      payload: { roomCode: roomCode.trim().toUpperCase(), name, playerToken },
    });
    if (res.type !== 'ROOM_JOINED') {
      throw new Error('Unexpected response while joining room.');
    }
    this.applyJoinedPayload(res, name);
    return {
      lobby: res.lobby,
      state: res.state,
      reconnected: res.reconnected,
    };
  }

  async updateLobby(payload: UpdateLobbyPayload): Promise<void> {
    if (!this.isConnected() || !this.roomCode) return;
    this.socket!.send(
      JSON.stringify({
        type: 'UPDATE_LOBBY',
        requestId: this.nextReqId(),
        payload,
      }),
    );
  }

  async startMatch(): Promise<void> {
    await this.sendRequest({
      type: 'START_MATCH',
      requestId: this.nextReqId(),
    });
  }

  async sendAction(action: GameAction, expectedSequence: number): Promise<void> {
    if (!this.isConnected()) {
      throw new Error('Reconnecting to room server…');
    }
    // Never send forcedValue from the browser in online rooms.
    const safeAction: GameAction =
      action.type === 'ROLL_DICE'
        ? { type: 'ROLL_DICE', actorColor: action.actorColor }
        : action;
    this.socket!.send(
      JSON.stringify({
        type: 'GAME_ACTION',
        requestId: this.nextReqId(),
        expectedSequence,
        action: safeAction,
      }),
    );
  }

  async requestRematch(): Promise<void> {
    if (!this.isConnected()) return;
    this.socket!.send(
      JSON.stringify({
        type: 'REMATCH',
        requestId: this.nextReqId(),
      }),
    );
  }

  async leaveRoom(): Promise<void> {
    clearRoomSession();
    if (this.isConnected() && this.roomCode) {
      try {
        await this.sendRequest({
          type: 'LEAVE_ROOM',
          requestId: this.nextReqId(),
        });
      } catch {
        // Ignore close races
      }
    }
    this.roomCode = null;
    this.assignedColor = null;
    this.playerToken = null;
    this.isHost = false;
    this.lobby = null;
    this.lastState = null;
    this.disconnect();
  }

  disconnect(): void {
    this.manuallyClosed = true;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.rejectAllPending('Disconnected.');
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }
}
