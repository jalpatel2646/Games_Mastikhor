import { randomBytes, randomUUID } from 'node:crypto';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_CODE_REGEX,
  sanitizeChatText,
  sanitizeClue,
  sanitizeName,
  type ClientMessage,
  type ServerMessage,
} from '../src/game/protocol.ts';
import {
  AVATAR_COLOR_IDS,
  type AvatarColorId,
  type ChatMessage,
  type ClueEntry,
  type EliminationInfo,
  type PlayerPublic,
  type PlayerRole,
  type RoomPhase,
  type RoomSettings,
  type RoomView,
  type RoundSummary,
  type SecretCardView,
} from '../src/game/types.ts';
import {
  normalizeGuessText,
  pickUniqueBluffClue,
  pickUniqueCivilianClue,
  pickWordEntry,
  type WordEntry,
  type WordPack,
} from '../src/game/words.ts';

export interface SocketHandle {
  readonly id: string;
  isOpen(): boolean;
  send(msg: ServerMessage): void;
}

interface PlayerRecord {
  id: string;
  name: string;
  color: AvatarColorId;
  token: string;
  isBot: boolean;
  socket: SocketHandle | null;
  connected: boolean;
  eliminated: boolean;
  readyForClues: boolean;
  role: PlayerRole;
  voteTargetId: string | null; // playerId or 'skip'
  score: number;
  wins: number;
}

interface RoomRecord {
  code: string;
  phase: RoomPhase;
  hostId: string;
  settings: RoomSettings;
  players: Map<string, PlayerRecord>;
  joinOrder: string[];
  roundNumber: number;
  cluePass: number;
  maxCluePasses: number;
  turnOrder: string[];
  activeClueIndex: number;
  usedWords: Set<string>;
  usedCluesNorm: Set<string>;
  currentPack: WordPack | null;
  currentEntry: WordEntry | null;
  imposterIds: string[];
  clues: ClueEntry[];
  chat: ChatMessage[];
  phaseEndsAt: number | null;
  elimination: EliminationInfo | null;
  caughtImposterId: string | null;
  summary: RoundSummary | null;
  createdAt: number;
  lastActivityAt: number;
  phaseTimer: ReturnType<typeof setTimeout> | null;
  botTimers: Set<ReturnType<typeof setTimeout>>;
  pendingAckReqId?: string;
}

const BOT_POOL = [
  'Aarav',
  'Meera',
  'Kabir',
  'Diya',
  'Rohan',
  'Ananya',
  'Vikram',
  'Tara',
  'Dev',
  'Nisha',
];

const DEFAULT_SETTINGS: RoomSettings = {
  mode: 'classic',
  packId: 'all',
  imposterCount: 1,
  clueRounds: 2,
  showCategoryHintToImposter: true,
  allowLastChanceGuess: true,
  clueTimerSec: 30,
  voteTimerSec: 45,
};

const MAX_ROOMS = 400;
const MAX_PLAYERS = 10;
const MIN_PLAYERS = 3;
const REVEAL_TIMEOUT_MS = 35_000;
const ELIMINATION_PAUSE_MS = 3_600;
const GUESS_TIMEOUT_MS = 20_000;
const IDLE_TTL_MS = 25 * 60 * 1000;
const MAX_ROOM_AGE_MS = 3 * 60 * 60 * 1000;

function shuffle<T>(arr: readonly T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export class ImposterRoomManager {
  private rooms = new Map<string, RoomRecord>();
  private socketMap = new Map<string, { roomCode: string; playerId: string }>();
  private readonly sweepTimer: ReturnType<typeof setInterval>;

  constructor() {
    this.sweepTimer = setInterval(() => this.sweepStale(), 60_000);
    this.sweepTimer.unref?.();
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  getConnectionCount(): number {
    return this.socketMap.size;
  }

  private genRoomCode(): string {
    for (let i = 0; i < 60; i += 1) {
      const bytes = randomBytes(ROOM_CODE_LENGTH);
      let code = '';
      for (let j = 0; j < ROOM_CODE_LENGTH; j += 1) {
        code += ROOM_CODE_ALPHABET[bytes[j] % ROOM_CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Could not allocate room code.');
  }

  private pickUnusedColor(room: RoomRecord, preferred?: AvatarColorId): AvatarColorId {
    const used = new Set([...room.players.values()].map((p) => p.color));
    if (preferred && !used.has(preferred)) return preferred;
    return AVATAR_COLOR_IDS.find((c) => !used.has(c)) ?? preferred ?? 'ruby';
  }

  private clearTimers(room: RoomRecord): void {
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer);
      room.phaseTimer = null;
    }
    for (const t of room.botTimers) clearTimeout(t);
    room.botTimers.clear();
  }

  private scheduleBot(room: RoomRecord, delayMs: number, fn: () => void): void {
    const timer = setTimeout(() => {
      room.botTimers.delete(timer);
      if (!this.rooms.has(room.code)) return;
      fn();
    }, delayMs);
    room.botTimers.add(timer);
  }

  private sendError(socket: SocketHandle, code: string, message: string, requestId?: string): void {
    socket.send({ type: 'ERROR', requestId, code, message });
  }

  private pushSystemChat(room: RoomRecord, text: string): void {
    room.chat.push({
      id: randomUUID(),
      playerId: 'system',
      playerName: 'Table',
      color: 'amber',
      text,
      kind: 'system',
      timestamp: Date.now(),
    });
    if (room.chat.length > 60) {
      room.chat.splice(0, room.chat.length - 60);
    }
  }

  private buildSecretFor(room: RoomRecord, player: PlayerRecord): SecretCardView | null {
    if (room.phase === 'lobby' || !room.currentEntry || !room.currentPack) return null;
    if (player.role === 'civilian') {
      return {
        role: 'civilian',
        word: room.currentEntry.word,
        categoryHint: room.currentPack.hint,
        packLabel: room.currentPack.label,
      };
    }
    // Imposter secret isolation!
    if (room.settings.mode === 'undercover') {
      return {
        role: 'imposter',
        word: room.currentEntry.decoy,
        categoryHint: room.settings.showCategoryHintToImposter ? room.currentPack.hint : null,
        packLabel: room.currentPack.label,
      };
    }
    return {
      role: 'imposter',
      word: null, // NEVER sent to Classic Imposter!
      categoryHint: room.settings.showCategoryHintToImposter ? room.currentPack.hint : null,
      packLabel: room.currentPack.label,
    };
  }

  private buildViewFor(room: RoomRecord, viewerId: string): RoomView {
    const viewer = room.players.get(viewerId);
    const revealAllRoles = room.phase === 'round_summary';
    const revealEliminatedId =
      room.phase === 'elimination_reveal' ? room.elimination?.eliminatedPlayerId : null;

    const players: PlayerPublic[] = room.joinOrder
      .map((id) => room.players.get(id))
      .filter((p): p is PlayerRecord => Boolean(p))
      .map((p) => {
        const canSeeRole =
          revealAllRoles ||
          p.id === viewerId ||
          (p.eliminated && p.id === revealEliminatedId) ||
          (p.id === room.caughtImposterId && room.phase === 'imposter_guess');
        return {
          id: p.id,
          name: p.name,
          color: p.color,
          isHost: p.id === room.hostId,
          isBot: p.isBot,
          connected: p.isBot ? true : p.connected,
          eliminated: p.eliminated,
          readyForClues: p.readyForClues,
          hasVoted: p.voteTargetId !== null,
          score: p.score,
          wins: p.wins,
          revealedRole: canSeeRole && room.phase !== 'lobby' ? p.role : null,
        };
      });

    const activeCluePlayerId =
      room.phase === 'clues' ? room.turnOrder[room.activeClueIndex] ?? null : null;

    return {
      roomCode: room.code,
      phase: room.phase,
      roundNumber: room.roundNumber,
      cluePass: room.cluePass,
      maxCluePasses: room.maxCluePasses,
      settings: { ...room.settings },
      hostId: room.hostId,
      yourPlayerId: viewerId,
      players,
      turnOrder: [...room.turnOrder],
      activeCluePlayerId,
      clues: [...room.clues],
      chat: [...room.chat],
      phaseEndsAt: room.phaseEndsAt,
      yourSecret: viewer ? this.buildSecretFor(room, viewer) : null,
      yourVote: viewer?.voteTargetId ?? null,
      elimination: room.elimination,
      caughtImposterId: room.caughtImposterId,
      summary: room.summary,
      serverNow: Date.now(),
    };
  }

  private broadcastView(
    room: RoomRecord,
    eventTag?: Extract<ServerMessage, { type: 'ROOM_VIEW' }>['eventTag'],
  ): void {
    const ackId = room.pendingAckReqId;
    room.pendingAckReqId = undefined;
    for (const player of room.players.values()) {
      if (player.socket && player.socket.isOpen()) {
        player.socket.send({
          type: 'ROOM_VIEW',
          requestId: ackId,
          roomCode: room.code,
          view: this.buildViewFor(room, player.id),
          eventTag,
        });
      }
    }
  }

  handleDisconnect(socketId: string): void {
    const ref = this.socketMap.get(socketId);
    if (!ref) return;
    this.socketMap.delete(socketId);
    const room = this.rooms.get(ref.roomCode);
    if (!room) return;
    const player = room.players.get(ref.playerId);
    if (!player || player.socket?.id !== socketId) return;

    player.socket = null;
    player.connected = false;
    room.lastActivityAt = Date.now();
    this.broadcastView(room, 'player_left');
  }

  handleMessage(socket: SocketHandle, msg: ClientMessage): void {
    if (msg.type === 'PING') {
      socket.send({ type: 'PONG', ts: msg.ts });
      return;
    }

    switch (msg.type) {
      case 'CREATE_ROOM':
        this.handleCreate(socket, msg.requestId, msg.payload);
        return;
      case 'JOIN_ROOM':
        this.handleJoin(socket, msg.requestId, msg.payload);
        return;
      case 'UPDATE_SETTINGS':
        this.handleUpdateSettings(socket, msg.requestId, msg.payload);
        return;
      case 'ADD_BOT':
        this.handleAddBot(socket, msg.requestId);
        return;
      case 'REMOVE_PLAYER':
        this.handleRemovePlayer(socket, msg.requestId, msg.targetPlayerId);
        return;
      case 'START_GAME':
        this.handleStartGame(socket, msg.requestId);
        return;
      case 'MARK_READY':
        this.handleMarkReady(socket, msg.requestId);
        return;
      case 'SUBMIT_CLUE':
        this.handleSubmitClue(socket, msg.requestId, msg.text);
        return;
      case 'CAST_VOTE':
        this.handleCastVote(socket, msg.requestId, msg.targetId);
        return;
      case 'SUBMIT_GUESS':
        this.handleSubmitGuess(socket, msg.requestId, msg.guess);
        return;
      case 'SEND_CHAT':
        this.handleChat(socket, msg.requestId, msg.text, msg.kind);
        return;
      case 'NEXT_ROUND':
        this.handleNextRound(socket, msg.requestId);
        return;
      case 'BACK_TO_LOBBY':
        this.handleBackToLobby(socket, msg.requestId);
        return;
      case 'LEAVE_ROOM':
        this.handleLeave(socket, msg.requestId);
        return;
      default:
        this.sendError(socket, 'UNKNOWN_TYPE', 'Unsupported action.');
    }
  }

  private getOwned(socketId: string): { room: RoomRecord; player: PlayerRecord } | null {
    const ref = this.socketMap.get(socketId);
    if (!ref) return null;
    const room = this.rooms.get(ref.roomCode);
    if (!room) return null;
    const player = room.players.get(ref.playerId);
    if (!player) return null;
    return { room, player };
  }

  private sanitizeSettings(base: RoomSettings, patch: Partial<RoomSettings>): RoomSettings {
    const next: RoomSettings = { ...base };
    if (patch.mode === 'classic' || patch.mode === 'undercover') next.mode = patch.mode;
    if (patch.packId) next.packId = patch.packId;
    if (patch.imposterCount === 1 || patch.imposterCount === 2) next.imposterCount = patch.imposterCount;
    if (patch.clueRounds === 1 || patch.clueRounds === 2) next.clueRounds = patch.clueRounds;
    if (typeof patch.showCategoryHintToImposter === 'boolean') {
      next.showCategoryHintToImposter = patch.showCategoryHintToImposter;
    }
    if (typeof patch.allowLastChanceGuess === 'boolean') {
      next.allowLastChanceGuess = patch.allowLastChanceGuess;
    }
    if (
      patch.clueTimerSec === 0 ||
      patch.clueTimerSec === 20 ||
      patch.clueTimerSec === 30 ||
      patch.clueTimerSec === 45
    ) {
      next.clueTimerSec = patch.clueTimerSec;
    }
    if (
      patch.voteTimerSec === 0 ||
      patch.voteTimerSec === 30 ||
      patch.voteTimerSec === 45 ||
      patch.voteTimerSec === 60
    ) {
      next.voteTimerSec = patch.voteTimerSec;
    }
    return next;
  }

  private handleCreate(
    socket: SocketHandle,
    requestId: string,
    payload: Extract<ClientMessage, { type: 'CREATE_ROOM' }>['payload'],
  ): void {
    if (this.rooms.size >= MAX_ROOMS) {
      this.sendError(socket, 'SERVER_FULL', 'Room server is busy. Try again shortly.', requestId);
      return;
    }
    this.removeSocketSilently(socket.id);

    const code = this.genRoomCode();
    const playerId = randomUUID();
    const token = randomBytes(16).toString('hex');
    const name = sanitizeName(payload.name, 'Host');
    const color = AVATAR_COLOR_IDS.includes(payload.color) ? payload.color : 'ruby';

    const host: PlayerRecord = {
      id: playerId,
      name,
      color,
      token,
      isBot: false,
      socket,
      connected: true,
      eliminated: false,
      readyForClues: false,
      role: 'civilian',
      voteTargetId: null,
      score: 0,
      wins: 0,
    };

    const room: RoomRecord = {
      code,
      phase: 'lobby',
      hostId: playerId,
      settings: this.sanitizeSettings(DEFAULT_SETTINGS, payload.settings ?? {}),
      players: new Map([[playerId, host]]),
      joinOrder: [playerId],
      roundNumber: 0,
      cluePass: 1,
      maxCluePasses: 2,
      turnOrder: [],
      activeClueIndex: 0,
      usedWords: new Set(),
      usedCluesNorm: new Set(),
      currentPack: null,
      currentEntry: null,
      imposterIds: [],
      clues: [],
      chat: [],
      phaseEndsAt: null,
      elimination: null,
      caughtImposterId: null,
      summary: null,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
      phaseTimer: null,
      botTimers: new Set(),
    };

    this.pushSystemChat(room, `${name} opened room ${code}`);
    this.rooms.set(code, room);
    this.socketMap.set(socket.id, { roomCode: code, playerId });

    socket.send({
      type: 'ROOM_JOINED',
      requestId,
      roomCode: code,
      playerId,
      playerToken: token,
      reconnected: false,
      view: this.buildViewFor(room, playerId),
    });
  }

  private handleJoin(
    socket: SocketHandle,
    requestId: string,
    payload: Extract<ClientMessage, { type: 'JOIN_ROOM' }>['payload'],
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

    // Token reconnect works in any phase!
    if (payload.playerToken) {
      for (const existing of room.players.values()) {
        if (!existing.isBot && existing.token === payload.playerToken) {
          this.removeSocketSilently(socket.id);
          existing.socket = socket;
          existing.connected = true;
          this.socketMap.set(socket.id, { roomCode: code, playerId: existing.id });

          socket.send({
            type: 'ROOM_JOINED',
            requestId,
            roomCode: code,
            playerId: existing.id,
            playerToken: existing.token,
            reconnected: true,
            view: this.buildViewFor(room, existing.id),
          });
          this.broadcastView(room, 'player_joined');
          return;
        }
      }
    }

    if (room.phase !== 'lobby') {
      this.sendError(socket, 'IN_PROGRESS', 'This round already started. Ask host to return to lobby.', requestId);
      return;
    }
    if (room.players.size >= MAX_PLAYERS) {
      this.sendError(socket, 'ROOM_FULL', `Room ${code} is full (${MAX_PLAYERS}/${MAX_PLAYERS}).`, requestId);
      return;
    }

    this.removeSocketSilently(socket.id);
    const playerId = randomUUID();
    const token = randomBytes(16).toString('hex');
    const name = sanitizeName(payload.name, `Agent ${room.players.size + 1}`);
    const color = this.pickUnusedColor(room, payload.color);

    const player: PlayerRecord = {
      id: playerId,
      name,
      color,
      token,
      isBot: false,
      socket,
      connected: true,
      eliminated: false,
      readyForClues: false,
      role: 'civilian',
      voteTargetId: null,
      score: 0,
      wins: 0,
    };

    room.players.set(playerId, player);
    room.joinOrder.push(playerId);
    this.pushSystemChat(room, `${name} joined the table`);
    this.socketMap.set(socket.id, { roomCode: code, playerId });

    socket.send({
      type: 'ROOM_JOINED',
      requestId,
      roomCode: code,
      playerId,
      playerToken: token,
      reconnected: false,
      view: this.buildViewFor(room, playerId),
    });
    this.broadcastView(room, 'player_joined');
  }

  private handleUpdateSettings(
    socket: SocketHandle,
    requestId: string,
    patch: Partial<RoomSettings>,
  ): void {
    const owned = this.getOwned(socket.id);
    if (!owned) return this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
    const { room, player } = owned;
    if (player.id !== room.hostId) return this.sendError(socket, 'HOST_ONLY', 'Host only.', requestId);
    if (room.phase !== 'lobby') return this.sendError(socket, 'LOCKED', 'Wait for the round to end.', requestId);
    room.settings = this.sanitizeSettings(room.settings, patch);
    room.lastActivityAt = Date.now();
    this.broadcastView(room);
  }

  private handleAddBot(socket: SocketHandle, requestId: string): void {
    const owned = this.getOwned(socket.id);
    if (!owned) return this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
    const { room, player } = owned;
    if (player.id !== room.hostId) return this.sendError(socket, 'HOST_ONLY', 'Host only.', requestId);
    if (room.phase !== 'lobby') return this.sendError(socket, 'LOCKED', 'Cannot add bots mid-round.', requestId);
    if (room.players.size >= MAX_PLAYERS) {
      return this.sendError(socket, 'ROOM_FULL', 'Room is full (10 max).', requestId);
    }

    const usedNames = new Set([...room.players.values()].map((p) => p.name));
    const baseName = BOT_POOL.find((n) => !usedNames.has(`${n} Bot`)) ?? `Bot ${room.players.size + 1}`;
    const name = baseName.endsWith('Bot') ? baseName : `${baseName} Bot`;
    const id = randomUUID();
    const bot: PlayerRecord = {
      id,
      name,
      color: this.pickUnusedColor(room),
      token: randomBytes(8).toString('hex'),
      isBot: true,
      socket: null,
      connected: true,
      eliminated: false,
      readyForClues: false,
      role: 'civilian',
      voteTargetId: null,
      score: 0,
      wins: 0,
    };
    room.players.set(id, bot);
    room.joinOrder.push(id);
    this.pushSystemChat(room, `${name} joined as CPU`);
    this.broadcastView(room, 'player_joined');
  }

  private handleRemovePlayer(socket: SocketHandle, requestId: string, targetId: string): void {
    const owned = this.getOwned(socket.id);
    if (!owned) return this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
    const { room, player } = owned;
    if (player.id !== room.hostId) return this.sendError(socket, 'HOST_ONLY', 'Host only.', requestId);
    if (targetId === player.id) return;
    const target = room.players.get(targetId);
    if (!target) return;
    room.players.delete(targetId);
    room.joinOrder = room.joinOrder.filter((id) => id !== targetId);
    if (target.socket) {
      this.socketMap.delete(target.socket.id);
    }
    this.broadcastView(room, 'player_left');
  }

  private startNewRound(room: RoomRecord): void {
    this.clearTimers(room);
    room.roundNumber += 1;
    room.cluePass = 1;
    room.maxCluePasses = room.settings.clueRounds;
    room.clues = [];
    room.usedCluesNorm.clear();
    room.elimination = null;
    room.caughtImposterId = null;
    room.summary = null;

    const { pack, entry } = pickWordEntry(room.settings.packId, room.usedWords);
    room.currentPack = pack;
    room.currentEntry = entry;
    room.usedWords.add(entry.word);

    const ids = shuffle(room.joinOrder.filter((id) => room.players.has(id)));
    const impCount =
      room.settings.imposterCount === 2 && ids.length >= 6 ? 2 : 1;
    const chosenImposters = new Set(ids.slice(0, impCount));
    room.imposterIds = [...chosenImposters];

    for (const id of ids) {
      const p = room.players.get(id)!;
      p.eliminated = false;
      p.voteTargetId = null;
      p.role = chosenImposters.has(id) ? 'imposter' : 'civilian';
      p.readyForClues = p.isBot;
    }

    // Rotate starting order gently so Imposter isn't always first or last
    room.turnOrder = shuffle(ids);
    room.activeClueIndex = 0;
    room.phase = 'role_reveal';
    room.phaseEndsAt = Date.now() + REVEAL_TIMEOUT_MS;
    room.lastActivityAt = Date.now();
    this.pushSystemChat(room, `Round ${room.roundNumber} — Inspect your secret dossier`);

    this.broadcastView(room, 'round_started');

    // Auto-start clues once all human players are ready or timeout hits
    if (this.allLivingHumansReady(room)) {
      this.enterCluesPhase(room);
      return;
    }

    room.phaseTimer = setTimeout(() => {
      room.phaseTimer = null;
      if (room.phase === 'role_reveal') this.enterCluesPhase(room);
    }, REVEAL_TIMEOUT_MS);
  }

  private allLivingHumansReady(room: RoomRecord): boolean {
    for (const p of room.players.values()) {
      if (!p.isBot && !p.eliminated && !p.readyForClues) return false;
    }
    return true;
  }

  private handleStartGame(socket: SocketHandle, requestId: string): void {
    const owned = this.getOwned(socket.id);
    if (!owned) return this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
    const { room, player } = owned;
    if (player.id !== room.hostId) return this.sendError(socket, 'HOST_ONLY', 'Only the host can start.', requestId);
    if (room.players.size < MIN_PLAYERS) {
      return this.sendError(
        socket,
        'NEED_PLAYERS',
        `Imposter needs at least ${MIN_PLAYERS} players (invite friends or tap + Add Bot).`,
        requestId,
      );
    }
    room.pendingAckReqId = requestId;
    this.startNewRound(room);
  }

  private handleNextRound(socket: SocketHandle, requestId: string): void {
    const owned = this.getOwned(socket.id);
    if (!owned) return this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
    const { room } = owned;
    if (room.phase !== 'round_summary') return;
    if (room.players.size < MIN_PLAYERS) {
      this.sendError(socket, 'NEED_PLAYERS', `Need at least ${MIN_PLAYERS} players.`, requestId);
      return;
    }
    room.pendingAckReqId = requestId;
    this.startNewRound(room);
  }

  private handleBackToLobby(socket: SocketHandle, requestId: string): void {
    const owned = this.getOwned(socket.id);
    if (!owned) return this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
    const { room, player } = owned;
    if (player.id !== room.hostId) return this.sendError(socket, 'HOST_ONLY', 'Host only.', requestId);
    this.clearTimers(room);
    room.phase = 'lobby';
    room.phaseEndsAt = null;
    room.clues = [];
    room.elimination = null;
    room.summary = null;
    room.caughtImposterId = null;
    room.currentEntry = null;
    room.currentPack = null;
    for (const p of room.players.values()) {
      p.eliminated = false;
      p.readyForClues = false;
      p.voteTargetId = null;
    }
    this.broadcastView(room);
  }

  private handleMarkReady(socket: SocketHandle, requestId: string): void {
    const owned = this.getOwned(socket.id);
    if (!owned) return this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
    const { room, player } = owned;
    if (room.phase !== 'role_reveal') return;
    player.readyForClues = true;
    room.lastActivityAt = Date.now();
    if (this.allLivingHumansReady(room)) {
      this.enterCluesPhase(room);
    } else {
      this.broadcastView(room);
    }
  }

  private getLivingTurnOrder(room: RoomRecord): string[] {
    return room.turnOrder.filter((id) => {
      const p = room.players.get(id);
      return Boolean(p && !p.eliminated);
    });
  }

  private enterCluesPhase(room: RoomRecord): void {
    this.clearTimers(room);
    room.turnOrder = this.getLivingTurnOrder(room);
    room.activeClueIndex = 0;
    room.phase = 'clues';
    room.lastActivityAt = Date.now();
    this.armClueTurn(room, true);
  }

  private armClueTurn(room: RoomRecord, announceStart = false): void {
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer);
      room.phaseTimer = null;
    }
    const activeId = room.turnOrder[room.activeClueIndex];
    const activePlayer = activeId ? room.players.get(activeId) : null;
    if (!activePlayer || activePlayer.eliminated) {
      this.advanceClueTurn(room);
      return;
    }

    const sec = room.settings.clueTimerSec;
    room.phaseEndsAt = sec > 0 ? Date.now() + sec * 1000 : null;
    this.broadcastView(room, announceStart ? 'clues_started' : 'clue_submitted');

    if (activePlayer.isBot) {
      this.scheduleBot(room, 900 + Math.floor(Math.random() * 800), () => {
        if (room.phase !== 'clues' || room.turnOrder[room.activeClueIndex] !== activePlayer.id) return;
        const clue = this.pickBotClue(room, activePlayer);
        this.recordClue(room, activePlayer, clue, false);
      });
      return;
    }

    if (sec > 0) {
      room.phaseTimer = setTimeout(() => {
        room.phaseTimer = null;
        if (room.phase === 'clues' && room.turnOrder[room.activeClueIndex] === activePlayer.id) {
          this.recordClue(room, activePlayer, '…', true);
        }
      }, sec * 1000 + 800);
    }
  }

  private pickBotClue(room: RoomRecord, bot: PlayerRecord): string {
    const entry = room.currentEntry;
    const pack = room.currentPack;
    if (!entry || !pack) {
      for (let i = 1; i < 100; i += 1) {
        const c = `Hint${i}`;
        if (!room.usedCluesNorm.has(normalizeGuessText(c))) return c;
      }
      return 'Hint';
    }

    if (bot.role === 'imposter') {
      if (room.settings.mode === 'undercover') {
        const decoyEntry = pack.entries.find((e) => e.word === entry.decoy);
        if (decoyEntry) {
          return pickUniqueCivilianClue(pack, decoyEntry, room.usedCluesNorm);
        }
      }
      return pickUniqueBluffClue(pack, entry.word, room.usedCluesNorm);
    }

    return pickUniqueCivilianClue(pack, entry, room.usedCluesNorm);
  }

  private handleSubmitClue(socket: SocketHandle, requestId: string, rawText: string): void {
    const owned = this.getOwned(socket.id);
    if (!owned) return this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
    const { room, player } = owned;
    if (room.phase !== 'clues') return this.sendError(socket, 'WRONG_PHASE', 'Not clue phase.', requestId);
    if (room.turnOrder[room.activeClueIndex] !== player.id) {
      return this.sendError(socket, 'NOT_YOUR_TURN', 'Wait for your turn.', requestId);
    }

    const clue = sanitizeClue(rawText);
    if (!clue) return this.sendError(socket, 'EMPTY_CLUE', 'Type a 1-word clue.', requestId);

    const clueNorm = normalizeGuessText(clue);
    if (!clueNorm) return this.sendError(socket, 'EMPTY_CLUE', 'Use letters or numbers in your clue.', requestId);

    // Reject duplicate clues (case/punctuation-insensitive) so every clue at the table is unique!
    if (room.usedCluesNorm.has(clueNorm)) {
      return this.sendError(
        socket,
        'DUPLICATE_CLUE',
        `"${clue}" was already used — pick a unique clue!`,
        requestId,
      );
    }

    // Prevent civilians from spoiling the secret word (or any main word inside a multi-word secret)
    if (room.currentEntry && player.role === 'civilian') {
      const secretNorm = normalizeGuessText(room.currentEntry.word);
      const secretTokens = room.currentEntry.word
        .split(/\s+/)
        .map((part) => normalizeGuessText(part))
        .filter((part) => part.length >= 3);
      if ((secretNorm.length >= 3 && clueNorm === secretNorm) || secretTokens.includes(clueNorm)) {
        return this.sendError(socket, 'EXACT_WORD', 'Do not type the secret word itself!', requestId);
      }
    }

    room.pendingAckReqId = requestId;
    this.recordClue(room, player, clue, false);
  }

  private recordClue(room: RoomRecord, player: PlayerRecord, text: string, timedOut: boolean): void {
    room.clues.push({
      playerId: player.id,
      playerName: player.name,
      color: player.color,
      roundNumber: room.cluePass,
      text,
      timedOut,
      timestamp: Date.now(),
    });
    if (!timedOut) {
      const norm = normalizeGuessText(text);
      if (norm) room.usedCluesNorm.add(norm);
    }
    room.lastActivityAt = Date.now();
    this.advanceClueTurn(room);
  }

  private advanceClueTurn(room: RoomRecord): void {
    room.activeClueIndex += 1;
    if (room.activeClueIndex < room.turnOrder.length) {
      this.armClueTurn(room);
      return;
    }

    if (room.cluePass < room.maxCluePasses) {
      room.cluePass += 1;
      room.activeClueIndex = 0;
      this.pushSystemChat(room, `Clue pass ${room.cluePass}`);
      this.armClueTurn(room);
      return;
    }

    this.enterVotingPhase(room);
  }

  private enterVotingPhase(room: RoomRecord): void {
    this.clearTimers(room);
    room.phase = 'voting';
    for (const p of room.players.values()) p.voteTargetId = null;

    const sec = room.settings.voteTimerSec;
    room.phaseEndsAt = sec > 0 ? Date.now() + sec * 1000 : null;
    this.pushSystemChat(room, 'Voting is open — pick the Imposter');
    this.broadcastView(room, 'voting_started');

    // Schedule bot votes naturally
    for (const p of room.players.values()) {
      if (p.isBot && !p.eliminated) {
        this.scheduleBot(room, 1100 + Math.floor(Math.random() * 1400), () => {
          if (room.phase !== 'voting' || p.eliminated || p.voteTargetId !== null) return;
          const suspects = room.turnOrder.filter((id) => id !== p.id && !room.players.get(id)?.eliminated);
          if (suspects.length === 0) return;
          // Imposter bots dodge voting themselves; civilian bots have a fair suspicion mix
          const target =
            p.role === 'imposter'
              ? suspects[Math.floor(Math.random() * suspects.length)]
              : Math.random() < 0.48 && room.imposterIds.some((id) => suspects.includes(id))
                ? room.imposterIds.find((id) => suspects.includes(id))!
                : suspects[Math.floor(Math.random() * suspects.length)];
          p.voteTargetId = target;
          this.checkVotesComplete(room);
        });
      }
    }

    if (sec > 0) {
      room.phaseTimer = setTimeout(() => {
        room.phaseTimer = null;
        if (room.phase === 'voting') this.resolveVotes(room);
      }, sec * 1000 + 800);
    }
  }

  private handleCastVote(socket: SocketHandle, requestId: string, targetId: string): void {
    const owned = this.getOwned(socket.id);
    if (!owned) return this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
    const { room, player } = owned;
    if (room.phase !== 'voting') return this.sendError(socket, 'WRONG_PHASE', 'Voting is closed.', requestId);
    if (player.eliminated) return this.sendError(socket, 'ELIMINATED', 'Eliminated players cannot vote.', requestId);

    if (targetId !== 'skip') {
      const target = room.players.get(targetId);
      if (!target || target.eliminated) {
        return this.sendError(socket, 'INVALID_TARGET', 'Invalid suspect.', requestId);
      }
      if (target.id === player.id) {
        return this.sendError(socket, 'SELF_VOTE', 'You cannot vote for yourself.', requestId);
      }
    }

    player.voteTargetId = targetId;
    room.lastActivityAt = Date.now();
    this.checkVotesComplete(room);
  }

  private checkVotesComplete(room: RoomRecord): void {
    const voters = [...room.players.values()].filter((p) => !p.eliminated);
    const allVoted = voters.every((p) => p.voteTargetId !== null);
    if (allVoted) {
      this.resolveVotes(room);
    } else {
      this.broadcastView(room, 'vote_cast');
    }
  }

  private resolveVotes(room: RoomRecord): void {
    this.clearTimers(room);
    const tally: Record<string, number> = {};
    const votesByVoter: Record<string, string> = {};

    for (const p of room.players.values()) {
      if (p.eliminated) continue;
      const choice = p.voteTargetId ?? 'skip';
      votesByVoter[p.id] = choice;
      tally[choice] = (tally[choice] ?? 0) + 1;
    }

    let topCount = 0;
    let topTargets: string[] = [];
    for (const [target, count] of Object.entries(tally)) {
      if (count > topCount) {
        topCount = count;
        topTargets = [target];
      } else if (count === topCount) {
        topTargets.push(target);
      }
    }

    let eliminatedId: string | null = null;
    let eliminatedName: string | null = null;
    let wasImposter = false;
    let reason: EliminationInfo['reason'] = 'tie';

    if (topTargets.length === 1 && topTargets[0] === 'skip') {
      reason = 'skip';
    } else if (topTargets.length === 1) {
      const target = room.players.get(topTargets[0]);
      if (target) {
        target.eliminated = true;
        eliminatedId = target.id;
        eliminatedName = target.name;
        wasImposter = target.role === 'imposter';
        reason = 'voted';
      }
    }

    room.elimination = {
      eliminatedPlayerId: eliminatedId,
      eliminatedPlayerName: eliminatedName,
      wasImposter,
      reason,
      voteTally: tally,
      votesByVoter,
    };
    room.phase = 'elimination_reveal';
    room.phaseEndsAt = Date.now() + ELIMINATION_PAUSE_MS;
    this.broadcastView(room, 'elimination');

    room.phaseTimer = setTimeout(() => {
      room.phaseTimer = null;
      this.afterEliminationReveal(room);
    }, ELIMINATION_PAUSE_MS);
  }

  private afterEliminationReveal(room: RoomRecord): void {
    const alive = [...room.players.values()].filter((p) => !p.eliminated);
    const aliveImposters = alive.filter((p) => p.role === 'imposter');
    const aliveCivilians = alive.filter((p) => p.role === 'civilian');

    // Case 1: All imposters caught!
    if (aliveImposters.length === 0) {
      const lastCaughtId = room.elimination?.eliminatedPlayerId ?? null;
      if (
        room.settings.mode === 'classic' &&
        room.settings.allowLastChanceGuess &&
        lastCaughtId &&
        room.players.has(lastCaughtId)
      ) {
        room.caughtImposterId = lastCaughtId;
        room.phase = 'imposter_guess';
        room.phaseEndsAt = Date.now() + GUESS_TIMEOUT_MS;
        this.pushSystemChat(room, `${room.players.get(lastCaughtId)!.name} gets one final guess!`);
        this.broadcastView(room, 'imposter_guess');

        const imp = room.players.get(lastCaughtId)!;
        if (imp.isBot) {
          this.scheduleBot(room, 1800, () => {
            if (room.phase !== 'imposter_guess') return;
            const pack = room.currentPack;
            const pick =
              Math.random() < 0.25 && room.currentEntry
                ? room.currentEntry.word
                : pack?.entries.find((e) => e.word !== room.currentEntry?.word)?.word ?? 'Unknown';
            this.finishRound(room, pick);
          });
        } else {
          room.phaseTimer = setTimeout(() => {
            room.phaseTimer = null;
            if (room.phase === 'imposter_guess') this.finishRound(room, '');
          }, GUESS_TIMEOUT_MS + 800);
        }
        return;
      }

      this.finalizeSummary(room, 'civilian', 'imposters_eliminated', null, null);
      return;
    }

    // Case 2: Imposters match or outnumber civilians -> Imposters win immediately
    if (aliveImposters.length >= aliveCivilians.length) {
      this.finalizeSummary(room, 'imposter', 'imposter_outnumbered', null, null);
      return;
    }

    // Case 3: Tie or skip on bonus pass -> Imposter escapes!
    if (
      (room.elimination?.reason === 'tie' || room.elimination?.reason === 'skip') &&
      room.cluePass >= room.settings.clueRounds + 1
    ) {
      this.finalizeSummary(room, 'imposter', 'tie_escape', null, null);
      return;
    }

    // Case 4: Continue with one bonus clue pass + revote
    room.cluePass += 1;
    room.maxCluePasses = Math.max(room.maxCluePasses, room.cluePass);
    room.turnOrder = this.getLivingTurnOrder(room);
    room.activeClueIndex = 0;
    room.phase = 'clues';
    this.pushSystemChat(room, 'Bonus clue round before next vote');
    this.armClueTurn(room, true);
  }

  private handleSubmitGuess(socket: SocketHandle, requestId: string, rawGuess: string): void {
    const owned = this.getOwned(socket.id);
    if (!owned) return this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
    const { room, player } = owned;
    if (room.phase !== 'imposter_guess') return;
    if (player.id !== room.caughtImposterId) {
      return this.sendError(socket, 'NOT_CAUGHT_IMPOSTER', 'Only the caught Imposter may guess.', requestId);
    }
    this.finishRound(room, String(rawGuess ?? '').trim().slice(0, 32));
  }

  private finishRound(room: RoomRecord, rawAttempt: string): void {
    this.clearTimers(room);
    const secret = room.currentEntry?.word ?? '';
    const attemptClean = rawAttempt.trim();
    const correct =
      attemptClean.length > 0 &&
      normalizeGuessText(attemptClean) === normalizeGuessText(secret);

    if (correct) {
      this.finalizeSummary(room, 'imposter', 'imposter_guessed_word', attemptClean, true);
    } else {
      this.finalizeSummary(
        room,
        'civilian',
        'imposters_eliminated',
        attemptClean || '(no guess)',
        false,
      );
    }
  }

  private finalizeSummary(
    room: RoomRecord,
    winner: PlayerRole,
    winReason: RoundSummary['winReason'],
    guessAttempt: string | null,
    guessCorrect: boolean | null,
  ): void {
    this.clearTimers(room);
    const pointsAwarded: Record<string, number> = {};
    const impSet = new Set(room.imposterIds);
    const votes = room.elimination?.votesByVoter ?? {};

    for (const p of room.players.values()) {
      let pts = 0;
      if (winner === 'imposter' && p.role === 'imposter') {
        pts += winReason === 'imposter_guessed_word' ? 2 : 3;
        p.wins += 1;
      } else if (winner === 'civilian' && p.role === 'civilian') {
        pts += 2;
        p.wins += 1;
      }
      // Bonus point for sharp civilians who voted on a real Imposter
      if (p.role === 'civilian' && votes[p.id] && impSet.has(votes[p.id])) {
        pts += 1;
      }
      p.score += pts;
      pointsAwarded[p.id] = pts;
    }

    room.summary = {
      winner,
      winReason,
      secretWord: room.currentEntry?.word ?? 'Unknown',
      decoyWord:
        room.settings.mode === 'undercover' ? room.currentEntry?.decoy ?? null : null,
      categoryLabel: room.currentPack?.label ?? 'General',
      imposterIds: [...room.imposterIds],
      imposterGuessAttempt: guessAttempt,
      imposterGuessCorrect: guessCorrect,
      pointsAwarded,
      voteTally: room.elimination?.voteTally ?? {},
      votesByVoter: votes,
    };
    room.phase = 'round_summary';
    room.phaseEndsAt = null;
    room.lastActivityAt = Date.now();
    this.broadcastView(room, 'round_over');
  }

  private handleChat(
    socket: SocketHandle,
    requestId: string,
    rawText: string,
    kind: 'chat' | 'reaction',
  ): void {
    const owned = this.getOwned(socket.id);
    if (!owned) return this.sendError(socket, 'NOT_IN_ROOM', 'Join a room first.', requestId);
    const { room, player } = owned;
    const text = sanitizeChatText(rawText);
    if (!text) return;

    // Guard civilians from leaking the secret word in chat during active play
    if (
      room.phase !== 'lobby' &&
      room.phase !== 'round_summary' &&
      room.currentEntry &&
      player.role === 'civilian'
    ) {
      const secretNorm = normalizeGuessText(room.currentEntry.word);
      if (secretNorm.length >= 3 && normalizeGuessText(text).includes(secretNorm)) {
        this.sendError(socket, 'NO_SPOILER', 'Do not spoil the secret word in chat!', requestId);
        return;
      }
    }

    room.chat.push({
      id: randomUUID(),
      playerId: player.id,
      playerName: player.name,
      color: player.color,
      text,
      kind: kind === 'reaction' ? 'reaction' : 'chat',
      timestamp: Date.now(),
    });
    if (room.chat.length > 60) room.chat.splice(0, room.chat.length - 60);
    room.lastActivityAt = Date.now();
    this.broadcastView(room, 'chat');
  }

  private removeSocketSilently(socketId: string): void {
    const ref = this.socketMap.get(socketId);
    if (!ref) return;
    this.socketMap.delete(socketId);
    const room = this.rooms.get(ref.roomCode);
    if (!room) return;
    const player = room.players.get(ref.playerId);
    if (!player) return;

    if (room.phase === 'lobby') {
      room.players.delete(player.id);
      room.joinOrder = room.joinOrder.filter((id) => id !== player.id);
      const humansLeft = room.joinOrder
        .map((id) => room.players.get(id))
        .filter((p): p is PlayerRecord => Boolean(p && !p.isBot));
      if (humansLeft.length === 0) {
        this.clearTimers(room);
        this.rooms.delete(room.code);
        return;
      }
      if (room.hostId === player.id) {
        room.hostId = humansLeft[0].id;
      }
      this.pushSystemChat(room, `${player.name} left the table`);
    } else {
      player.socket = null;
      player.connected = false;
    }
    this.broadcastView(room, 'player_left');
  }

  private handleLeave(socket: SocketHandle, requestId: string): void {
    this.removeSocketSilently(socket.id);
    socket.send({ type: 'LEFT_ROOM', requestId });
  }

  private sweepStale(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const anyConnectedHuman = [...room.players.values()].some((p) => !p.isBot && p.connected);
      if (
        (!anyConnectedHuman && now - room.lastActivityAt > IDLE_TTL_MS) ||
        now - room.createdAt > MAX_ROOM_AGE_MS
      ) {
        this.clearTimers(room);
        this.rooms.delete(code);
      }
    }
  }

  dispose(): void {
    clearInterval(this.sweepTimer);
    for (const room of this.rooms.values()) this.clearTimers(room);
    this.rooms.clear();
    this.socketMap.clear();
  }
}
