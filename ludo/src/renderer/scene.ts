import {
  ALL_COLORS,
  COLOR_PALETTE,
  FINISH_CENTERS,
  FINISH_PROGRESS,
  GRID_SIZE,
  YARD_BOUNDS,
  YARD_PROGRESS,
  getTokenGridCenter,
  progressToTrackIndex,
} from '../engine/board.ts';
import type { GameEvent, GameState, LegalMove, PlayerColor, TokenState } from '../engine/types.ts';
import {
  buildStaticBoardCanvas,
  computeBoardMetrics,
  type BoardMetrics,
} from './boardRenderer.ts';
import { ParticleSystem } from './particles.ts';
import { drawPawn } from './pawnRenderer.ts';

export interface SceneCallbacks {
  onTokenClick: (tokenId: string) => void;
  onStepSound: (homeLaneStep: number | null, exitedYard: boolean) => void;
  onSafeSound: () => void;
  onCaptureImpact: () => void;
  onHomeSound: () => void;
}

interface HopAnimSegment {
  fromCol: number;
  fromRow: number;
  toCol: number;
  toRow: number;
  duration: number;
  peakLift: number;
  inHomeStretch: boolean;
  homeStepIndex: number | null;
  exitedYard: boolean;
  toProgress: number;
  landedOnSafe: boolean;
  reachedHome: boolean;
}

interface ActiveTokenAnim {
  tokenId: string;
  color: PlayerColor;
  kind: 'hop' | 'capture_fly';
  segments: HopAnimSegment[];
  segIndex: number;
  segElapsed: number;
  // For capture_fly
  delay: number;
  fromCol: number;
  fromRow: number;
  toCol: number;
  toRow: number;
  duration: number;
  rotSpeed: number;
  resolved: boolean;
}

interface FloatingCallout {
  text: string;
  color: string;
  x: number;
  y: number;
  life: number;
  maxLife: number;
}

interface RenderedTokenEntry {
  token: TokenState;
  x: number;
  y: number;
  radius: number;
  lift: number;
  squash: number;
  rotation: number;
  isMovable: boolean;
  isHovered: boolean;
  isDimmed: boolean;
  isFinished: boolean;
  badgeText?: string;
  keyHint?: string;
  sortY: number;
}

const FAN_OFFSETS: Record<number, readonly [number, number][]> = {
  1: [[0, 0]],
  2: [
    [-0.2, -0.06],
    [0.2, 0.08],
  ],
  3: [
    [0, -0.22],
    [-0.22, 0.14],
    [0.22, 0.14],
  ],
  4: [
    [-0.2, -0.18],
    [0.2, -0.18],
    [-0.2, 0.18],
    [0.2, 0.18],
  ],
};

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export class LudoBoardScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly callbacks: SceneCallbacks;
  private readonly particles = new ParticleSystem();

  private staticBoard: HTMLCanvasElement | null = null;
  private metrics: BoardMetrics = computeBoardMetrics(600, 600, 1);
  private widthCss = 600;
  private heightCss = 600;

  private state: GameState | null = null;
  private displayPositions = new Map<string, number>(); // tokenId -> visual progress while animating
  private legalMoves: LegalMove[] = [];
  private movableIds = new Set<string>();
  private keyHints = new Map<string, string>();
  private hoveredTokenId: string | null = null;
  private reducedMotion = false;

  private activeAnims: ActiveTokenAnim[] = [];
  private pendingCaptureResolvers: (() => void)[] = [];
  private callouts: FloatingCallout[] = [];
  private hitstopTimer = 0;
  private shakeTimer = 0;
  private shakeIntensity = 0;
  private pulseTime = 0;
  private lastTs = 0;
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor(canvas: HTMLCanvasElement, callbacks: SceneCallbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.callbacks = callbacks;

    this.bindPointerEvents();
    this.observeResize();
    this.resizeNow();
    this.startLoop();
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  syncState(state: GameState, legalMoves: LegalMove[], snapPositions = false): void {
    this.state = state;
    this.legalMoves = legalMoves;
    this.movableIds = new Set(legalMoves.map((m) => m.tokenId));
    this.keyHints.clear();
    legalMoves.slice(0, 4).forEach((m, idx) => {
      this.keyHints.set(m.tokenId, String(idx + 1));
    });

    if (snapPositions) {
      this.activeAnims = [];
      this.callouts = [];
      this.particles.clear();
      this.displayPositions.clear();
      for (const color of ALL_COLORS) {
        for (const t of state.players[color].tokens) {
          this.displayPositions.set(t.id, t.progress);
        }
      }
      return;
    }

    // Ensure every token has a visual position entry
    for (const color of ALL_COLORS) {
      for (const t of state.players[color].tokens) {
        if (!this.displayPositions.has(t.id)) {
          this.displayPositions.set(t.id, t.progress);
        }
      }
    }
  }

  /**
   * Plays token movement, capture hitstop/tumble, home entry burst, and confetti.
   * Resolves once the critical token animations settle so the next turn/CPU starts cleanly.
   */
  playEvents(events: GameEvent[], stateAfter: GameState): Promise<void> {
    const moveEvent = events.find((e) => e.type === 'TOKEN_MOVED');
    const captureEvents = events.filter((e) => e.type === 'TOKEN_CAPTURED');
    const gameOver = events.find((e) => e.type === 'GAME_OVER');

    if (gameOver) {
      const paletteColors = stateAfter.turnOrder.map((c) => COLOR_PALETTE[c].primary);
      this.particles.spawnVictoryConfetti(
        this.widthCss,
        this.heightCss,
        [...paletteColors, '#f5c642', '#fff7dc'],
        this.reducedMotion,
      );
      const winnerName = stateAfter.players[gameOver.winner].name;
      this.callouts.push({
        text: `${winnerName.toUpperCase()} WINS!`,
        color: COLOR_PALETTE[gameOver.winner].deep,
        x: this.metrics.boardX + this.metrics.boardSize / 2,
        y: this.metrics.boardY + this.metrics.boardSize * 0.44,
        life: 0,
        maxLife: 1.5,
      });
    }

    if (!moveEvent) {
      this.syncState(stateAfter, [], false);
      return Promise.resolve();
    }

    const color = moveEvent.color;
    const tokenIndex = Number(moveEvent.tokenId.split('-')[1]) as 0 | 1 | 2 | 3;
    const startPt = getTokenGridCenter(color, tokenIndex, moveEvent.fromProgress);
    const segments: HopAnimSegment[] = [];
    let prevCol = startPt.col;
    let prevRow = startPt.row;

    const hopDuration = this.reducedMotion ? 0.085 : moveEvent.exitedYard ? 0.24 : 0.165;
    moveEvent.path.forEach((step, idx) => {
      const pt = getTokenGridCenter(color, tokenIndex, step.progress);
      const isFinalStep = idx === moveEvent.path.length - 1;
      const inHome = step.progress >= 51 && step.progress <= 56;
      const homeStepIdx = inHome ? step.progress - 51 : null;
      segments.push({
        fromCol: prevCol,
        fromRow: prevRow,
        toCol: pt.col,
        toRow: pt.row,
        duration: hopDuration,
        peakLift: moveEvent.exitedYard ? 1.45 : step.progress === FINISH_PROGRESS ? 1.3 : 1.05,
        inHomeStretch: inHome,
        homeStepIndex: homeStepIdx,
        exitedYard: moveEvent.exitedYard && idx === 0,
        toProgress: step.progress,
        landedOnSafe: isFinalStep && moveEvent.landedOnSafe && !moveEvent.exitedYard,
        reachedHome: isFinalStep && moveEvent.reachedHome,
      });
      prevCol = pt.col;
      prevRow = pt.row;
    });

    // Clear any stale animation on this token
    this.activeAnims = this.activeAnims.filter((a) => a.tokenId !== moveEvent.tokenId);

    // Keep captured victims visually at their pre-capture spot until attacker lands!
    for (const cap of captureEvents) {
      this.displayPositions.set(cap.victimTokenId, cap.victimFromProgress);
    }

    return new Promise((resolve) => {
      const anim: ActiveTokenAnim = {
        tokenId: moveEvent.tokenId,
        color,
        kind: 'hop',
        segments,
        segIndex: 0,
        segElapsed: 0,
        delay: 0,
        fromCol: startPt.col,
        fromRow: startPt.row,
        toCol: prevCol,
        toRow: prevRow,
        duration: 0,
        rotSpeed: 0,
        resolved: false,
      };
      this.activeAnims.push(anim);

      const finishTurn = () => {
        if (captureEvents.length > 0) {
          // Brief hitstop + micro board shake + launch victim(s) home
          this.hitstopTimer = this.reducedMotion ? 0 : 0.095;
          this.shakeTimer = this.reducedMotion ? 0 : 0.24;
          this.shakeIntensity = this.reducedMotion ? 0 : Math.max(4, this.metrics.cellSize * 0.14);
          this.callbacks.onCaptureImpact();

          const impactGrid = getTokenGridCenter(color, tokenIndex, moveEvent.toProgress);
          const ix = this.gridToX(impactGrid.col);
          const iy = this.gridToY(impactGrid.row);

          let remainingCaptures = captureEvents.length;
          captureEvents.forEach((cap, idx) => {
            const victimIdx = Number(cap.victimTokenId.split('-')[1]) as 0 | 1 | 2 | 3;
            const victimStart = getTokenGridCenter(cap.victimColor, victimIdx, cap.victimFromProgress);
            const victimWell = getTokenGridCenter(cap.victimColor, victimIdx, YARD_PROGRESS);

            this.particles.spawnCaptureBurst(
              ix,
              iy,
              COLOR_PALETTE[cap.attackerColor].primary,
              COLOR_PALETTE[cap.victimColor].primary,
              this.metrics.cellSize / 42,
              this.reducedMotion,
            );
            if (idx === 0) {
              this.spawnCallout('CUT!', COLOR_PALETTE[cap.attackerColor].deep, ix, iy - this.metrics.cellSize * 0.55);
            }

            this.activeAnims.push({
              tokenId: cap.victimTokenId,
              color: cap.victimColor,
              kind: 'capture_fly',
              segments: [],
              segIndex: 0,
              segElapsed: 0,
              delay: this.reducedMotion ? 0 : 0.09,
              fromCol: victimStart.col,
              fromRow: victimStart.row,
              toCol: victimWell.col,
              toRow: victimWell.row,
              duration: this.reducedMotion ? 0.2 : 0.48,
              rotSpeed: (idx % 2 === 0 ? 1 : -1) * Math.PI * 5,
              resolved: false,
            });
          });

          const checkCapDone = () => {
            remainingCaptures -= 1;
            if (remainingCaptures <= 0) resolve();
          };
          for (let i = 0; i < captureEvents.length; i += 1) {
            this.pendingCaptureResolvers.push(checkCapDone);
          }
          // Fallback timeout in case reduced motion or tab blur short-circuits
          window.setTimeout(() => {
            if (remainingCaptures > 0) {
              remainingCaptures = 0;
              resolve();
            }
          }, this.reducedMotion ? 320 : 820);
          return;
        }

        resolve();
      };

      // Attach resolver marker on segment end
      (anim as ActiveTokenAnim & { onDone?: () => void }).onDone = finishTurn;
    });
  }

  private spawnCallout(text: string, color: string, x: number, y: number): void {
    this.callouts.push({
      text,
      color,
      x,
      y,
      life: 0,
      maxLife: 0.85,
    });
  }

  private gridToX(col: number): number {
    return this.metrics.boardX + col * this.metrics.cellSize;
  }

  private gridToY(row: number): number {
    return this.metrics.boardY + row * this.metrics.cellSize;
  }

  private resizeNow(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(260, Math.floor(rect.width));
    const h = Math.max(260, Math.floor(rect.height));
    const dpr = Math.max(1, Math.min(2.5, window.devicePixelRatio || 1));

    if (w === this.widthCss && h === this.heightCss && dpr === this.metrics.dpr && this.staticBoard) {
      return;
    }

    this.widthCss = w;
    this.heightCss = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.metrics = computeBoardMetrics(w, h, dpr);
    this.staticBoard = buildStaticBoardCanvas(w, h, this.metrics);
  }

  private observeResize(): void {
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', () => this.resizeNow());
      return;
    }
    this.resizeObserver = new ResizeObserver(() => this.resizeNow());
    if (this.canvas.parentElement) {
      this.resizeObserver.observe(this.canvas.parentElement);
    }
  }

  private bindPointerEvents(): void {
    this.canvas.addEventListener('pointermove', (e) => {
      const { x, y } = this.pointerToCanvas(e);
      const hit = this.hitTestMovableToken(x, y);
      this.hoveredTokenId = hit;
      this.canvas.style.cursor = hit ? 'pointer' : 'default';
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.hoveredTokenId = null;
      this.canvas.style.cursor = 'default';
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const { x, y } = this.pointerToCanvas(e);
      const hit = this.hitTestMovableToken(x, y);
      if (hit) {
        this.callbacks.onTokenClick(hit);
      }
    });
  }

  private pointerToCanvas(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  private hitTestMovableToken(x: number, y: number): string | null {
    if (this.movableIds.size === 0 || this.activeAnims.length > 0) return null;
    const entries = this.computeRenderedTokens();
    const minHitRadius = Math.max(this.metrics.cellSize * 0.56, 22);

    let bestId: string | null = null;
    let bestDist = Infinity;

    for (const entry of entries) {
      if (!entry.isMovable) continue;
      // Offset hitbox slightly up to cover the lathe dome head naturally
      const centerY = entry.y - entry.radius * 0.35;
      const d = Math.hypot(x - entry.x, y - centerY);
      if (d <= Math.max(entry.radius * 1.48, minHitRadius) && d < bestDist) {
        bestDist = d;
        bestId = entry.token.id;
      }
    }
    return bestId;
  }

  private startLoop(): void {
    this.lastTs = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
      this.lastTs = now;
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(frame);
    };
    this.rafId = requestAnimationFrame(frame);
  }

  private update(dt: number): void {
    this.pulseTime += dt;

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    this.particles.update(dt);

    for (let i = this.callouts.length - 1; i >= 0; i -= 1) {
      const c = this.callouts[i];
      c.life += dt;
      c.y -= 28 * dt;
      if (c.life >= c.maxLife) this.callouts.splice(i, 1);
    }

    for (let i = this.activeAnims.length - 1; i >= 0; i -= 1) {
      const anim = this.activeAnims[i] as ActiveTokenAnim & { onDone?: () => void };
      if (anim.kind === 'hop') {
        const seg = anim.segments[anim.segIndex];
        if (!seg) {
          this.activeAnims.splice(i, 1);
          anim.onDone?.();
          continue;
        }
        anim.segElapsed += dt;
        if (anim.segElapsed >= seg.duration) {
          // Landed on this segment!
          this.displayPositions.set(anim.tokenId, seg.toProgress);
          const lx = this.gridToX(seg.toCol);
          const ly = this.gridToY(seg.toRow);
          this.particles.spawnLandingDust(lx, ly + this.metrics.cellSize * 0.14, this.metrics.cellSize / 42, 4);
          this.callbacks.onStepSound(seg.homeStepIndex, seg.exitedYard);

          if (seg.landedOnSafe) {
            this.particles.spawnRipple(lx, ly, '#e4a620', this.metrics.cellSize * 0.72, 2.8, 0.52);
            this.callbacks.onSafeSound();
          }
          if (seg.reachedHome) {
            const fc = FINISH_CENTERS[anim.color];
            this.particles.spawnHomeBurst(
              this.gridToX(fc.col),
              this.gridToY(fc.row),
              COLOR_PALETTE[anim.color].primary,
              this.metrics.cellSize / 40,
              this.reducedMotion,
            );
            this.spawnCallout('HOME!', COLOR_PALETTE[anim.color].deep, lx, ly - this.metrics.cellSize * 0.52);
            this.callbacks.onHomeSound();
          }

          anim.segIndex += 1;
          anim.segElapsed = 0;
          if (anim.segIndex >= anim.segments.length) {
            this.activeAnims.splice(i, 1);
            anim.onDone?.();
          }
        }
      } else {
        if (anim.delay > 0) {
          anim.delay -= dt;
          continue;
        }
        anim.segElapsed += dt;
        if (anim.segElapsed >= anim.duration) {
          this.displayPositions.set(anim.tokenId, YARD_PROGRESS);
          const wx = this.gridToX(anim.toCol);
          const wy = this.gridToY(anim.toRow);
          this.particles.spawnRipple(
            wx,
            wy,
            COLOR_PALETTE[anim.color].light,
            this.metrics.cellSize * 0.65,
            2.2,
            0.42,
          );
          this.activeAnims.splice(i, 1);
          const resolver = this.pendingCaptureResolvers.shift();
          resolver?.();
        }
      }
    }
  }

  private computeRenderedTokens(): RenderedTokenEntry[] {
    if (!this.state) return [];
    const { cellSize } = this.metrics;
    const activeColors = new Set(this.state.turnOrder);
    const choosingMove = this.movableIds.size > 0 && this.activeAnims.length === 0;
    const activeColor = this.state.turnOrder[this.state.activeColorIndex];
    const animById = new Map<string, ActiveTokenAnim>();
    for (const a of this.activeAnims) animById.set(a.tokenId, a);

    // Group stationary tokens by their visual square key for neat fanning
    const cellGroups = new Map<string, TokenState[]>();
    const rawTokens: TokenState[] = [];

    for (const color of ALL_COLORS) {
      if (!activeColors.has(color)) continue;
      for (const token of this.state.players[color].tokens) {
        rawTokens.push(token);
        if (animById.has(token.id)) continue;
        const visualProg = this.displayPositions.get(token.id) ?? token.progress;
        if (visualProg === YARD_PROGRESS) continue;
        if (visualProg === FINISH_PROGRESS) continue; // finished tokens already have dedicated slot offsets
        const trackIdx = progressToTrackIndex(color, visualProg);
        const key = trackIdx !== null ? `T:${trackIdx}` : `H:${color}:${visualProg}`;
        const list = cellGroups.get(key) ?? [];
        list.push(token);
        cellGroups.set(key, list);
      }
    }

    const entries: RenderedTokenEntry[] = [];

    for (const token of rawTokens) {
      const anim = animById.get(token.id);
      const isMovable = choosingMove && this.movableIds.has(token.id);
      const isHovered = isMovable && this.hoveredTokenId === token.id;
      const isDimmed =
        choosingMove && token.color === activeColor && !isMovable && token.progress !== FINISH_PROGRESS;

      if (anim) {
        if (anim.kind === 'hop') {
          const seg = anim.segments[Math.min(anim.segIndex, anim.segments.length - 1)];
          const t = Math.min(1, anim.segElapsed / Math.max(0.001, seg.duration));
          const eased = easeInOutQuad(t);
          const col = seg.fromCol + (seg.toCol - seg.fromCol) * eased;
          const row = seg.fromRow + (seg.toRow - seg.fromRow) * eased;
          const arcLift = this.reducedMotion ? Math.sin(t * Math.PI) * 0.25 : Math.sin(t * Math.PI) * seg.peakLift;
          // Anticipation squash at launch & landing settle
          let squash = 1;
          if (!this.reducedMotion) {
            if (t < 0.14) squash = 0.88 + (t / 0.14) * 0.18;
            else if (t < 0.5) squash = 1.06;
            else if (t > 0.86) squash = 1 - ((t - 0.86) / 0.14) * 0.14;
          }
          const x = this.gridToX(col);
          const y = this.gridToY(row);
          entries.push({
            token,
            x,
            y,
            radius: cellSize * 0.34,
            lift: arcLift,
            squash,
            rotation: 0,
            isMovable: false,
            isHovered: false,
            isDimmed: false,
            isFinished: seg.reachedHome && t > 0.9,
            sortY: y + 1000, // Draw hopping token above stationary pawns
          });
        } else {
          // Tumbling arc back to yard well on capture
          const t = anim.delay > 0 ? 0 : Math.min(1, anim.segElapsed / Math.max(0.001, anim.duration));
          const eased = easeInOutQuad(t);
          const col = anim.fromCol + (anim.toCol - anim.fromCol) * eased;
          const row = anim.fromRow + (anim.toRow - anim.fromRow) * eased;
          const lift = this.reducedMotion ? Math.sin(t * Math.PI) * 0.4 : Math.sin(t * Math.PI) * 3.1;
          const rotation = this.reducedMotion ? 0 : t * anim.rotSpeed;
          const x = this.gridToX(col);
          const y = this.gridToY(row);
          entries.push({
            token,
            x,
            y,
            radius: cellSize * 0.32,
            lift,
            squash: 1,
            rotation,
            isMovable: false,
            isHovered: false,
            isDimmed: false,
            isFinished: false,
            sortY: y + 1500,
          });
        }
        continue;
      }

      const visualProg = this.displayPositions.get(token.id) ?? token.progress;
      const basePt = getTokenGridCenter(token.color, token.index, visualProg);
      let ox = 0;
      let oy = 0;
      let radius = cellSize * 0.335;
      let badgeText: string | undefined;

      if (visualProg === YARD_PROGRESS) {
        radius = cellSize * 0.39;
      } else if (visualProg === FINISH_PROGRESS) {
        radius = cellSize * 0.24;
      } else {
        const trackIdx = progressToTrackIndex(token.color, visualProg);
        const key = trackIdx !== null ? `T:${trackIdx}` : `H:${token.color}:${visualProg}`;
        const group = cellGroups.get(key) ?? [token];
        const count = group.length;
        if (count > 1) {
          const idxInGroup = group.findIndex((g) => g.id === token.id);
          const layout = FAN_OFFSETS[Math.min(4, count)];
          const slot = layout[idxInGroup % layout.length];
          ox = slot[0] * cellSize;
          oy = slot[1] * cellSize;
          radius = count === 2 ? cellSize * 0.275 : cellSize * 0.235;
          if (count > 4 && idxInGroup === group.length - 1) {
            badgeText = `×${count}`;
          }
        }
      }

      const x = this.gridToX(basePt.col) + ox;
      const y = this.gridToY(basePt.row) + oy;
      entries.push({
        token,
        x,
        y,
        radius,
        lift: 0,
        squash: 1,
        rotation: 0,
        isMovable,
        isHovered,
        isDimmed,
        isFinished: visualProg === FINISH_PROGRESS,
        badgeText,
        keyHint: this.keyHints.get(token.id),
        sortY: y + (isHovered ? 40 : isMovable ? 25 : 0),
      });
    }

    entries.sort((a, b) => a.sortY - b.sortY);
    return entries;
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.widthCss, this.heightCss);

    ctx.save();
    if (this.shakeTimer > 0 && !this.reducedMotion) {
      const mag = this.shakeIntensity * (this.shakeTimer / 0.24);
      ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
    }

    if (this.staticBoard) {
      ctx.drawImage(this.staticBoard, 0, 0, this.widthCss, this.heightCss);
    }

    if (this.state) {
      this.drawInactiveYardVeils(ctx, this.state);
      if (this.state.phase !== 'game_over') {
        this.drawActiveYardSpotlight(ctx, this.state.turnOrder[this.state.activeColorIndex]);
      }
      this.drawDestinationPreviews(ctx);

      const entries = this.computeRenderedTokens();
      for (const e of entries) {
        drawPawn({
          ctx,
          x: e.x,
          y: e.y,
          radius: e.radius,
          color: e.token.color,
          lift: e.lift,
          squash: e.squash,
          rotation: e.rotation,
          isMovable: e.isMovable,
          isHovered: e.isHovered,
          isDimmed: e.isDimmed,
          isFinished: e.isFinished,
          pulsePhase: this.pulseTime,
          badgeText: e.badgeText,
          keyHint: e.keyHint,
        });
      }
    }

    this.particles.drawBoardSpace(ctx);
    this.drawCallouts(ctx);
    ctx.restore();
  }

  private drawInactiveYardVeils(ctx: CanvasRenderingContext2D, state: GameState): void {
    const active = new Set(state.turnOrder);
    const { boardX, boardY, cellSize } = this.metrics;
    for (const color of ALL_COLORS) {
      if (active.has(color)) continue;
      const b = YARD_BOUNDS[color];
      ctx.save();
      ctx.fillStyle = 'rgba(246, 240, 232, 0.54)';
      ctx.fillRect(
        boardX + b.col * cellSize,
        boardY + b.row * cellSize,
        b.size * cellSize,
        b.size * cellSize,
      );
      ctx.restore();
    }
  }

  private drawActiveYardSpotlight(ctx: CanvasRenderingContext2D, activeColor: PlayerColor): void {
    const { boardX, boardY, cellSize } = this.metrics;
    const b = YARD_BOUNDS[activeColor];
    const p = COLOR_PALETTE[activeColor];
    const x = boardX + b.col * cellSize;
    const y = boardY + b.row * cellSize;
    const size = b.size * cellSize;
    const pulse = this.reducedMotion ? 0.6 : 0.5 + 0.5 * Math.sin(this.pulseTime * 3.8);

    ctx.save();
    ctx.strokeStyle = `rgba(255, 224, 128, ${0.45 + pulse * 0.48})`;
    ctx.lineWidth = Math.max(3, cellSize * 0.12);
    ctx.shadowColor = p.light;
    ctx.shadowBlur = 10 + pulse * 10;
    ctx.strokeRect(x + 2, y + 2, size - 4, size - 4);
    ctx.restore();
  }

  /** Shows a faint crisp target marker where the hovered movable pawn will land */
  private drawDestinationPreviews(ctx: CanvasRenderingContext2D): void {
    if (!this.hoveredTokenId || this.activeAnims.length > 0) return;
    const move = this.legalMoves.find((m) => m.tokenId === this.hoveredTokenId);
    if (!move || !this.state) return;

    const color = this.state.turnOrder[this.state.activeColorIndex];
    const dest = getTokenGridCenter(color, move.tokenIndex, move.toProgress);
    const dx = this.gridToX(dest.col);
    const dy = this.gridToY(dest.row);
    const r = this.metrics.cellSize * 0.36;
    const hasCapture = move.capturesTokenIds.length > 0;

    ctx.save();
    ctx.strokeStyle = hasCapture ? '#e03946' : COLOR_PALETTE[color].primary;
    ctx.fillStyle = hasCapture ? 'rgba(224, 57, 70, 0.22)' : `${COLOR_PALETTE[color].light}33`;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(dx, dy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawCallouts(ctx: CanvasRenderingContext2D): void {
    for (const c of this.callouts) {
      const t = c.life / c.maxLife;
      ctx.save();
      ctx.globalAlpha = t < 0.18 ? t / 0.18 : 1 - (t - 0.18) / 0.82;
      ctx.font = `800 ${Math.round(Math.max(15, this.metrics.cellSize * 0.56))}px "Fraunces", Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#fff9ec';
      ctx.strokeText(c.text, c.x, c.y);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, c.x, c.y);
      ctx.restore();
    }
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }
}

export { GRID_SIZE };
