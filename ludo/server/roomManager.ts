import { randomBytes } from 'node:crypto';
import { chooseCpuMove } from '../src/ai/bot.ts';
import {
  COLOR_PALETTE,
  getDefaultActiveColors,
} from '../src/engine/board.ts';
import { randomSeed } from '../src/engine/prng.ts';
import {
  DEFAULT_HOUSE_RULES,
  applyAction,
  createInitialState,
  getActiveColor,
} from '../src/engine/rules.ts';
import type {
  GameAction,
  GameState,
  HouseRules,
  MatchConfig,
  MatchMode,
  PlayerColor,
  TurnTimerSeconds,
} from '../src/engine/types.ts';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_CODE_REGEX,
  sanitizePlayerName,
  type ClientToServerMessage,
  type LobbySeatInfo,
  type RoomLobbyState,
  type ServerToClientMessage,
} from './protocol.ts';

export interface SocketHandle {
  readonly id: string;
  send(msg: ServerToClientMessage): void;
  isOpen(): boolean;
}

interface SeatRecord {
  color: PlayerColor;
  name: string;
  playerToken: string;
  socket: SocketHandle | null;
  connected: boolean;
  disconnectedAt: number | null;
}

interface RoomRecord {
  code: string;
  phase: 'lobby' | 'playing' | 'game_over';
  hostColor: PlayerColor;
  playerCount: 2 | 3 | 4;
  mode: MatchMode;
  turnTimerSeconds: TurnTimerSeconds;
  fillBots: boolean;
  houseRules: HouseRules;
  seats: Map<PlayerColor, SeatRecord>;
  state: GameState | null;
  createdAt: number;
  lastActivityAt: number;
  cpuTimer: ReturnType<typeof setTimeout> | null;
  turnTimer: ReturnType<typeof setTimeout> | null;
  turnTimerSequence: number;
}

const BOT_NAMES: Record<PlayerColor, string> = {
  red: 'Aarav Bot',
  green: 'Meera Bot',
  yellow: 'Kabir Bot',
  blue: 'Diya Bot',
};

const MAX_ROOMS = 500;
const IDLE_ROOM_TTL_MS = 25 * 60 * 1000;
const MAX_ROOM_AGE_MS = 3 * 60 * 60 * 1000;
const CPU_STEP_DELAY_MS = 950;
const CPU_MOVE_DELAY_MS = 1050;
const TURN_GRACE_MS = 2500;

export class LudoRoomManager {
  private rooms = new Map<string, RoomRecord>();
  private socketRoomMap = new Map<string, { roomCode: string; color: PlayerColor }>();
  private readonly cleanupInterval: ReturnType<typeof setInterval>;

  constructor() {
    this.cleanupInterval = setInterval(() => this.sweepStaleRooms(), 60_000);
    if (typeof this.cleanupInterval.unref === 'function') {
      this.cleanupInterval.unref();
    }
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  getActiveConnectionCount(): number {
    return this.socketRoomMap.size;
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const bytes = randomBytes(ROOM_CODE_LENGTH);
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
        code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Could not allocate unique room code.');
  }

  private generateToken(): string {
    return randomBytes(16).toString('hex');
  }

  private buildLobbyState(room: RoomRecord): RoomLobbyState {
    const activeColors = getDefaultActiveColors(room.playerCount);
    const seats: LobbySeatInfo[] = activeColors.map((color) => {
      const seat = room.seats.get(color);
      if (seat) {
        return {
          color,
          occupied: true,
          name: seat.name,
          isHost: room.hostColor === color,
          isBot: false,
          connected: seat.connected,
        };
      }
      if (room.fillBots || room.phase !== 'lobby') {
        return {
          color,
          occupied: true,
          name: BOT_NAMES[color],
          isHost: false,
          isBot: true,
          connected: true,
        };
      }
      return {
        color,
        occupied: false,
        name: `Open (${COLOR_PALETTE[color].shortName})`,
        isHost: false,
        isBot: false,
        connected: false,
      };
    });

    return {
      roomCode: room.code,
      phase: room.phase,
      hostColor: room.hostColor,
      playerCount: room.playerCount,
      mode: room.mode,
      turnTimerSeconds: room.turnTimerSeconds,
      fillBots: room.fillBots,
      houseRules: { ...room.houseRules },
      seats,
    };
  }

  private broadcast(room: RoomRecord, msg: ServerToClientMessage): void {
    for (const seat of room.seats.values()) {
      if (seat.socket && seat.socket.isOpen()) {
        seat.socket.send(msg);
      }
    }
  }

  private clearTimers(room: RoomRecord): void {
    if (room.cpuTimer) {
      clearTimeout(room.cpuTimer);
      room.cpuTimer = null;
    }
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
  }

  private sendError(socket: SocketHandle, code: string, message: string, requestId?: string): void {
    socket.send({
      type: 'ERROR',
      requestId,
      code,
      message,
      serverTimestamp: Date.now(),
    });
  }

  private detachSocket(socketId: string): void {
    const existing = this.socketRoomMap.get(socketId);
    if (!existing) return;
    this.socketRoomMap.delete(socketId);
    const room = this.rooms.get(existing.roomCode);
    if (!room) return;
    const seat = room.seats.get(existing.color);
    if (seat && seat.socket?.id === socketId) {
      seat.socket = null;
      seat.connected = false;
      seat.disconnectedAt = Date.now();
    }
  }

  handleDisconnect(socketId: string): void {
    const ref = this.socketRoomMap.get(socketId);
    if (!ref) return;
    const room = this.rooms.get(ref.roomCode);
    this.detachSocket(socketId);
    if (!room) return;

    room.lastActivityAt = Date.now();
    this.broadcast(room, {
      type: 'LOBBY_UPDATE',
      roomCode: room.code,
      lobby: this.buildLobbyState(room),
      serverTimestamp: Date.now(),
    });

    // If nobody is connected in a lobby, keep briefly for quick reconnect; sweep handles cleanup
  }

  handleMessage(socket: SocketHandle, msg: ClientToServerMessage): void {
    if (msg.type === 'PING') {
      socket.send({ type: 'PONG', ts: msg.ts, serverTimestamp: Date.now() });
      return;
    }

    switch (msg.type) {
      case 'CREATE_ROOM':
        this.handleCreateRoom(socket, msg.requestId, msg.payload);
        return;
      case 'JOIN_ROOM':
        this.handleJoinRoom(socket, msg.requestId, msg.payload);
        return;
      case 'UPDATE_LOBBY':
        this.handleUpdateLobby(socket, msg.requestId, msg.payload);
        return;
      case 'START_MATCH':
        this.handleStartMatch(socket, msg.requestId);
        return;
      case 'GAME_ACTION':
        this.handleGameAction(socket, msg.requestId, msg.expectedSequence, msg.action);
        return;
      case 'REMATCH':
        this.handleRematch(socket, msg.requestId);
        return;
      case 'LEAVE_ROOM':
        this.handleLeaveRoom(socket, msg.requestId);
        return;
      default:
        this.sendError(socket, 'UNKNOWN_TYPE', 'Unsupported message type.');
    }
  }

  private handleCreateRoom(
    socket: SocketHandle,
    requestId: string,
    payload: Extract<ClientToServerMessage, { type: 'CREATE_ROOM' }>['payload'],
  ): void {
    if (this.rooms.size >= MAX_ROOMS) {
      this.sendError(socket, 'SERVER_FULL', 'Server is busy. Please try again shortly.', requestId);
      return;
    }
    this.leaveSilently(socket.id);

    const playerCount: 2 | 3 | 4 =
      payload.playerCount === 2 || payload.playerCount === 3 || payload.playerCount === 4
        ? payload.playerCount
        : 4;
    const mode: MatchMode = payload.mode === 'quick' ? 'quick' : 'classic';
    const turnTimerSeconds: TurnTimerSeconds =
      payload.turnTimerSeconds === 0 || payload.turnTimerSeconds === 20 || payload.turnTimerSeconds === 30
        ? payload.turnTimerSeconds
        : 30;
    const code = this.generateRoomCode();
    const hostToken = this.generateToken();
    const hostName = sanitizePlayerName(payload.name, 'Host');
    const hostColor: PlayerColor = 'red';

    const room: RoomRecord = {
      code,
      phase: 'lobby',
      hostColor,
      playerCount,
      mode,
      turnTimerSeconds,
      fillBots: Boolean(payload.fillBots),
      houseRules: {
        ...DEFAULT_HOUSE_RULES,
        ...payload.houseRules,
      },
      seats: new Map([
        [
          hostColor,
          {
            color: hostColor,
            name: hostName,
            playerToken: hostToken,
            socket,
            connected: true,
            disconnectedAt: null,
          },
        ],
      ]),
      state: null,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
      cpuTimer: null,
      turnTimer: null,
      turnTimerSequence: -1,
    };

    this.rooms.set(code, room);
    this.socketRoomMap.set(socket.id, { roomCode: code, color: hostColor });

    socket.send({
      type: 'ROOM_JOINED',
      requestId,
      roomCode: code,
      assignedColor: hostColor,
      playerToken: hostToken,
      isHost: true,
      reconnected: false,
      lobby: this.buildLobbyState(room),
      state: null,
      serverTimestamp: Date.now(),
    });
  }

  private handleJoinRoom(
    socket: SocketHandle,
    requestId: string,
    payload: Extract<ClientToServerMessage, { type: 'JOIN_ROOM' }>['payload'],
  ): void {
    const code = String(payload.roomCode ?? '').trim().toUpperCase();
    if (!ROOM_CODE_REGEX.test(code)) {
      this.sendError(socket, 'INVALID_CODE', 'Enter a valid 5-character room code.', requestId);
      return;
    }

    const room = this.rooms.get(code);
    if (!room) {
      this.sendError(socket, 'ROOM_NOT_FOUND', `Room ${code} was not found or expired.`, requestId);
      return;
    }

    room.lastActivityAt = Date.now();

    // 1) Reconnect check via secret playerToken
    if (payload.playerToken) {
      for (const seat of room.seats.values()) {
        if (seat.playerToken === payload.playerToken) {
          this.leaveSilently(socket.id);
          seat.socket = socket;
          seat.connected = true;
          seat.disconnectedAt = null;
          if (payload.name && payload.name.trim().length > 0 && room.phase === 'lobby') {
            seat.name = sanitizePlayerName(payload.name, seat.name);
          }
          this.socketRoomMap.set(socket.id, { roomCode: room.code, color: seat.color });

          socket.send({
            type: 'ROOM_JOINED',
            requestId,
            roomCode: room.code,
            assignedColor: seat.color,
            playerToken: seat.playerToken,
            isHost: room.hostColor === seat.color,
            reconnected: true,
            lobby: this.buildLobbyState(room),
            state: room.state,
            serverTimestamp: Date.now(),
          });

          this.broadcast(room, {
            type: 'LOBBY_UPDATE',
            roomCode: room.code,
            lobby: this.buildLobbyState(room),
            serverTimestamp: Date.now(),
          });
          return;
        }
      }
    }

    // 2) Fresh join (lobby only)
    if (room.phase !== 'lobby') {
      this.sendError(socket, 'MATCH_STARTED', 'This match has already started.', requestId);
      return;
    }

    const activeColors = getDefaultActiveColors(room.playerCount);
    const openColor = activeColors.find((c) => !room.seats.has(c));
    if (!openColor) {
      this.sendError(socket, 'ROOM_FULL', `Room ${code} is already full.`, requestId);
      return;
    }

    this.leaveSilently(socket.id);
    const token = this.generateToken();
    const playerName = sanitizePlayerName(payload.name, COLOR_PALETTE[openColor].shortName);

    room.seats.set(openColor, {
      color: openColor,
      name: playerName,
      playerToken: token,
      socket,
      connected: true,
      disconnectedAt: null,
    });
    this.socketRoomMap.set(socket.id, { roomCode: room.code, color: openColor });

    socket.send({
      type: 'ROOM_JOINED',
      requestId,
      roomCode: room.code,
      assignedColor: openColor,
      playerToken: token,
      isHost: false,
      reconnected: false,
      lobby: this.buildLobbyState(room),
      state: null,
      serverTimestamp: Date.now(),
    });

    this.broadcast(room, {
      type: 'LOBBY_UPDATE',
      roomCode: room.code,
      lobby: this.buildLobbyState(room),
      serverTimestamp: Date.now(),
    });
  }

  private getOwnedRoom(socketId: string): { room: RoomRecord; color: PlayerColor } | null {
    const ref = this.socketRoomMap.get(socketId);
    if (!ref) return null;
    const room = this.rooms.get(ref.roomCode);
    if (!room) return null;
    return { room, color: ref.color };
  }

  private handleUpdateLobby(
    socket: SocketHandle,
    requestId: string,
    payload: Extract<ClientToServerMessage, { type: 'UPDATE_LOBBY' }>['payload'],
  ): void {
    const owned = this.getOwnedRoom(socket.id);
    if (!owned) {
      this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
      return;
    }
    const { room, color } = owned;
    if (room.hostColor !== color) {
      this.sendError(socket, 'HOST_ONLY', 'Only the host can change room settings.', requestId);
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(socket, 'MATCH_STARTED', 'Cannot edit rules during a live match.', requestId);
      return;
    }

    if (payload.playerCount === 2 || payload.playerCount === 3 || payload.playerCount === 4) {
      const allowed = new Set(getDefaultActiveColors(payload.playerCount));
      const conflicts = [...room.seats.keys()].some((c) => !allowed.has(c));
      if (!conflicts) {
        room.playerCount = payload.playerCount;
      }
    }
    if (payload.mode === 'classic' || payload.mode === 'quick') {
      room.mode = payload.mode;
    }
    if (payload.turnTimerSeconds === 0 || payload.turnTimerSeconds === 20 || payload.turnTimerSeconds === 30) {
      room.turnTimerSeconds = payload.turnTimerSeconds;
    }
    if (typeof payload.fillBots === 'boolean') {
      room.fillBots = payload.fillBots;
    }
    if (payload.houseRules) {
      room.houseRules = {
        ...room.houseRules,
        ...payload.houseRules,
      };
    }

    room.lastActivityAt = Date.now();
    this.broadcast(room, {
      type: 'LOBBY_UPDATE',
      roomCode: room.code,
      lobby: this.buildLobbyState(room),
      serverTimestamp: Date.now(),
    });
  }

  private buildMatchConfig(room: RoomRecord): MatchConfig {
    const activeColors = getDefaultActiveColors(room.playerCount);
    const activeSet = new Set(activeColors);
    const allColors: PlayerColor[] = ['red', 'green', 'yellow', 'blue'];

    return {
      mode: room.mode,
      playerCount: room.playerCount,
      turnTimerSeconds: room.turnTimerSeconds,
      seed: randomSeed(),
      houseRules: { ...room.houseRules },
      slots: allColors.map((color) => {
        const humanSeat = room.seats.get(color);
        const active = activeSet.has(color) && (Boolean(humanSeat) || room.fillBots);
        return {
          color,
          name: humanSeat ? humanSeat.name : BOT_NAMES[color],
          active,
          controller: humanSeat ? 'human' : 'cpu',
          difficulty: 'medium',
        };
      }),
    };
  }

  private handleStartMatch(socket: SocketHandle, requestId: string): void {
    const owned = this.getOwnedRoom(socket.id);
    if (!owned) {
      this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
      return;
    }
    const { room, color } = owned;
    if (room.hostColor !== color) {
      this.sendError(socket, 'HOST_ONLY', 'Only the host can start the match.', requestId);
      return;
    }
    if (room.phase !== 'lobby') {
      this.sendError(socket, 'ALREADY_STARTED', 'Match already started.', requestId);
      return;
    }

    const totalSeats = room.fillBots ? room.playerCount : room.seats.size;
    if (totalSeats < 2) {
      this.sendError(
        socket,
        'NEED_PLAYERS',
        'Wait for a friend to join or enable "Fill open seats with CPU".',
        requestId,
      );
      return;
    }

    room.phase = 'playing';
    room.lastActivityAt = Date.now();
    room.state = createInitialState(this.buildMatchConfig(room));
    this.clearTimers(room);

    this.broadcast(room, {
      type: 'MATCH_STARTED',
      requestId,
      roomCode: room.code,
      lobby: this.buildLobbyState(room),
      state: room.state,
      events: [{ type: 'MATCH_RESET', seed: room.state.config.seed }],
      serverTimestamp: Date.now(),
    });

    this.scheduleNextAutomation(room);
  }

  private handleGameAction(
    socket: SocketHandle,
    requestId: string,
    expectedSequence: number,
    rawAction: GameAction,
  ): void {
    const owned = this.getOwnedRoom(socket.id);
    if (!owned) {
      this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
      return;
    }
    const { room, color } = owned;
    if (room.phase !== 'playing' || !room.state) {
      this.sendError(socket, 'NOT_PLAYING', 'No active match in this room.', requestId);
      return;
    }

    if (expectedSequence !== room.state.sequence) {
      socket.send({
        type: 'STATE_SYNC',
        roomCode: room.code,
        lobby: this.buildLobbyState(room),
        state: room.state,
        serverTimestamp: Date.now(),
      });
      return;
    }

    // Strict seat & anti-cheat sanitization: never trust client forcedValue or actorColor
    let sanitized: GameAction;
    if (rawAction.type === 'ROLL_DICE') {
      sanitized = { type: 'ROLL_DICE', actorColor: color };
    } else if (rawAction.type === 'MOVE_TOKEN') {
      sanitized = { type: 'MOVE_TOKEN', actorColor: color, tokenId: rawAction.tokenId };
    } else if (rawAction.type === 'SKIP_TURN') {
      sanitized = { type: 'SKIP_TURN', actorColor: color, reason: rawAction.reason };
    } else if (rawAction.type === 'TIMEOUT_MOVE') {
      sanitized = { type: 'TIMEOUT_MOVE', actorColor: color };
    } else {
      this.sendError(socket, 'FORBIDDEN_ACTION', 'Invalid online game action.', requestId);
      return;
    }

    const result = applyAction(room.state, sanitized);
    if (!result.accepted) {
      socket.send({
        type: 'ACTION_BROADCAST',
        requestId,
        roomCode: room.code,
        state: room.state,
        events: [],
        accepted: false,
        reason: result.reason,
        serverTimestamp: Date.now(),
      });
      return;
    }

    this.clearTimers(room);
    room.state = result.state;
    room.lastActivityAt = Date.now();
    if (room.state.phase === 'game_over') {
      room.phase = 'game_over';
    }

    this.broadcast(room, {
      type: 'ACTION_BROADCAST',
      requestId,
      roomCode: room.code,
      state: room.state,
      events: result.events,
      accepted: true,
      serverTimestamp: Date.now(),
    });

    this.scheduleNextAutomation(room);
  }

  private handleRematch(socket: SocketHandle, requestId: string): void {
    const owned = this.getOwnedRoom(socket.id);
    if (!owned) {
      this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
      return;
    }
    const { room } = owned;
    if (!room.state) return;

    this.clearTimers(room);
    room.phase = 'playing';
    room.lastActivityAt = Date.now();
    room.state = createInitialState(this.buildMatchConfig(room));

    this.broadcast(room, {
      type: 'MATCH_STARTED',
      requestId,
      roomCode: room.code,
      lobby: this.buildLobbyState(room),
      state: room.state,
      events: [{ type: 'MATCH_RESET', seed: room.state.config.seed }],
      serverTimestamp: Date.now(),
    });

    this.scheduleNextAutomation(room);
  }

  private leaveSilently(socketId: string): void {
    const ref = this.socketRoomMap.get(socketId);
    if (!ref) return;
    const room = this.rooms.get(ref.roomCode);
    this.detachSocket(socketId);
    if (!room) return;

    if (room.phase === 'lobby') {
      room.seats.delete(ref.color);
      if (room.seats.size === 0) {
        this.clearTimers(room);
        this.rooms.delete(room.code);
        return;
      }
      if (room.hostColor === ref.color) {
        const nextHost = room.seats.keys().next().value as PlayerColor;
        room.hostColor = nextHost;
      }
    }

    this.broadcast(room, {
      type: 'LOBBY_UPDATE',
      roomCode: room.code,
      lobby: this.buildLobbyState(room),
      serverTimestamp: Date.now(),
    });
  }

  private handleLeaveRoom(socket: SocketHandle, requestId: string): void {
    this.leaveSilently(socket.id);
    socket.send({
      type: 'LEFT_ROOM',
      requestId,
      serverTimestamp: Date.now(),
    });
  }

  /** Executes CPU bot turns & AFK turn timeouts authoritatively on the server */
  private scheduleNextAutomation(room: RoomRecord): void {
    this.clearTimers(room);
    if (!room.state || room.state.phase === 'game_over') return;

    const state = room.state;
    const activeColor = getActiveColor(state);
    const activePlayer = state.players[activeColor];
    const seq = state.sequence;

    if (activePlayer.controller === 'cpu') {
      const waitMs = state.phase === 'awaiting_roll' ? CPU_STEP_DELAY_MS : CPU_MOVE_DELAY_MS;
      room.cpuTimer = setTimeout(() => {
        room.cpuTimer = null;
        if (!room.state || room.state.phase === 'game_over' || room.state.sequence !== seq) return;
        const curr = room.state;
        const color = getActiveColor(curr);
        let action: GameAction | null = null;
        if (curr.phase === 'awaiting_roll') {
          action = { type: 'ROLL_DICE', actorColor: color };
        } else if (curr.phase === 'awaiting_move') {
          const move = chooseCpuMove(curr, curr.players[color].difficulty);
          if (move) action = { type: 'MOVE_TOKEN', actorColor: color, tokenId: move.tokenId };
        }
        if (!action) return;
        const result = applyAction(curr, action);
        if (!result.accepted) return;
        room.state = result.state;
        room.lastActivityAt = Date.now();
        if (room.state.phase === 'game_over') room.phase = 'game_over';

        this.broadcast(room, {
          type: 'ACTION_BROADCAST',
          roomCode: room.code,
          state: room.state,
          events: result.events,
          accepted: true,
          serverTimestamp: Date.now(),
        });
        this.scheduleNextAutomation(room);
      }, waitMs);
      return;
    }

    // Human turn timeout fallback (prevents AFK or dropped players from freezing rooms)
    if (state.config.turnTimerSeconds > 0) {
      room.turnTimerSequence = seq;
      room.turnTimer = setTimeout(() => {
        room.turnTimer = null;
        if (
          !room.state ||
          room.state.phase === 'game_over' ||
          room.state.sequence !== room.turnTimerSequence
        ) {
          return;
        }
        const curr = room.state;
        const color = getActiveColor(curr);
        const result = applyAction(curr, { type: 'TIMEOUT_MOVE', actorColor: color });
        if (!result.accepted) return;
        room.state = result.state;
        room.lastActivityAt = Date.now();
        if (room.state.phase === 'game_over') room.phase = 'game_over';

        this.broadcast(room, {
          type: 'ACTION_BROADCAST',
          roomCode: room.code,
          state: room.state,
          events: result.events,
          accepted: true,
          serverTimestamp: Date.now(),
        });
        this.scheduleNextAutomation(room);
      }, state.config.turnTimerSeconds * 1000 + TURN_GRACE_MS);
    }
  }

  private sweepStaleRooms(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const anyConnected = [...room.seats.values()].some((s) => s.connected);
      const idleFor = now - room.lastActivityAt;
      const age = now - room.createdAt;
      if ((!anyConnected && idleFor > IDLE_ROOM_TTL_MS) || age > MAX_ROOM_AGE_MS) {
        this.clearTimers(room);
        this.rooms.delete(code);
      }
    }
  }

  dispose(): void {
    clearInterval(this.cleanupInterval);
    for (const room of this.rooms.values()) {
      this.clearTimers(room);
    }
    this.rooms.clear();
    this.socketRoomMap.clear();
  }
}
