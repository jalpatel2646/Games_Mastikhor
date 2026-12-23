import type {
  ClientMessage,
  CreateRoomPayload,
  ServerMessage,
} from '../game/protocol.ts';
import type { AvatarColorId, RoomSettings, RoomView } from '../game/types.ts';

const SESSION_KEY = 'mastikhor_imposter_session_v1';

export type ConnStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface SavedSession {
  roomCode: string;
  playerId: string;
  playerToken: string;
  name: string;
  color: AvatarColorId;
  wsUrl: string;
}

export function resolveWsUrl(): string {
  if (typeof window !== 'undefined') {
    const param = new URLSearchParams(window.location.search).get('ws');
    if (param && /^wss?:\/\//i.test(param)) return param;
  }
  const envUrl = (import.meta as unknown as { env?: Record<string, string> }).env
    ?.VITE_IMPOSTER_WS_URL;
  if (envUrl && /^wss?:\/\//i.test(envUrl)) return envUrl;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return `ws://${host}:8788`;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/imposter-ws`;
  }
  return 'ws://127.0.0.1:8788';
}

export function readInviteCode(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('room')?.trim().toUpperCase() ?? '';
  return /^[A-Z0-9]{5}$/.test(raw) ? raw : null;
}

export function saveSession(sess: SavedSession): void {
  try {
    globalThis.sessionStorage?.setItem(SESSION_KEY, JSON.stringify(sess));
  } catch {
    // ignore
  }
}

export function loadSession(): SavedSession | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(SESSION_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<SavedSession>;
    if (!p.roomCode || !p.playerToken || !p.wsUrl || !p.playerId) return null;
    return {
      roomCode: p.roomCode,
      playerId: p.playerId,
      playerToken: p.playerToken,
      name: p.name || 'Player',
      color: p.color || 'ruby',
      wsUrl: p.wsUrl,
    };
  } catch {
    return null;
  }
}

export function clearSession(): void {
  try {
    globalThis.sessionStorage?.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

interface PendingReq {
  resolve: (msg: ServerMessage) => void;
  reject: (err: Error) => void;
  timer: number;
}

export interface ImposterClientCallbacks {
  onConnection: (status: ConnStatus, detail?: string) => void;
  onView: (view: RoomView, eventTag?: Extract<ServerMessage, { type: 'ROOM_VIEW' }>['eventTag']) => void;
  onError: (message: string) => void;
}

export class ImposterClient {
  private wsUrl: string;
  private socket: WebSocket | null = null;
  private callbacks: ImposterClientCallbacks;
  private pending = new Map<string, PendingReq>();
  private reqId = 0;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private manualClose = false;

  roomCode: string | null = null;
  playerId: string | null = null;
  playerToken: string | null = null;
  view: RoomView | null = null;

  constructor(wsUrl: string, callbacks: ImposterClientCallbacks) {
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

  private nextId(): string {
    this.reqId += 1;
    return `im-${this.reqId}-${Date.now().toString(36)}`;
  }

  connect(): Promise<void> {
    if (this.isConnected()) return Promise.resolve();
    this.manualClose = false;
    this.callbacks.onConnection('connecting');

    return new Promise((resolve, reject) => {
      let done = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(this.wsUrl);
      } catch {
        this.callbacks.onConnection('disconnected');
        reject(new Error('Invalid room server URL.'));
        return;
      }
      this.socket = ws;

      const timeout = window.setTimeout(() => {
        if (!done) {
          done = true;
          ws.close();
          this.callbacks.onConnection('disconnected');
          reject(new Error(`Unable to reach room server at ${this.wsUrl}`));
        }
      }, 7500);

      ws.addEventListener('open', () => {
        window.clearTimeout(timeout);
        this.reconnectAttempt = 0;
        this.callbacks.onConnection('connected');
        this.startPing();
        if (!done) {
          done = true;
          resolve();
        }
        if (this.roomCode && this.playerToken) {
          void this.rejoinSilently();
        }
      });

      ws.addEventListener('message', (ev) => this.handleMessage(String(ev.data)));

      ws.addEventListener('error', () => {
        if (!done) {
          done = true;
          window.clearTimeout(timeout);
          this.callbacks.onConnection('disconnected');
          reject(new Error(`Unable to reach room server at ${this.wsUrl}`));
        }
      });

      ws.addEventListener('close', () => {
        window.clearTimeout(timeout);
        this.stopPing();
        if (this.socket === ws) this.socket = null;
        this.rejectAll('Connection lost.');
        if (!this.manualClose && this.roomCode && this.playerToken) {
          this.scheduleReconnect();
        } else {
          this.callbacks.onConnection('disconnected');
        }
      });
    });
  }

  private async rejoinSilently(): Promise<void> {
    if (!this.roomCode || !this.playerToken) return;
    const saved = loadSession();
    try {
      const res = await this.request({
        type: 'JOIN_ROOM',
        requestId: this.nextId(),
        payload: {
          roomCode: this.roomCode,
          name: saved?.name ?? 'Player',
          color: saved?.color ?? 'ruby',
          playerToken: this.playerToken,
        },
      });
      if (res.type === 'ROOM_JOINED') {
        this.applyJoined(res, saved?.name ?? 'Player', saved?.color ?? 'ruby');
        this.callbacks.onView(res.view);
      }
    } catch {
      // handled by backoff
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectAttempt += 1;
    const wait = Math.min(8000, 1000 * Math.pow(1.6, this.reconnectAttempt - 1));
    this.callbacks.onConnection('reconnecting', `Reconnecting (${this.reconnectAttempt})…`);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manualClose && this.roomCode) {
        void this.connect().catch(() => this.scheduleReconnect());
      }
    }, wait);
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

  private rejectAll(reason: string): void {
    for (const [, p] of this.pending) {
      window.clearTimeout(p.timer);
      p.reject(new Error(reason));
    }
    this.pending.clear();
  }

  private request(msg: ClientMessage & { requestId: string }): Promise<ServerMessage> {
    if (!this.isConnected()) return Promise.reject(new Error('Not connected to server.'));
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(msg.requestId);
        reject(new Error('Server request timed out.'));
      }, 8000);
      this.pending.set(msg.requestId, { resolve, reject, timer });
      this.socket!.send(JSON.stringify(msg));
    });
  }

  private sendFire(msg: ClientMessage): void {
    if (this.isConnected()) {
      this.socket!.send(JSON.stringify(msg));
    } else {
      this.callbacks.onError('Reconnecting to server…');
    }
  }

  private handleMessage(raw: string): void {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(raw) as ServerMessage;
    } catch {
      return;
    }
    if (msg.type === 'PONG') return;

    if ('requestId' in msg && msg.requestId && this.pending.has(msg.requestId)) {
      const entry = this.pending.get(msg.requestId)!;
      this.pending.delete(msg.requestId);
      window.clearTimeout(entry.timer);
      if (msg.type === 'ERROR') entry.reject(new Error(msg.message));
      else entry.resolve(msg);
    }

    if (msg.type === 'ROOM_VIEW') {
      this.view = msg.view;
      this.callbacks.onView(msg.view, msg.eventTag);
    } else if (msg.type === 'ERROR' && !msg.requestId) {
      this.callbacks.onError(msg.message);
    }
  }

  private applyJoined(
    res: Extract<ServerMessage, { type: 'ROOM_JOINED' }>,
    name: string,
    color: AvatarColorId,
  ): void {
    this.roomCode = res.roomCode;
    this.playerId = res.playerId;
    this.playerToken = res.playerToken;
    this.view = res.view;
    saveSession({
      roomCode: res.roomCode,
      playerId: res.playerId,
      playerToken: res.playerToken,
      name,
      color,
      wsUrl: this.wsUrl,
    });
  }

  async createRoom(payload: CreateRoomPayload): Promise<RoomView> {
    await this.connect();
    const res = await this.request({
      type: 'CREATE_ROOM',
      requestId: this.nextId(),
      payload,
    });
    if (res.type !== 'ROOM_JOINED') throw new Error('Could not create room.');
    this.applyJoined(res, payload.name, payload.color);
    return res.view;
  }

  async joinRoom(
    roomCode: string,
    name: string,
    color: AvatarColorId,
    playerToken?: string,
  ): Promise<RoomView> {
    await this.connect();
    const res = await this.request({
      type: 'JOIN_ROOM',
      requestId: this.nextId(),
      payload: { roomCode: roomCode.trim().toUpperCase(), name, color, playerToken },
    });
    if (res.type !== 'ROOM_JOINED') throw new Error('Could not join room.');
    this.applyJoined(res, name, color);
    return res.view;
  }

  updateSettings(patch: Partial<RoomSettings>): void {
    this.sendFire({ type: 'UPDATE_SETTINGS', requestId: this.nextId(), payload: patch });
  }

  addBot(): void {
    this.sendFire({ type: 'ADD_BOT', requestId: this.nextId() });
  }

  removePlayer(targetPlayerId: string): void {
    this.sendFire({ type: 'REMOVE_PLAYER', requestId: this.nextId(), targetPlayerId });
  }

  async startGame(): Promise<void> {
    await this.request({ type: 'START_GAME', requestId: this.nextId() });
  }

  markReady(): void {
    this.sendFire({ type: 'MARK_READY', requestId: this.nextId() });
  }

  async submitClue(text: string): Promise<void> {
    await this.request({ type: 'SUBMIT_CLUE', requestId: this.nextId(), text });
  }

  castVote(targetId: string): void {
    this.sendFire({ type: 'CAST_VOTE', requestId: this.nextId(), targetId });
  }

  submitGuess(guess: string): void {
    this.sendFire({ type: 'SUBMIT_GUESS', requestId: this.nextId(), guess });
  }

  sendChat(text: string, kind: 'chat' | 'reaction' = 'chat'): void {
    this.sendFire({ type: 'SEND_CHAT', requestId: this.nextId(), text, kind });
  }

  nextRound(): void {
    this.sendFire({ type: 'NEXT_ROUND', requestId: this.nextId() });
  }

  backToLobby(): void {
    this.sendFire({ type: 'BACK_TO_LOBBY', requestId: this.nextId() });
  }

  async leaveRoom(): Promise<void> {
    clearSession();
    if (this.isConnected() && this.roomCode) {
      try {
        await this.request({ type: 'LEAVE_ROOM', requestId: this.nextId() });
      } catch {
        // ignore
      }
    }
    this.roomCode = null;
    this.playerId = null;
    this.playerToken = null;
    this.view = null;
    this.disconnect();
  }

  disconnect(): void {
    this.manualClose = true;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.rejectAll('Disconnected.');
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }
}
