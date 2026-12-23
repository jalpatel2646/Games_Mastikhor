import { chooseCpuMove, getCpuDelayMs } from '../ai/bot.ts';
import { LudoAudio } from '../audio/sound.ts';
import {
  ALL_COLORS,
  COLOR_PALETTE,
  FINISH_PROGRESS,
  YARD_PROGRESS,
  getDefaultActiveColors,
} from '../engine/board.ts';
import {
  createDefaultConfig,
  createInitialState,
  getActiveColor,
  getFinishedTokenCount,
  getLegalMoves,
  getTokensNeededToWin,
} from '../engine/rules.ts';
import type {
  Difficulty,
  GameEvent,
  GameState,
  MatchConfig,
  PlayerColor,
  TurnTimerSeconds,
} from '../engine/types.ts';
import { DiceTrayCanvas } from '../renderer/diceRenderer.ts';
import { LudoBoardScene } from '../renderer/scene.ts';
import { LocalMatchTransport } from '../transport/localTransport.ts';
import {
  LudoOnlineClient,
  clearRoomSession,
  loadRoomSession,
  readInviteRoomCode,
  resolveDefaultWsUrl,
} from '../transport/onlineClient.ts';
import type { ConnectionStatus, MatchTransport } from '../transport/types.ts';
import { buildLudoDom, type LudoDomRefs } from './dom.ts';
import {
  MASTIKHOR_LUDO_SHARE_URL,
  buildMatchCompleteEvent,
  emitHostEvent,
} from './hostBridge.ts';
import { ICONS } from './icons.ts';
import { renderOnlineFooterMarkup, renderOnlineTabMarkup } from './onlineUi.ts';
import { mountSplashScreen, type SplashHandle } from './splash.ts';
import {
  clearSavedMatchSnapshot,
  loadFastMode,
  loadLifetimeStats,
  loadSavedMatchSnapshot,
  recordMatchResult,
  saveFastMode,
  saveMatchSnapshot,
} from './storage.ts';

export interface MountLudoOptions {
  /** Optional custom transport (e.g. MastiKhorRoomTransport for online 5-char rooms). */
  transport?: MatchTransport;
  /** Optional initial config override */
  initialConfig?: MatchConfig;
  /** Skip the initial setup overlay (useful when launching directly from an online room lobby) */
  skipSetup?: boolean;
  /** Optional callback fired when match state updates (useful for host analytics / replay export) */
  onStateChange?: (state: GameState, events: GameEvent[]) => void;
}

export interface LudoInstance {
  getTransport(): MatchTransport;
  exportSnapshot(): string;
  dispose(): void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function mountLudoGame(root: HTMLElement, options: MountLudoOptions = {}): LudoInstance {
  const dom: LudoDomRefs = buildLudoDom(root);
  const audio = new LudoAudio();

  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

  let draftConfig: MatchConfig = options.initialConfig
    ? structuredClone(options.initialConfig)
    : createDefaultConfig(4);
  let houseRulesExpanded = false;

  const transport: MatchTransport =
    options.transport ?? new LocalMatchTransport(createInitialState(draftConfig));

  let matchActive = Boolean(options.skipSetup);
  let isBusy = false;
  let matchEpoch = 0;
  let cpuTimeoutId: number | null = null;
  let toastTimeoutId: number | null = null;
  let lastTimerBeepSec = -1;
  let turnDeadlineMs: number | null = null;
  let timerIntervalId: number | null = null;
  let visualActiveColor: PlayerColor = getActiveColor(transport.getState());
  let visualRoll: number | null = transport.getState().currentRoll;
  let fastMode = loadFastMode();
  let matchStartedAtMs = Date.now();
  let matchesCompleted = 0;
  let lastShareText = '';

  // Online multiplayer room state
  const inviteCode = readInviteRoomCode();
  const savedOnlineSession = loadRoomSession();
  let setupTab: 'local' | 'online' = inviteCode ? 'online' : 'local';
  let onlinePlayerName = savedOnlineSession?.name || 'Player';
  let onlineJoinCode = inviteCode || '';
  let onlineWsUrl = resolveDefaultWsUrl();
  let onlineShowServerConfig = false;
  let onlineFillBots = true;
  let onlineErrorText: string | null = null;
  let onlineBusyText: string | null = null;
  let onlineConnStatus: ConnectionStatus = 'disconnected';
  let inOnlineMatch = false;
  let awaitingServerAction = false;
  let onlineAnimChain: Promise<void> = Promise.resolve();
  const onlineDraftConfig: MatchConfig = createDefaultConfig(4);
  onlineDraftConfig.turnTimerSeconds = 30;

  const getCurrentState = (): GameState =>
    inOnlineMatch && onlineClient.lastState ? onlineClient.lastState : transport.getState();

  const updateRoomPill = () => {
    const code = onlineClient.roomCode;
    if (!inOnlineMatch || !code) {
      dom.roomPill.hidden = true;
      return;
    }
    dom.roomPill.hidden = false;
    const textEl = dom.roomPill.querySelector('[data-slot="room-pill-text"]') as HTMLElement;
    const dotEl = dom.roomPill.querySelector('[data-slot="conn-dot"]') as HTMLElement;
    textEl.textContent = `Room ${code}`;
    dotEl.classList.toggle('is-warn', onlineConnStatus === 'connecting' || onlineConnStatus === 'reconnecting');
    dotEl.classList.toggle('is-off', onlineConnStatus === 'disconnected');
  };

  const buildInviteLink = (roomCode: string): string => {
    if (typeof window === 'undefined') return `${MASTIKHOR_LUDO_SHARE_URL}?room=${roomCode}`;
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomCode);
    return url.toString();
  };

  const copyTextSafe = (value: string, toastMsg: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(value)
        .then(() => showToast(toastMsg, 1500))
        .catch(() => showToast(value, 2200));
    } else {
      showToast(value, 2200);
    }
  };

  const onlineClient = new LudoOnlineClient(onlineWsUrl, {
    onConnection: (status, detail) => {
      onlineConnStatus = status;
      updateRoomPill();
      if (status === 'reconnecting' && detail) {
        showToast(detail, 1800);
      }
    },
    onLobbyUpdate: () => {
      if (!dom.setupOverlay.hidden && setupTab === 'online') {
        renderSetupForm();
      }
    },
    onMatchStarted: (_lobby, state) => {
      matchEpoch += 1;
      clearScheduledCpu();
      stopTurnTimer();
      isBusy = false;
      awaitingServerAction = false;
      inOnlineMatch = true;
      matchActive = true;
      matchStartedAtMs = Date.now();
      onlineAnimChain = Promise.resolve();
      visualActiveColor = getActiveColor(state);
      visualRoll = null;
      diceTray.setIdleFace(6);
      dom.setupOverlay.hidden = true;
      dom.podiumOverlay.hidden = true;
      dom.rulesOverlay.hidden = true;
      updateRoomPill();
      scene.syncState(state, [], true);
      syncHud(state);
      showToast(
        onlineClient.assignedColor === visualActiveColor
          ? 'Online match started — Your turn!'
          : `Online match started — ${state.players[visualActiveColor].name} rolls first!`,
        1600,
      );
      armTurnTimerIfNeeded();
    },
    onActionBroadcast: (payload) => {
      awaitingServerAction = false;
      if (!payload.accepted) {
        if (payload.reason) showToast(payload.reason, 1500);
        syncHud(payload.state);
        return;
      }
      const epoch = matchEpoch;
      onlineAnimChain = onlineAnimChain.then(async () => {
        if (epoch !== matchEpoch || !inOnlineMatch) return;
        isBusy = true;
        stopTurnTimer();

        const rollEvt = payload.events.find((e) => e.type === 'DICE_ROLLED');
        if (rollEvt) {
          await animateRollEvent(
            rollEvt.color,
            rollEvt.value,
            rollEvt.forfeitedTripleSix,
            rollEvt.hasLegalMoves,
            payload.state,
            epoch,
          );
          if (epoch !== matchEpoch) return;
        }

        const moveEvt = payload.events.find((e) => e.type === 'TOKEN_MOVED');
        if (moveEvt) {
          await scene.playEvents(payload.events, payload.state);
          if (epoch !== matchEpoch) return;

          const extraEvt = payload.events.find((e) => e.type === 'EXTRA_TURN');
          if (payload.events.some((e) => e.type === 'TOKEN_CAPTURED')) {
            showToast(`${payload.state.players[moveEvt.color].name} captured a pawn! Bonus roll`, 1500);
          } else if (extraEvt?.reason === 'home') {
            showToast(`${payload.state.players[moveEvt.color].name} reached home! Bonus roll`, 1500);
          } else if (extraEvt?.reason === 'six') {
            showToast(`${formatVerbPhrase(payload.state.players[moveEvt.color].name, 'gets', 'get')} a bonus roll!`, 1100);
          }
        }

        visualActiveColor = getActiveColor(payload.state);
        visualRoll = payload.state.currentRoll;
        const legal = payload.state.phase === 'awaiting_move' ? getLegalMoves(payload.state) : [];
        const showMovable =
          legal.length > 0 && canLocalControlColor(payload.state, visualActiveColor);
        scene.syncState(payload.state, showMovable ? legal : [], false);

        if (payload.state.phase === 'game_over') {
          matchesCompleted += 1;
          recordMatchResult(payload.state);
          const completeEvt = buildMatchCompleteEvent(
            payload.state,
            (Date.now() - matchStartedAtMs) / 1000,
          );
          if (completeEvt) emitHostEvent(completeEvt);
          audio.playVictory();
          isBusy = false;
          syncHud(payload.state);
          await delay(prefersReduced ? 350 : 1050);
          if (epoch !== matchEpoch) return;
          openPodiumModal(payload.state);
          return;
        }

        isBusy = false;
        syncHud(payload.state);
        armTurnTimerIfNeeded();
      });
    },
    onStateSync: (_lobby, state) => {
      awaitingServerAction = false;
      if (state && state.phase !== 'game_over') {
        inOnlineMatch = true;
        matchActive = true;
        visualActiveColor = getActiveColor(state);
        visualRoll = state.currentRoll;
        dom.setupOverlay.hidden = true;
        updateRoomPill();
        const legal =
          state.phase === 'awaiting_move' && canLocalControlColor(state, visualActiveColor)
            ? getLegalMoves(state)
            : [];
        scene.syncState(state, legal, true);
        syncHud(state);
        armTurnTimerIfNeeded();
      } else if (!dom.setupOverlay.hidden && setupTab === 'online') {
        renderSetupForm();
      }
    },
    onError: (_code, message) => {
      awaitingServerAction = false;
      onlineErrorText = message;
      onlineBusyText = null;
      if (!dom.setupOverlay.hidden && setupTab === 'online') {
        renderSetupForm();
      } else {
        showToast(message, 2000);
      }
    },
  });

  const diceTray = new DiceTrayCanvas(dom.diceCanvas, (intensity) => {
    audio.playDiceBounce(intensity);
  });
  diceTray.setReducedMotion(prefersReduced || fastMode);

  const scene = new LudoBoardScene(dom.boardCanvas, {
    onTokenClick: (tokenId) => {
      void handleHumanTokenPick(tokenId);
    },
    onStepSound: (homeLaneStep, exitedYard) => {
      if (exitedYard) audio.playYardExit();
      else audio.playPawnHop(homeLaneStep);
    },
    onSafeSound: () => audio.playSafeStar(),
    onCaptureImpact: () => audio.playCapture(),
    onHomeSound: () => audio.playHomeFinish(),
  });
  scene.setReducedMotion(prefersReduced);

  const updateSpeedButton = () => {
    dom.speedBtn.setAttribute('aria-pressed', String(fastMode));
    dom.speedBtn.classList.toggle('is-fast', fastMode);
    const label = dom.speedBtn.querySelector('[data-slot="speed-label"]') as HTMLElement | null;
    if (label) label.textContent = fastMode ? '2×' : '1×';
    diceTray.setReducedMotion(prefersReduced || fastMode);
  };
  updateSpeedButton();

  const handleResponsiveDiceSize = () => {
    const isNarrow = window.innerWidth <= 920;
    diceTray.resize(isNarrow ? 72 : 88);
  };
  handleResponsiveDiceSize();
  window.addEventListener('resize', handleResponsiveDiceSize);

  // Sync mute icon immediately
  const updateMuteButton = () => {
    const muted = audio.isMuted();
    dom.muteBtn.innerHTML = muted ? ICONS.volumeOff : ICONS.volumeOn;
    dom.muteBtn.setAttribute('aria-pressed', String(muted));
    dom.muteBtn.classList.toggle('is-muted', muted);
  };
  updateMuteButton();

  // First gesture audio unlock
  const unlockOnce = () => {
    audio.unlock();
  };
  window.addEventListener('pointerdown', unlockOnce, { passive: true });
  window.addEventListener('keydown', unlockOnce, { passive: true });

  const showToast = (text: string, durationMs = 2000) => {
    dom.toastBanner.textContent = text;
    dom.toastBanner.classList.add('is-visible');
    if (toastTimeoutId !== null) window.clearTimeout(toastTimeoutId);
    toastTimeoutId = window.setTimeout(() => {
      dom.toastBanner.classList.remove('is-visible');
      toastTimeoutId = null;
    }, durationMs);
  };

  const clearScheduledCpu = () => {
    if (cpuTimeoutId !== null) {
      window.clearTimeout(cpuTimeoutId);
      cpuTimeoutId = null;
    }
  };

  const stopTurnTimer = () => {
    turnDeadlineMs = null;
    lastTimerBeepSec = -1;
    dom.timerPill.hidden = true;
    dom.timerPill.classList.remove('is-urgent');
    for (const color of ALL_COLORS) {
      const card = dom.playerCards[color];
      const track = card.querySelector('[data-slot="timer-track"]') as HTMLElement;
      track.classList.remove('is-visible');
    }
  };

  const isOverlayOpen = (): boolean =>
    !dom.setupOverlay.hidden || !dom.rulesOverlay.hidden || !dom.podiumOverlay.hidden;

  const canLocalControlColor = (state: GameState, color: PlayerColor): boolean => {
    if (inOnlineMatch) {
      return onlineClient.assignedColor !== null && color === onlineClient.assignedColor;
    }
    if (state.players[color].controller !== 'human') return false;
    if (transport.localSeatColors === null) return true;
    return transport.localSeatColors.includes(color);
  };

  const syncHud = (state: GameState, overrideStatus?: string, overrideColor?: PlayerColor) => {
    const activeColor = overrideColor ?? visualActiveColor ?? getActiveColor(state);
    const activePlayer = state.players[activeColor];
    const needed = getTokensNeededToWin(state.config.mode);

    for (const color of ALL_COLORS) {
      const card = dom.playerCards[color];
      const isActiveSeat = state.turnOrder.includes(color);
      const isTurn = isActiveSeat && color === activeColor && state.phase !== 'game_over' && matchActive;
      card.dataset.active = String(isTurn);
      card.dataset.inactive = String(!isActiveSeat);

      const p = state.players[color];
      (card.querySelector('[data-slot="name"]') as HTMLElement).textContent = p.name;
      const roleEl = card.querySelector('[data-slot="role"]') as HTMLElement;
      if (inOnlineMatch) {
        const lobbySeat = onlineClient.lobby?.seats.find((s) => s.color === color);
        if (p.controller === 'cpu') {
          roleEl.innerHTML = `${ICONS.cpu}<span>CPU Bot</span>`;
        } else if (color === onlineClient.assignedColor) {
          roleEl.innerHTML = `${ICONS.user}<span>You (Online)</span>`;
        } else if (lobbySeat && !lobbySeat.connected) {
          roleEl.innerHTML = `${ICONS.user}<span style="color:#b42318;">Offline</span>`;
        } else {
          roleEl.innerHTML = `${ICONS.globe}<span>Online</span>`;
        }
      } else {
        roleEl.innerHTML =
          p.controller === 'cpu'
            ? `${ICONS.cpu}<span>CPU · ${p.difficulty[0].toUpperCase()}${p.difficulty.slice(1)}</span>`
            : `${ICONS.user}<span>Human</span>`;
      }

      const finished = getFinishedTokenCount(p);
      (card.querySelector('[data-slot="home"]') as HTMLElement).textContent = `${finished}/${needed}`;

      const dotsWrap = card.querySelector('[data-slot="dots"]') as HTMLElement;
      const dots = dotsWrap.querySelectorAll('.token-dot');
      p.tokens.forEach((t, idx) => {
        const dot = dots[idx];
        if (!dot) return;
        dot.classList.toggle('is-home', t.progress === FINISH_PROGRESS);
        dot.classList.toggle('is-out', t.progress >= 0 && t.progress < FINISH_PROGRESS);
      });

      const cutsEl = card.querySelector('[data-slot="cuts"]') as HTMLElement;
      cutsEl.textContent = `${p.stats.captures} ${p.stats.captures === 1 ? 'cut' : 'cuts'}`;
    }

    // Bottom dice dock
    dom.turnDot.style.background = COLOR_PALETTE[activeColor].primary;
    dom.turnLabel.textContent = activePlayer.name;

    if (state.consecutiveSixes > 0 && state.phase !== 'game_over' && colorEquals(activeColor, getActiveColor(state))) {
      dom.turnBadge.hidden = false;
      dom.turnBadge.textContent = `${state.consecutiveSixes}× Six`;
      dom.turnBadge.classList.toggle('is-warn', state.consecutiveSixes >= 2);
    } else if (state.config.mode === 'quick') {
      dom.turnBadge.hidden = false;
      dom.turnBadge.textContent = 'Quick';
      dom.turnBadge.classList.remove('is-warn');
    } else {
      dom.turnBadge.hidden = true;
    }

    const canHumanRoll =
      matchActive &&
      !isBusy &&
      !awaitingServerAction &&
      !isOverlayOpen() &&
      state.phase === 'awaiting_roll' &&
      canLocalControlColor(state, getActiveColor(state));

    dom.rollBtn.disabled = !canHumanRoll;
    dom.diceTrayBtn.disabled = !canHumanRoll;
    diceTray.setTheme(activeColor, canHumanRoll);

    if (overrideStatus) {
      dom.statusText.textContent = overrideStatus;
    } else if (state.phase === 'game_over') {
      dom.statusText.textContent = `${state.players[state.winner!].name} won the match!`;
    } else if (!matchActive) {
      dom.statusText.textContent = 'Configure players to begin';
    } else if (state.phase === 'awaiting_roll') {
      const isNarrow = window.innerWidth <= 920;
      const myTurn = canLocalControlColor(state, getActiveColor(state));
      if (inOnlineMatch && !myTurn) {
        dom.statusText.textContent = `Waiting for ${activePlayer.name}…`;
      } else if (activePlayer.controller === 'cpu') {
        dom.statusText.textContent = 'Thinking…';
      } else {
        dom.statusText.textContent = isNarrow
          ? 'Tap dice or Roll'
          : 'Tap dice tray or press Space to roll';
      }
    } else if (state.phase === 'awaiting_move') {
      const legalCount = getLegalMoves(state).length;
      const myTurn = canLocalControlColor(state, getActiveColor(state));
      dom.statusText.textContent =
        !myTurn || activePlayer.controller === 'cpu'
          ? `Rolled ${state.currentRoll ?? visualRoll ?? ''} — choosing pawn`
          : `Rolled ${state.currentRoll} — pick ${legalCount === 1 ? 'your glowing pawn' : `a glowing pawn (${legalCount})`}`;
    }
  };

  const colorEquals = (a: PlayerColor, b: PlayerColor): boolean => a === b;

  const armTurnTimerIfNeeded = () => {
    stopTurnTimer();
    const state = getCurrentState();
    const limit = state.config.turnTimerSeconds;
    if (!matchActive || isBusy || isOverlayOpen() || state.phase === 'game_over' || limit === 0) {
      return;
    }
    const activeColor = getActiveColor(state);
    if (!canLocalControlColor(state, activeColor)) return;
    turnDeadlineMs = Date.now() + limit * 1000;
    lastTimerBeepSec = -1;
    dom.timerPill.hidden = false;
    dom.timerPill.textContent = `${limit}s`;
    const card = dom.playerCards[activeColor];
    const track = card.querySelector('[data-slot="timer-track"]') as HTMLElement;
    const fill = card.querySelector('[data-slot="timer-fill"]') as HTMLElement;
    track.classList.add('is-visible');
    fill.style.transform = 'scaleX(1)';
    fill.classList.remove('is-urgent');
  };

  // Timer tick loop
  timerIntervalId = window.setInterval(() => {
    if (turnDeadlineMs === null) return;
    const state = getCurrentState();
    const limit = state.config.turnTimerSeconds;
    if (limit === 0 || isOverlayOpen() || isBusy || !matchActive || state.phase === 'game_over') {
      stopTurnTimer();
      return;
    }
    const remainMs = Math.max(0, turnDeadlineMs - Date.now());
    const remainSec = Math.ceil(remainMs / 1000);
    const ratio = remainMs / (limit * 1000);
    const activeColor = getActiveColor(state);
    const urgent = remainSec <= 5;

    dom.timerPill.textContent = `${remainSec}s`;
    dom.timerPill.classList.toggle('is-urgent', urgent);
    const card = dom.playerCards[activeColor];
    const fill = card.querySelector('[data-slot="timer-fill"]') as HTMLElement;
    fill.style.transform = `scaleX(${ratio.toFixed(3)})`;
    fill.classList.toggle('is-urgent', urgent);

    if (urgent && remainSec > 0 && remainSec !== lastTimerBeepSec) {
      lastTimerBeepSec = remainSec;
      audio.playTimerTick(remainSec <= 2);
    }

    if (remainMs <= 0) {
      stopTurnTimer();
      if (inOnlineMatch) {
        // Server enforces authoritative timeout move automatically after grace period
        return;
      }
      showToast('Time up — auto-played turn', 1500);
      void executeTimeoutMove(activeColor);
    }
  }, 180);

  const scheduleNextTurnDriver = () => {
    clearScheduledCpu();
    const state = getCurrentState();
    if (!matchActive || isBusy || isOverlayOpen() || state.phase === 'game_over') {
      stopTurnTimer();
      return;
    }
    if (inOnlineMatch) {
      armTurnTimerIfNeeded();
      return;
    }
    const activeColor = getActiveColor(state);
    const player = state.players[activeColor];
    const epoch = matchEpoch;

    if (player.controller === 'cpu' && transport.mode === 'local') {
      stopTurnTimer();
      const rawDelay = getCpuDelayMs(
        state.phase === 'awaiting_roll' ? 'roll' : 'move',
        player.difficulty,
        prefersReduced,
      );
      const waitMs = fastMode ? Math.max(110, Math.round(rawDelay * 0.42)) : rawDelay;
      cpuTimeoutId = window.setTimeout(() => {
        cpuTimeoutId = null;
        if (epoch !== matchEpoch || !matchActive || isOverlayOpen() || isBusy) return;
        const fresh = transport.getState();
        if (fresh.phase === 'awaiting_roll') {
          void performRoll(activeColor);
        } else if (fresh.phase === 'awaiting_move') {
          const choice = chooseCpuMove(fresh, player.difficulty);
          if (choice) void performMove(activeColor, choice.tokenId);
        }
      }, waitMs);
      return;
    }

    // Human single-option auto-move convenience toggle
    if (
      state.phase === 'awaiting_move' &&
      state.config.houseRules.autoMoveSingleOption &&
      canLocalControlColor(state, activeColor)
    ) {
      const legal = getLegalMoves(state);
      if (legal.length === 1) {
        stopTurnTimer();
        cpuTimeoutId = window.setTimeout(() => {
          cpuTimeoutId = null;
          if (epoch !== matchEpoch || isBusy || isOverlayOpen()) return;
          void performMove(activeColor, legal[0].tokenId);
        }, prefersReduced ? 180 : 380);
        return;
      }
    }

    armTurnTimerIfNeeded();
  };

  const executeTimeoutMove = async (actorColor: PlayerColor) => {
    if (isBusy) return;
    const state = transport.getState();
    if (state.phase === 'awaiting_roll') {
      await performRoll(actorColor);
    } else if (state.phase === 'awaiting_move') {
      const legal = getLegalMoves(state);
      if (legal.length > 0) {
        const best = chooseCpuMove(state, 'medium') ?? legal[0];
        await performMove(actorColor, best.tokenId);
      }
    }
  };

  const animateRollEvent = async (
    rolledColor: PlayerColor,
    rolledValue: number,
    forfeitedTripleSix: boolean,
    hasLegalMoves: boolean,
    nextState: GameState,
    epoch: number,
  ) => {
    audio.playDiceRattle();
    diceTray.setTheme(rolledColor, false);
    syncHud(nextState, `Rolling…`, rolledColor);

    await new Promise<void>((resolve) => {
      diceTray.rollTo(rolledValue, () => resolve());
    });
    if (epoch !== matchEpoch) return;

    visualRoll = rolledValue;

    if (forfeitedTripleSix) {
      audio.playTripleSixForfeit();
      const msg = `${nextState.players[rolledColor].name} rolled three 6s — Turn forfeited!`;
      showToast(msg, 1800);
      syncHud(nextState, msg, rolledColor);
      await delay(prefersReduced ? 450 : 1050);
      if (epoch !== matchEpoch) return;
    } else if (!hasLegalMoves) {
      const msg = `Rolled ${rolledValue} — No valid moves`;
      showToast(`${nextState.players[rolledColor].name}: ${msg}`, 1400);
      syncHud(nextState, msg, rolledColor);
      await delay(prefersReduced ? 360 : 860);
      if (epoch !== matchEpoch) return;
    } else if (rolledValue === 6) {
      audio.playSixRolled();
      showToast(`${nextState.players[rolledColor].name} rolled a 6!`, 1150);
    }
  };

  const performRoll = async (actorColor: PlayerColor) => {
    if (isBusy) return;
    const before = transport.getState();
    if (before.phase !== 'awaiting_roll' || getActiveColor(before) !== actorColor) return;

    isBusy = true;
    stopTurnTimer();
    const epoch = matchEpoch;
    scene.syncState(before, [], false);
    syncHud(before, 'Rolling…', actorColor);

    const result = await transport.dispatch({ type: 'ROLL_DICE', actorColor });
    if (epoch !== matchEpoch) {
      return;
    }
    if (!result.accepted) {
      isBusy = false;
      scheduleNextTurnDriver();
      return;
    }

    const rollEvt = result.events.find((e) => e.type === 'DICE_ROLLED');
    if (rollEvt) {
      await animateRollEvent(
        rollEvt.color,
        rollEvt.value,
        rollEvt.forfeitedTripleSix,
        rollEvt.hasLegalMoves,
        result.state,
        epoch,
      );
      if (epoch !== matchEpoch) {
        return;
      }
    }

    visualActiveColor = getActiveColor(result.state);
    const legal = result.state.phase === 'awaiting_move' ? getLegalMoves(result.state) : [];
    const showMovable =
      legal.length > 0 && canLocalControlColor(result.state, visualActiveColor);
    scene.syncState(result.state, showMovable ? legal : [], false);
    if (transport.mode === 'local' && result.state.phase !== 'game_over') {
      saveMatchSnapshot(transport.exportSnapshot());
    }
    options.onStateChange?.(result.state, result.events);

    isBusy = false;
    syncHud(result.state);
    scheduleNextTurnDriver();
  };

  const performMove = async (actorColor: PlayerColor, tokenId: string) => {
    if (isBusy) return;
    const before = transport.getState();
    if (before.phase !== 'awaiting_move' || getActiveColor(before) !== actorColor) return;

    isBusy = true;
    stopTurnTimer();
    clearScheduledCpu();
    const epoch = matchEpoch;

    // Immediately remove movable rings while token hops
    scene.syncState(before, [], false);

    const result = await transport.dispatch({ type: 'MOVE_TOKEN', actorColor, tokenId });
    if (epoch !== matchEpoch) {
      return;
    }
    if (!result.accepted) {
      isBusy = false;
      const legal = getLegalMoves(before);
      scene.syncState(before, canLocalControlColor(before, actorColor) ? legal : [], false);
      scheduleNextTurnDriver();
      return;
    }

    await scene.playEvents(result.events, result.state);
    if (epoch !== matchEpoch) {
      return;
    }

    const extraEvt = result.events.find((e) => e.type === 'EXTRA_TURN');
    if (result.events.some((e) => e.type === 'TOKEN_CAPTURED')) {
      showToast(`${result.state.players[actorColor].name} captured a pawn! Bonus roll`, 1500);
    } else if (extraEvt?.reason === 'home') {
      showToast(`${result.state.players[actorColor].name} reached home! Bonus roll`, 1500);
    } else if (extraEvt?.reason === 'six') {
      showToast(`${formatVerbPhrase(result.state.players[actorColor].name, 'gets', 'get')} a bonus roll!`, 1150);
    }

    visualActiveColor = getActiveColor(result.state);
    visualRoll = result.state.currentRoll;
    scene.syncState(result.state, [], false);
    options.onStateChange?.(result.state, result.events);

    if (result.state.phase === 'game_over') {
      clearSavedMatchSnapshot();
      matchesCompleted += 1;
      recordMatchResult(result.state);
      const completeEvt = buildMatchCompleteEvent(
        result.state,
        (Date.now() - matchStartedAtMs) / 1000,
      );
      if (completeEvt) emitHostEvent(completeEvt);

      audio.playVictory();
      isBusy = false;
      syncHud(result.state);
      await delay(prefersReduced ? 350 : 1050);
      if (epoch !== matchEpoch) return;
      openPodiumModal(result.state);
      return;
    }

    if (transport.mode === 'local') {
      saveMatchSnapshot(transport.exportSnapshot());
    }

    isBusy = false;
    syncHud(result.state);
    scheduleNextTurnDriver();
  };

  const handleHumanRoll = async () => {
    audio.unlock();
    const state = getCurrentState();
    if (!matchActive || isBusy || awaitingServerAction || isOverlayOpen() || state.phase !== 'awaiting_roll') return;
    const activeColor = getActiveColor(state);
    if (!canLocalControlColor(state, activeColor)) return;
    if (inOnlineMatch) {
      awaitingServerAction = true;
      stopTurnTimer();
      syncHud(state, 'Rolling…', activeColor);
      try {
        await onlineClient.sendAction({ type: 'ROLL_DICE', actorColor: activeColor }, state.sequence);
      } catch (err) {
        awaitingServerAction = false;
        showToast(err instanceof Error ? err.message : 'Connection error', 1800);
        syncHud(state);
      }
      return;
    }
    await performRoll(activeColor);
  };

  const handleHumanTokenPick = async (tokenId: string) => {
    audio.unlock();
    const state = getCurrentState();
    if (!matchActive || isBusy || awaitingServerAction || isOverlayOpen() || state.phase !== 'awaiting_move') return;
    const activeColor = getActiveColor(state);
    if (!canLocalControlColor(state, activeColor)) return;
    if (inOnlineMatch) {
      awaitingServerAction = true;
      stopTurnTimer();
      scene.syncState(state, [], false);
      try {
        await onlineClient.sendAction(
          { type: 'MOVE_TOKEN', actorColor: activeColor, tokenId },
          state.sequence,
        );
      } catch (err) {
        awaitingServerAction = false;
        showToast(err instanceof Error ? err.message : 'Connection error', 1800);
        syncHud(state);
      }
      return;
    }
    await performMove(activeColor, tokenId);
  };

  // Remote transport updates (for future MastiKhor WebSocket rooms)
  const unsubTransport = transport.subscribe((payload) => {
    if (transport.mode === 'local') return;
    visualActiveColor = getActiveColor(payload.state);
    scene.syncState(payload.state, getLegalMoves(payload.state), payload.events.length === 0);
    syncHud(payload.state);
    options.onStateChange?.(payload.state, payload.events);
  });

  // Render pre-match setup card dynamically inside setup overlay
  const renderSetupForm = () => {
    const tabsHtml = `
      <div class="online-tabs" role="tablist" aria-label="Game mode">
        <button type="button" class="online-tab" role="tab" data-setup-tab="local" aria-selected="${setupTab === 'local'}">
          ${ICONS.user}<span>Local &amp; CPU</span>
        </button>
        <button type="button" class="online-tab" role="tab" data-setup-tab="online" aria-selected="${setupTab === 'online'}">
          ${ICONS.globe}<span>Online Room</span>
        </button>
      </div>
    `;

    const bindTabs = () => {
      dom.setupFormMount.querySelectorAll('[data-setup-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          audio.unlock();
          audio.playUiClick();
          const next = (btn as HTMLElement).dataset.setupTab as 'local' | 'online';
          if (next === setupTab) return;
          setupTab = next;
          onlineErrorText = null;
          renderSetupForm();
        });
      });
    };

    if (setupTab === 'online') {
      const vm = {
        playerName: onlinePlayerName,
        joinCode: onlineJoinCode,
        wsUrl: onlineWsUrl,
        showServerConfig: onlineShowServerConfig,
        fillBots: onlineFillBots,
        draftConfig: onlineDraftConfig,
        errorText: onlineErrorText,
        busyText: onlineBusyText,
        reconnectSession:
          savedOnlineSession && !onlineClient.roomCode
            ? { roomCode: savedOnlineSession.roomCode, name: savedOnlineSession.name }
            : null,
        lobby: onlineClient.lobby,
        assignedColor: onlineClient.assignedColor,
        isHost: onlineClient.isHost,
      };

      dom.setupFormMount.innerHTML = `${tabsHtml}${renderOnlineTabMarkup(vm)}`;
      dom.setupFooterMount.innerHTML = renderOnlineFooterMarkup(vm);
      bindTabs();

      // Pre-lobby bindings
      dom.setupFormMount.querySelector('[data-online="name"]')?.addEventListener('input', (e) => {
        onlinePlayerName = (e.target as HTMLInputElement).value;
      });
      dom.setupFormMount.querySelector('[data-online="join-code"]')?.addEventListener('input', (e) => {
        const input = e.target as HTMLInputElement;
        input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
        onlineJoinCode = input.value;
      });
      dom.setupFormMount.querySelector('[data-online="ws-url"]')?.addEventListener('input', (e) => {
        onlineWsUrl = (e.target as HTMLInputElement).value.trim();
        onlineClient.setWsUrl(onlineWsUrl);
      });
      dom.setupFormMount.querySelector('[data-online="toggle-server"]')?.addEventListener('click', () => {
        onlineShowServerConfig = !onlineShowServerConfig;
        renderSetupForm();
      });
      dom.setupFormMount.querySelector('[data-online="fill-bots"]')?.addEventListener('change', (e) => {
        onlineFillBots = (e.target as HTMLInputElement).checked;
      });
      dom.setupFormMount.querySelectorAll('[data-online-players]').forEach((btn) => {
        btn.addEventListener('click', () => {
          onlineDraftConfig.playerCount = Number((btn as HTMLElement).dataset.onlinePlayers) as 2 | 3 | 4;
          renderSetupForm();
        });
      });
      dom.setupFormMount.querySelectorAll('[data-online-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          onlineDraftConfig.mode = (btn as HTMLElement).dataset.onlineMode as 'classic' | 'quick';
          renderSetupForm();
        });
      });
      dom.setupFormMount.querySelectorAll('[data-online-timer]').forEach((btn) => {
        btn.addEventListener('click', () => {
          onlineDraftConfig.turnTimerSeconds = Number((btn as HTMLElement).dataset.onlineTimer) as TurnTimerSeconds;
          renderSetupForm();
        });
      });

      const doJoin = async (code: string, token?: string) => {
        const cleanCode = code.trim().toUpperCase();
        if (!/^[A-Z0-9]{5}$/.test(cleanCode)) {
          onlineErrorText = 'Enter a valid 5-character room code.';
          renderSetupForm();
          return;
        }
        onlineErrorText = null;
        onlineBusyText = 'joining';
        renderSetupForm();
        try {
          onlineClient.setWsUrl(onlineWsUrl);
          const result = await onlineClient.joinRoom(cleanCode, onlinePlayerName.trim() || 'Player', token);
          onlineBusyText = null;
          if (result.state && result.state.phase !== 'game_over') {
            inOnlineMatch = true;
            matchActive = true;
            dom.setupOverlay.hidden = true;
            updateRoomPill();
            visualActiveColor = getActiveColor(result.state);
            const legal =
              result.state.phase === 'awaiting_move' && canLocalControlColor(result.state, visualActiveColor)
                ? getLegalMoves(result.state)
                : [];
            scene.syncState(result.state, legal, true);
            syncHud(result.state);
            showToast(`Reconnected to Room ${cleanCode}!`, 1400);
            armTurnTimerIfNeeded();
            return;
          }
          renderSetupForm();
        } catch (err) {
          onlineBusyText = null;
          onlineErrorText = err instanceof Error ? err.message : 'Unable to join room.';
          renderSetupForm();
        }
      };

      dom.setupFormMount.querySelector('[data-online="join"]')?.addEventListener('click', () => {
        audio.unlock();
        audio.playUiClick();
        void doJoin(onlineJoinCode);
      });
      dom.setupFormMount.querySelector('[data-online="reconnect"]')?.addEventListener('click', () => {
        audio.unlock();
        audio.playUiClick();
        const sess = loadRoomSession();
        if (!sess) return;
        onlineWsUrl = sess.wsUrl;
        onlinePlayerName = sess.name;
        void doJoin(sess.roomCode, sess.playerToken);
      });

      dom.setupFooterMount.querySelector('[data-online="create"]')?.addEventListener('click', async () => {
        audio.unlock();
        audio.playUiClick();
        onlineErrorText = null;
        onlineBusyText = 'creating';
        renderSetupForm();
        try {
          onlineClient.setWsUrl(onlineWsUrl);
          await onlineClient.createRoom({
            name: onlinePlayerName.trim() || 'Host',
            playerCount: onlineDraftConfig.playerCount,
            mode: onlineDraftConfig.mode,
            turnTimerSeconds: onlineDraftConfig.turnTimerSeconds,
            fillBots: onlineFillBots,
            houseRules: { ...onlineDraftConfig.houseRules },
          });
          onlineBusyText = null;
          renderSetupForm();
        } catch (err) {
          onlineBusyText = null;
          onlineErrorText = err instanceof Error ? err.message : 'Could not reach room server.';
          renderSetupForm();
        }
      });

      // Active lobby bindings
      dom.setupFormMount.querySelector('[data-online="copy-code"]')?.addEventListener('click', () => {
        if (onlineClient.roomCode) {
          copyTextSafe(onlineClient.roomCode, `Copied code ${onlineClient.roomCode}`);
        }
      });
      dom.setupFormMount.querySelector('[data-online="copy-link"]')?.addEventListener('click', () => {
        if (onlineClient.roomCode) {
          copyTextSafe(buildInviteLink(onlineClient.roomCode), 'Invite link copied!');
        }
      });
      dom.setupFormMount.querySelector('[data-online="lobby-fill-bots"]')?.addEventListener('change', (e) => {
        void onlineClient.updateLobby({ fillBots: (e.target as HTMLInputElement).checked });
      });
      dom.setupFooterMount.querySelector('[data-online="leave"]')?.addEventListener('click', async () => {
        audio.playUiClick();
        await onlineClient.leaveRoom();
        inOnlineMatch = false;
        onlineErrorText = null;
        onlineBusyText = null;
        updateRoomPill();
        renderSetupForm();
      });
      dom.setupFooterMount.querySelector('[data-online="start"]')?.addEventListener('click', async () => {
        audio.unlock();
        audio.playUiClick();
        onlineErrorText = null;
        onlineBusyText = 'starting';
        renderSetupForm();
        try {
          await onlineClient.startMatch();
          onlineBusyText = null;
        } catch (err) {
          onlineBusyText = null;
          onlineErrorText = err instanceof Error ? err.message : 'Could not start match.';
          renderSetupForm();
        }
      });
      return;
    }

    const activeSet = new Set(getDefaultActiveColors(draftConfig.playerCount));
    draftConfig.slots.forEach((slot) => {
      slot.active = activeSet.has(slot.color);
    });
    // Guarantee at least one seat is active
    const activeSlots = draftConfig.slots.filter((s) => s.active);
    const rules = draftConfig.houseRules;
    const savedRaw = transport.mode === 'local' && !matchActive ? loadSavedMatchSnapshot() : null;
    const lifetime = loadLifetimeStats();

    dom.setupFormMount.innerHTML = `
      ${tabsHtml}
      ${
        savedRaw
          ? `<button type="button" class="resume-banner" data-action="resume-saved">
              ${ICONS.play}<span>Resume Saved Match</span>
            </button>`
          : ''
      }
      ${
        lifetime.matchesPlayed > 0
          ? `<div class="lifetime-bar" aria-label="Your career stats">
              <span><strong>${lifetime.humanWins}</strong> wins</span>
              <span><strong>${lifetime.currentStreak}</strong> streak</span>
              <span>Best <strong>${lifetime.bestStreak}</strong></span>
              <span><strong>${lifetime.totalCaptures}</strong> cuts</span>
            </div>`
          : ''
      }
      <div class="form-section">
        <div class="form-label-row">
          <span class="form-label">Players</span>
          <span class="form-hint">${draftConfig.playerCount === 2 ? 'Opposite corners (Red vs Gold)' : draftConfig.playerCount === 3 ? 'Red, Green & Gold' : 'Full 4-corner board'}</span>
        </div>
        <div class="segmented" role="group" aria-label="Player count">
          ${([2, 3, 4] as const)
            .map(
              (count) => `
            <button type="button" class="seg-btn" data-set-players="${count}" aria-pressed="${draftConfig.playerCount === count}">
              ${count} Players
            </button>`,
            )
            .join('')}
        </div>
      </div>

      <div class="form-section">
        <div class="form-label-row">
          <span class="form-label">Match Length</span>
          <span class="form-hint">${draftConfig.mode === 'quick' ? 'Fast browser round' : 'Traditional rules'}</span>
        </div>
        <div class="segmented" role="group" aria-label="Match length">
          <button type="button" class="seg-btn" data-set-mode="classic" aria-pressed="${draftConfig.mode === 'classic'}">Classic (4 home)</button>
          <button type="button" class="seg-btn" data-set-mode="quick" aria-pressed="${draftConfig.mode === 'quick'}">Quick (2 home)</button>
        </div>
      </div>

      <div class="form-section">
        <div class="form-label-row">
          <span class="form-label">Seats</span>
          <span class="form-hint">Mix Human &amp; CPU</span>
        </div>
        <div class="seat-list">
          ${activeSlots
            .map(
              (slot) => `
            <div class="seat-row">
              <span class="seat-dot" style="background:${COLOR_PALETTE[slot.color].primary}"></span>
              <input
                type="text"
                maxlength="14"
                class="seat-name-input"
                data-seat-name="${slot.color}"
                value="${escapeHtml(slot.name)}"
                aria-label="${COLOR_PALETTE[slot.color].label} player name"
              />
              <button
                type="button"
                class="seat-toggle ${slot.controller === 'human' ? 'is-human' : ''}"
                data-seat-toggle="${slot.color}"
              >
                ${slot.controller === 'human' ? 'Human' : 'CPU'}
              </button>
              ${
                slot.controller === 'cpu'
                  ? `<select class="seat-diff" data-seat-diff="${slot.color}" aria-label="${COLOR_PALETTE[slot.color].label} bot difficulty">
                      <option value="easy" ${slot.difficulty === 'easy' ? 'selected' : ''}>Easy</option>
                      <option value="medium" ${slot.difficulty === 'medium' ? 'selected' : ''}>Medium</option>
                      <option value="hard" ${slot.difficulty === 'hard' ? 'selected' : ''}>Hard</option>
                    </select>`
                  : `<span style="width:68px; text-align:center; font-size:0.7rem; color:#8b809a; font-weight:600;">Local</span>`
              }
            </div>`,
            )
            .join('')}
        </div>
      </div>

      <div class="form-section">
        <div class="form-label-row">
          <span class="form-label">Turn Timer</span>
          <span class="form-hint">${draftConfig.turnTimerSeconds === 0 ? 'Relaxed pace' : `${draftConfig.turnTimerSeconds}s per turn`}</span>
        </div>
        <div class="segmented" role="group" aria-label="Turn timer">
          ${([0, 20, 30] as TurnTimerSeconds[])
            .map(
              (sec) => `
            <button type="button" class="seg-btn" data-set-timer="${sec}" aria-pressed="${draftConfig.turnTimerSeconds === sec}">
              ${sec === 0 ? 'Off' : `${sec}s`}
            </button>`,
            )
            .join('')}
        </div>
      </div>

      <div class="form-section">
        <button type="button" class="collapse-trigger" data-action="toggle-rules-collapse" aria-expanded="${houseRulesExpanded}">
          <span>House Rules</span>
          ${ICONS.chevronDown}
        </button>
        <div class="house-rules-body" ${houseRulesExpanded ? '' : 'hidden'}>
          <label class="rule-check">
            <span>Roll 6 to exit yard</span>
            <input type="checkbox" data-rule="requireSixToStart" ${rules.requireSixToStart ? 'checked' : ''} />
          </label>
          <label class="rule-check">
            <span>Extra turn on 6, capture, or home</span>
            <input type="checkbox" data-rule="extraTurnOnSixCaptureFinish" ${rules.extraTurnOnSixCaptureFinish ? 'checked' : ''} />
          </label>
          <label class="rule-check">
            <span>Triple-6 forfeits turn</span>
            <input type="checkbox" data-rule="tripleSixForfeits" ${rules.tripleSixForfeits ? 'checked' : ''} />
          </label>
          <label class="rule-check">
            <span>Same-color blockade (2 pawns wall)</span>
            <input type="checkbox" data-rule="sameColorBlockade" ${rules.sameColorBlockade ? 'checked' : ''} />
          </label>
          <label class="rule-check">
            <span>Exact roll to finish</span>
            <input type="checkbox" data-rule="exactRollToFinish" ${rules.exactRollToFinish ? 'checked' : ''} />
          </label>
          <label class="rule-check">
            <span>Auto-move when only 1 pawn can move</span>
            <input type="checkbox" data-rule="autoMoveSingleOption" ${rules.autoMoveSingleOption ? 'checked' : ''} />
          </label>
        </div>
      </div>`;

    // Render primary CTA into sticky modal footer so scrolling House Rules never hides it
    dom.setupFooterMount.innerHTML = `<button type="button" class="primary-cta" data-action="start-match" style="margin-top:0;">Play Match</button>`;

    dom.setupFormMount.querySelectorAll('[data-set-players]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.unlock();
        audio.playUiClick();
        const count = Number((btn as HTMLElement).dataset.setPlayers) as 2 | 3 | 4;
        draftConfig.playerCount = count;
        renderSetupForm();
      });
    });

    dom.setupFormMount.querySelectorAll('[data-set-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.unlock();
        audio.playUiClick();
        draftConfig.mode = (btn as HTMLElement).dataset.setMode as 'classic' | 'quick';
        renderSetupForm();
      });
    });

    dom.setupFormMount.querySelectorAll('[data-set-timer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.unlock();
        audio.playUiClick();
        draftConfig.turnTimerSeconds = Number((btn as HTMLElement).dataset.setTimer) as TurnTimerSeconds;
        renderSetupForm();
      });
    });

    dom.setupFormMount.querySelectorAll('[data-seat-name]').forEach((input) => {
      input.addEventListener('input', () => {
        const color = (input as HTMLInputElement).dataset.seatName as PlayerColor;
        const slot = draftConfig.slots.find((s) => s.color === color);
        if (slot) slot.name = (input as HTMLInputElement).value;
      });
    });

    dom.setupFormMount.querySelectorAll('[data-seat-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audio.unlock();
        audio.playUiClick();
        const color = (btn as HTMLElement).dataset.seatToggle as PlayerColor;
        const slot = draftConfig.slots.find((s) => s.color === color);
        if (!slot) return;
        slot.controller = slot.controller === 'human' ? 'cpu' : 'human';
        if (slot.controller === 'human' && slot.name.endsWith('Bot')) {
          slot.name = `Player ${ALL_COLORS.indexOf(color) + 1}`;
        }
        renderSetupForm();
      });
    });

    dom.setupFormMount.querySelectorAll('[data-seat-diff]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const color = (sel as HTMLSelectElement).dataset.seatDiff as PlayerColor;
        const slot = draftConfig.slots.find((s) => s.color === color);
        if (slot) slot.difficulty = (sel as HTMLSelectElement).value as Difficulty;
      });
    });

    dom.setupFormMount.querySelector('[data-action="toggle-rules-collapse"]')?.addEventListener('click', () => {
      audio.unlock();
      audio.playUiClick();
      houseRulesExpanded = !houseRulesExpanded;
      renderSetupForm();
    });

    // Bind Local/Online tabs when on Local view
    bindTabs();

    dom.setupFormMount.querySelectorAll('[data-rule]').forEach((checkbox) => {
      checkbox.addEventListener('change', () => {
        const key = (checkbox as HTMLInputElement).dataset.rule as keyof MatchConfig['houseRules'];
        draftConfig.houseRules[key] = (checkbox as HTMLInputElement).checked;
      });
    });

    dom.setupFormMount.querySelector('[data-action="resume-saved"]')?.addEventListener('click', () => {
      audio.unlock();
      audio.playUiClick();
      const raw = loadSavedMatchSnapshot();
      if (!raw || !transport.applySnapshot(raw)) {
        clearSavedMatchSnapshot();
        showToast('Saved match could not be restored.', 1600);
        renderSetupForm();
        return;
      }
      const restored = transport.getState();
      draftConfig = structuredClone(restored.config);
      matchEpoch += 1;
      clearScheduledCpu();
      stopTurnTimer();
      isBusy = false;
      matchActive = true;
      matchStartedAtMs = Date.now();
      visualActiveColor = getActiveColor(restored);
      visualRoll = restored.currentRoll;
      diceTray.setIdleFace(visualRoll ?? 6);
      dom.setupOverlay.hidden = true;
      dom.podiumOverlay.hidden = true;
      scene.syncState(
        restored,
        restored.phase === 'awaiting_move' && canLocalControlColor(restored, visualActiveColor)
          ? getLegalMoves(restored)
          : [],
        true,
      );
      syncHud(restored);
      showToast('Match resumed!', 1300);
      scheduleNextTurnDriver();
    });

    dom.setupFooterMount.querySelector('[data-action="start-match"]')?.addEventListener('click', () => {
      audio.unlock();
      audio.playUiClick();
      void startConfiguredMatch();
    });
  };

  const formatVerbPhrase = (name: string, singularVerb: string, pluralVerb: string): string => {
    const trimmed = name.trim() || 'Player';
    return trimmed.toLowerCase() === 'you'
      ? `${trimmed} ${pluralVerb}`
      : `${trimmed} ${singularVerb}`;
  };

  const startConfiguredMatch = async () => {
    matchEpoch += 1;
    clearScheduledCpu();
    stopTurnTimer();
    isBusy = false;

    const cleanConfig = structuredClone(draftConfig);
    cleanConfig.seed = Math.floor(Math.random() * 0x7fffffff) + 1;

    const res = await transport.dispatch({ type: 'SET_CONFIG', config: cleanConfig });
    if (!res.accepted) return;

    dom.setupOverlay.hidden = true;
    dom.podiumOverlay.hidden = true;
    matchActive = true;
    matchStartedAtMs = Date.now();
    visualActiveColor = getActiveColor(res.state);
    visualRoll = null;
    diceTray.setIdleFace(6);
    scene.syncState(res.state, [], true);
    if (transport.mode === 'local') saveMatchSnapshot(transport.exportSnapshot());
    emitHostEvent({
      type: 'mastikhor:ludo:match_start',
      mode: res.state.config.mode,
      playerCount: res.state.turnOrder.length,
      humanCount: res.state.turnOrder.filter((c) => res.state.players[c].controller === 'human').length,
    });
    syncHud(res.state);
    showToast(`${formatVerbPhrase(res.state.players[visualActiveColor].name, 'rolls', 'roll')} first!`, 1400);
    scheduleNextTurnDriver();
  };

  const restartSameMatch = async () => {
    matchEpoch += 1;
    clearScheduledCpu();
    stopTurnTimer();
    isBusy = false;

    const res = await transport.dispatch({ type: 'REMATCH' });
    if (!res.accepted) return;

    dom.podiumOverlay.hidden = true;
    dom.rulesOverlay.hidden = true;
    dom.setupOverlay.hidden = true;
    matchActive = true;
    matchStartedAtMs = Date.now();
    visualActiveColor = getActiveColor(res.state);
    visualRoll = null;
    diceTray.setIdleFace(6);
    scene.syncState(res.state, [], true);
    if (transport.mode === 'local') saveMatchSnapshot(transport.exportSnapshot());
    emitHostEvent({
      type: 'mastikhor:ludo:match_start',
      mode: res.state.config.mode,
      playerCount: res.state.turnOrder.length,
      humanCount: res.state.turnOrder.filter((c) => res.state.players[c].controller === 'human').length,
    });
    syncHud(res.state);
    showToast('Fresh match started!', 1200);
    scheduleNextTurnDriver();
  };

  const openPodiumModal = (state: GameState) => {
    const winner = state.players[state.winner!];
    const needed = getTokensNeededToWin(state.config.mode);
    const lifetime = loadLifetimeStats();
    const headline =
      winner.name.trim().toLowerCase() === 'you'
        ? 'You are the Winner!'
        : `${escapeHtml(winner.name)} is the Winner!`;

    lastShareText = `${winner.name} won Royal Ludo on MastiKhor (${winner.stats.captures} cuts, ${winner.stats.sixesRolled} sixes)! Can you beat that?`;

    dom.podiumBody.innerHTML = `
      <div class="podium-banner">
        ${ICONS.crown}
        <span>${headline}</span>
      </div>
      ${
        lifetime.matchesPlayed > 0
          ? `<div class="lifetime-bar" style="margin-bottom:12px;">
              <span><strong>${lifetime.humanWins}</strong> wins</span>
              <span><strong>${lifetime.currentStreak}</strong> streak</span>
              <span>Best <strong>${lifetime.bestStreak}</strong></span>
              <span><strong>${lifetime.matchesPlayed}</strong> played</span>
            </div>`
          : ''
      }
      <div class="standings-table">
        ${state.rankings
          .map((color, idx) => {
            const p = state.players[color];
            const home = getFinishedTokenCount(p);
            const progTotal = p.tokens.reduce((acc, t) => acc + (t.progress === YARD_PROGRESS ? 0 : t.progress + 1), 0);
            return `
              <div class="standing-row ${idx === 0 ? 'is-first' : ''}">
                <div class="rank-badge">${idx + 1}</div>
                <span class="seat-dot" style="width:14px;height:14px;background:${COLOR_PALETTE[color].primary}"></span>
                <div>
                  <div class="standing-name">${escapeHtml(p.name)}</div>
                  <div class="standing-sub">${home}/${needed} home · ${p.stats.turnsTaken} turns · ${progTotal} pts</div>
                </div>
                <div class="standing-stats">
                  <span>${p.stats.captures} cuts</span>
                  <span>${p.stats.sixesRolled} sixes</span>
                  <span>${p.stats.distanceTraveled} tiles</span>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
    dom.podiumOverlay.hidden = false;
    stopTurnTimer();
  };

  // Wire buttons
  dom.rollBtn.addEventListener('click', () => {
    void handleHumanRoll();
  });
  dom.diceTrayBtn.addEventListener('click', () => {
    void handleHumanRoll();
  });

  dom.muteBtn.addEventListener('click', () => {
    audio.toggleMute();
    updateMuteButton();
  });

  dom.speedBtn.addEventListener('click', () => {
    audio.unlock();
    audio.playUiClick();
    fastMode = !fastMode;
    saveFastMode(fastMode);
    updateSpeedButton();
    showToast(fastMode ? 'Fast CPU speed (2×)' : 'Normal speed (1×)', 1000);
  });

  dom.rulesBtn.addEventListener('click', () => {
    audio.unlock();
    audio.playUiClick();
    stopTurnTimer();
    dom.rulesOverlay.hidden = false;
  });

  dom.rulesCloseBtn.addEventListener('click', () => {
    audio.playUiClick();
    dom.rulesOverlay.hidden = true;
    scheduleNextTurnDriver();
  });

  dom.rulesOverlay.addEventListener('click', (e) => {
    if (e.target === dom.rulesOverlay) {
      dom.rulesOverlay.hidden = true;
      scheduleNextTurnDriver();
    }
  });

  dom.setupBtn.addEventListener('click', () => {
    audio.unlock();
    audio.playUiClick();
    clearScheduledCpu();
    stopTurnTimer();
    renderSetupForm();
    dom.setupCloseBtn.hidden = !matchActive || getCurrentState().phase === 'game_over';
    dom.podiumOverlay.hidden = true;
    dom.rulesOverlay.hidden = true;
    dom.setupOverlay.hidden = false;
  });

  dom.roomPill.addEventListener('click', () => {
    audio.unlock();
    audio.playUiClick();
    if (onlineClient.roomCode) {
      copyTextSafe(buildInviteLink(onlineClient.roomCode), `Copied invite link (${onlineClient.roomCode})`);
    }
  });

  dom.setupCloseBtn.addEventListener('click', () => {
    audio.playUiClick();
    dom.setupOverlay.hidden = true;
    scheduleNextTurnDriver();
  });

  dom.rematchBtn.addEventListener('click', () => {
    audio.unlock();
    audio.playUiClick();
    if (inOnlineMatch) {
      void onlineClient.requestRematch();
      showToast('Starting fresh online round…', 1300);
      return;
    }
    void restartSameMatch();
  });

  dom.podiumRematchBtn.addEventListener('click', () => {
    audio.unlock();
    audio.playUiClick();
    emitHostEvent({
      type: 'mastikhor:ludo:ad_break_ready',
      reason: 'rematch',
      matchesCompleted,
    });
    if (inOnlineMatch) {
      void onlineClient.requestRematch();
      showToast('Starting rematch for everyone…', 1300);
      return;
    }
    void restartSameMatch();
  });

  dom.podiumShareBtn.addEventListener('click', () => {
    audio.unlock();
    audio.playUiClick();
    const text = lastShareText || 'Come play Royal Ludo on MastiKhor!';
    emitHostEvent({
      type: 'mastikhor:ludo:share',
      text,
      url: MASTIKHOR_LUDO_SHARE_URL,
    });
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      void navigator.share({ title: 'Royal Ludo — MastiKhor', text, url: MASTIKHOR_LUDO_SHARE_URL }).catch(() => {});
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard
        .writeText(`${text} ${MASTIKHOR_LUDO_SHARE_URL}`)
        .then(() => showToast('Challenge link copied!', 1600))
        .catch(() => showToast('Share link ready!', 1400));
    } else {
      showToast('Challenge link ready!', 1400);
    }
  });

  dom.podiumSetupBtn.addEventListener('click', async () => {
    audio.unlock();
    audio.playUiClick();
    emitHostEvent({
      type: 'mastikhor:ludo:ad_break_ready',
      reason: 'new_setup',
      matchesCompleted,
    });
    if (inOnlineMatch) {
      await onlineClient.leaveRoom();
      inOnlineMatch = false;
      matchActive = false;
      clearRoomSession();
      updateRoomPill();
    }
    dom.podiumOverlay.hidden = true;
    dom.setupCloseBtn.hidden = true;
    renderSetupForm();
    dom.setupOverlay.hidden = false;
  });

  dom.fullscreenBtn.addEventListener('click', () => {
    audio.unlock();
    audio.playUiClick();
    if (!document.fullscreenElement) {
      void dom.shell.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  });

  // Keyboard accessibility: Space/Enter roll, 1-4 move glowing token, M mute, Esc close rules
  const handleKeydown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
      return;
    }
    if (e.key === 'm' || e.key === 'M') {
      audio.toggleMute();
      updateMuteButton();
      return;
    }
    if (e.key === 'Escape' && !dom.rulesOverlay.hidden) {
      dom.rulesOverlay.hidden = true;
      scheduleNextTurnDriver();
      return;
    }
    if (isOverlayOpen() || !matchActive || isBusy) return;

    const state = getCurrentState();
    const activeColor = getActiveColor(state);
    if (!canLocalControlColor(state, activeColor)) return;

    if (e.key === ' ' || e.key === 'Enter') {
      if (state.phase === 'awaiting_roll') {
        e.preventDefault();
        void handleHumanRoll();
      }
      return;
    }
    if (state.phase === 'awaiting_move' && ['1', '2', '3', '4'].includes(e.key)) {
      const idx = Number(e.key) - 1;
      const legal = getLegalMoves(state);
      if (legal[idx]) {
        e.preventDefault();
        void handleHumanTokenPick(legal[idx].tokenId);
      }
    }
  };
  window.addEventListener('keydown', handleKeydown);

  // Initial draw
  const initialState = transport.getState();
  scene.syncState(initialState, [], true);
  renderSetupForm();

  let splashHandle: SplashHandle | null = null;
  if (options.skipSetup) {
    dom.setupOverlay.hidden = true;
    scheduleNextTurnDriver();
  } else if (!inviteCode) {
    dom.setupOverlay.hidden = true;
    splashHandle = mountSplashScreen(root, {
      reducedMotion: prefersReduced,
      onDismiss: () => {
        splashHandle = null;
        if (!matchActive && !inOnlineMatch) {
          dom.setupOverlay.hidden = false;
        }
      },
    });
  }

  syncHud(initialState);
  emitHostEvent({ type: 'mastikhor:ludo:ready', version: '1.0.0' });

  return {
    getTransport: () => transport,
    exportSnapshot: () => transport.exportSnapshot(),
    dispose: () => {
      matchEpoch += 1;
      clearScheduledCpu();
      stopTurnTimer();
      splashHandle?.dispose();
      splashHandle = null;
      if (timerIntervalId !== null) window.clearInterval(timerIntervalId);
      if (toastTimeoutId !== null) window.clearTimeout(toastTimeoutId);
      window.removeEventListener('keydown', handleKeydown);
      window.removeEventListener('resize', handleResponsiveDiceSize);
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
      unsubTransport();
      onlineClient.disconnect();
      diceTray.dispose();
      scene.dispose();
      audio.dispose();
      if (!options.transport) transport.dispose();
    },
  };
}
