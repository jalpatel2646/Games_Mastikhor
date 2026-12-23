import { COLOR_PALETTE } from '../engine/board.ts';
import type { PlayerColor } from '../engine/types.ts';
import { getProceduralTextures } from './textures.ts';

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface FaceDef {
  value: 1 | 2 | 3 | 4 | 5 | 6;
  normal: Vec3;
  uAxis: Vec3;
  vAxis: Vec3;
  /** Four corners in CCW order when viewing face from outside */
  corners: [Vec3, Vec3, Vec3, Vec3];
}

/**
 * Standard right-handed cube where opposite faces always sum to 7:
 * 1(+Z) opposite 6(-Z), 2(+Y) opposite 5(-Y), 3(+X) opposite 4(-X).
 */
const CUBE_FACES: readonly FaceDef[] = [
  {
    value: 1,
    normal: { x: 0, y: 0, z: 1 },
    uAxis: { x: 1, y: 0, z: 0 },
    vAxis: { x: 0, y: 1, z: 0 },
    corners: [
      { x: -1, y: -1, z: 1 },
      { x: 1, y: -1, z: 1 },
      { x: 1, y: 1, z: 1 },
      { x: -1, y: 1, z: 1 },
    ],
  },
  {
    value: 6,
    normal: { x: 0, y: 0, z: -1 },
    uAxis: { x: -1, y: 0, z: 0 },
    vAxis: { x: 0, y: 1, z: 0 },
    corners: [
      { x: 1, y: -1, z: -1 },
      { x: -1, y: -1, z: -1 },
      { x: -1, y: 1, z: -1 },
      { x: 1, y: 1, z: -1 },
    ],
  },
  {
    value: 2,
    normal: { x: 0, y: 1, z: 0 },
    uAxis: { x: 1, y: 0, z: 0 },
    vAxis: { x: 0, y: 0, z: -1 },
    corners: [
      { x: -1, y: 1, z: 1 },
      { x: 1, y: 1, z: 1 },
      { x: 1, y: 1, z: -1 },
      { x: -1, y: 1, z: -1 },
    ],
  },
  {
    value: 5,
    normal: { x: 0, y: -1, z: 0 },
    uAxis: { x: 1, y: 0, z: 0 },
    vAxis: { x: 0, y: 0, z: 1 },
    corners: [
      { x: -1, y: -1, z: -1 },
      { x: 1, y: -1, z: -1 },
      { x: 1, y: -1, z: 1 },
      { x: -1, y: -1, z: 1 },
    ],
  },
  {
    value: 3,
    normal: { x: 1, y: 0, z: 0 },
    uAxis: { x: 0, y: 0, z: -1 },
    vAxis: { x: 0, y: 1, z: 0 },
    corners: [
      { x: 1, y: -1, z: 1 },
      { x: 1, y: -1, z: -1 },
      { x: 1, y: 1, z: -1 },
      { x: 1, y: 1, z: 1 },
    ],
  },
  {
    value: 4,
    normal: { x: -1, y: 0, z: 0 },
    uAxis: { x: 0, y: 0, z: 1 },
    vAxis: { x: 0, y: 1, z: 0 },
    corners: [
      { x: -1, y: -1, z: -1 },
      { x: -1, y: -1, z: 1 },
      { x: -1, y: 1, z: 1 },
      { x: -1, y: 1, z: -1 },
    ],
  },
];

/** Exact pip UV positions on each face in [-1..1] tangent coordinates */
const PIP_LAYOUTS: Record<number, readonly [number, number][]> = {
  1: [[0, 0]],
  2: [
    [-0.5, -0.5],
    [0.5, 0.5],
  ],
  3: [
    [-0.52, -0.52],
    [0, 0],
    [0.52, 0.52],
  ],
  4: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [-0.5, 0.5],
    [0.5, 0.5],
  ],
  5: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0, 0],
    [-0.5, 0.5],
    [0.5, 0.5],
  ],
  6: [
    [-0.5, -0.54],
    [0.5, -0.54],
    [-0.5, 0],
    [0.5, 0],
    [-0.5, 0.54],
    [0.5, 0.54],
  ],
};

/** Euler rotations (rx then ry) that align face N straight toward camera (+Z) */
const TARGET_ANGLES: Record<number, { rx: number; ry: number; rz: number }> = {
  1: { rx: 0, ry: 0, rz: 0 },
  2: { rx: Math.PI / 2, ry: 0, rz: 0 },
  3: { rx: 0, ry: -Math.PI / 2, rz: 0 },
  4: { rx: 0, ry: Math.PI / 2, rz: 0 },
  5: { rx: -Math.PI / 2, ry: 0, rz: 0 },
  6: { rx: 0, ry: Math.PI, rz: 0 },
};

function rotateVec(v: Vec3, rx: number, ry: number, rz: number): Vec3 {
  // Rotate X
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const y1 = v.y * cx - v.z * sx;
  const z1 = v.y * sx + v.z * cx;
  const x1 = v.x;
  // Rotate Y
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const x2 = x1 * cy + z1 * sy;
  const z2 = -x1 * sy + z1 * cy;
  const y2 = y1;
  // Rotate Z
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  return {
    x: x2 * cz - y2 * sz,
    y: x2 * sz + y2 * cz,
    z: z2,
  };
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Self-contained high-DPI Canvas renderer for the interactive velvet dice tray
 * and physics-driven tumbling 3D-projected ivory die.
 */
export class DiceTrayCanvas {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private value: 1 | 2 | 3 | 4 | 5 | 6 = 6;
  private activeColor: PlayerColor = 'red';
  private canRoll = true;
  private isRolling = false;
  private reducedMotion = false;
  private elapsed = 0;
  private duration = 0.72;
  private pulseTime = 0;
  private rafId: number | null = null;
  private lastTs = 0;

  // Tumble trajectory state
  private startRx = 0;
  private startRy = 0;
  private startRz = 0;
  private targetRx = 0;
  private targetRy = 0;
  private targetRz = 0;
  private curRx = 0.14;
  private curRy = -0.18;
  private curRz = 0.04;
  private height = 0;
  private squash = 1;
  private offsetX = 0;
  private offsetY = 0;
  private bounceFlags = [false, false, false];
  private onRollComplete: (() => void) | null = null;
  private onBounce: ((intensity: number) => void) | null = null;
  private sizeCss = 92;

  constructor(canvas: HTMLCanvasElement, onBounce?: (intensity: number) => void) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.onBounce = onBounce ?? null;
    this.resize(this.sizeCss);
    this.setIdleFace(6);
    this.startLoop();
  }

  getValue(): 1 | 2 | 3 | 4 | 5 | 6 {
    return this.value;
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  setTheme(color: PlayerColor, canRoll: boolean): void {
    this.activeColor = color;
    this.canRoll = canRoll;
  }

  setIdleFace(face: number): void {
    const safe = Math.max(1, Math.min(6, Math.round(face))) as 1 | 2 | 3 | 4 | 5 | 6;
    this.value = safe;
    if (!this.isRolling) {
      const target = TARGET_ANGLES[safe];
      // Tiny resting tabletop tilt so the die visibly shows its 3D ivory thickness!
      this.curRx = target.rx + 0.16;
      this.curRy = target.ry - 0.14;
      this.curRz = 0.04;
      this.height = 0;
      this.squash = 1;
      this.offsetX = 0;
      this.offsetY = 0;
    }
  }

  resize(sizeCss: number): void {
    this.sizeCss = sizeCss;
    const dpr = Math.max(1, Math.min(2.5, window.devicePixelRatio || 1));
    this.canvas.width = Math.round(sizeCss * dpr);
    this.canvas.height = Math.round(sizeCss * dpr);
    this.canvas.style.width = `${sizeCss}px`;
    this.canvas.style.height = `${sizeCss}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /**
   * Starts a realistic tumble that lands exactly on `targetValue` (1..6).
   * Calls `onComplete` right after the die settles.
   */
  rollTo(targetValue: number, onComplete?: () => void): void {
    const safe = Math.max(1, Math.min(6, Math.round(targetValue))) as 1 | 2 | 3 | 4 | 5 | 6;
    this.value = safe;
    this.onRollComplete = onComplete ?? null;
    this.isRolling = true;
    this.elapsed = 0;
    this.duration = this.reducedMotion ? 0.34 : 0.78;
    this.bounceFlags = [false, false, false];

    const target = TARGET_ANGLES[safe];
    const spinsX = this.reducedMotion ? 1 : 2 + Math.floor(Math.random() * 2);
    const spinsY = this.reducedMotion ? 1 : 2 + Math.floor(Math.random() * 2);
    const spinsZ = this.reducedMotion ? 0 : (Math.random() > 0.5 ? 1 : -1);

    this.startRx = this.curRx;
    this.startRy = this.curRy;
    this.startRz = this.curRz;

    // Slight natural resting yaw variance (+0.14/-0.12) while keeping the top face crystal-clear
    this.targetRx = target.rx + Math.PI * 2 * spinsX + 0.14;
    this.targetRy = target.ry + Math.PI * 2 * spinsY - 0.12;
    this.targetRz = target.rz + Math.PI * 2 * spinsZ + (Math.random() - 0.5) * 0.14;
  }

  private startLoop(): void {
    this.lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
      this.lastTs = now;
      this.update(dt);
      this.draw();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private update(dt: number): void {
    this.pulseTime += dt;
    if (!this.isRolling) {
      // Gentle settle decay
      this.squash += (1 - this.squash) * Math.min(1, dt * 14);
      this.height = this.canRoll ? Math.max(0, Math.sin(this.pulseTime * 2.4) * 0.035) : 0;
      return;
    }

    this.elapsed += dt;
    const rawT = Math.min(1, this.elapsed / this.duration);
    const easedRot = easeOutCubic(rawT);

    this.curRx = this.startRx + (this.targetRx - this.startRx) * easedRot;
    this.curRy = this.startRy + (this.targetRy - this.startRy) * easedRot;
    this.curRz = this.startRz + (this.targetRz - this.startRz) * easedRot;

    // Three-arc gravity bounce envelope inside tray
    let h = 0;
    let sq = 1;
    if (this.reducedMotion) {
      h = Math.sin(rawT * Math.PI) * 0.25;
      sq = 1;
    } else if (rawT < 0.54) {
      const p = rawT / 0.54;
      h = Math.sin(p * Math.PI) * 0.96;
    } else if (rawT < 0.80) {
      if (!this.bounceFlags[0]) {
        this.bounceFlags[0] = true;
        this.onBounce?.(0.95);
        sq = 0.82;
      }
      const p = (rawT - 0.54) / 0.26;
      h = Math.sin(p * Math.PI) * 0.42;
      if (p < 0.2) sq = 0.82 + p * 0.9;
    } else if (rawT < 0.95) {
      if (!this.bounceFlags[1]) {
        this.bounceFlags[1] = true;
        this.onBounce?.(0.5);
        sq = 0.9;
      }
      const p = (rawT - 0.80) / 0.15;
      h = Math.sin(p * Math.PI) * 0.14;
      if (p < 0.28) sq = 0.9 + p * 0.35;
    } else {
      if (!this.bounceFlags[2]) {
        this.bounceFlags[2] = true;
        this.onBounce?.(0.24);
        sq = 0.95;
      }
      h = 0;
      sq = 0.95 + ((rawT - 0.95) / 0.05) * 0.05;
    }

    this.height = h;
    this.squash = sq;
    const damp = 1 - easedRot;
    this.offsetX = Math.sin(rawT * Math.PI * 3.1) * damp * (this.sizeCss * 0.045);
    this.offsetY = Math.cos(rawT * Math.PI * 2.4) * damp * (this.sizeCss * 0.025);

    if (rawT >= 1) {
      this.isRolling = false;
      this.height = 0;
      this.squash = 1;
      this.offsetX = 0;
      this.offsetY = 0;
      const done = this.onRollComplete;
      this.onRollComplete = null;
      done?.();
    }
  }

  private draw(): void {
    const ctx = this.ctx;
    const s = this.sizeCss;
    const pad = s * 0.06;
    const innerR = s * 0.21;
    const palette = COLOR_PALETTE[this.activeColor];

    ctx.clearRect(0, 0, s, s);

    // 1) Wooden outer tray rim
    ctx.save();
    this.roundRect(ctx, pad, pad, s - pad * 2, s - pad * 2, innerR);
    const rimGrad = ctx.createLinearGradient(0, 0, s, s);
    rimGrad.addColorStop(0, '#805130');
    rimGrad.addColorStop(0.5, '#543018');
    rimGrad.addColorStop(1, '#2f190b');
    ctx.fillStyle = rimGrad;
    ctx.fill();
    ctx.restore();

    // Brass hairline inlay
    ctx.save();
    this.roundRect(ctx, pad + 3, pad + 3, s - (pad + 3) * 2, s - (pad + 3) * 2, innerR * 0.88);
    ctx.strokeStyle = this.canRoll ? 'rgba(247, 212, 118, 0.82)' : 'rgba(196, 160, 88, 0.4)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    // 2) Recessed velvet felt floor inside tray
    const wellPad = pad + s * 0.075;
    ctx.save();
    this.roundRect(ctx, wellPad, wellPad, s - wellPad * 2, s - wellPad * 2, innerR * 0.72);
    ctx.clip();

    const felt = getProceduralTextures().feltTray;
    const pattern = ctx.createPattern(felt, 'repeat');
    ctx.fillStyle = pattern ?? '#2f4940';
    ctx.fillRect(wellPad, wellPad, s - wellPad * 2, s - wellPad * 2);

    // Subtle colored ambient tint inside tray matching active player
    const tint = ctx.createRadialGradient(s * 0.36, s * 0.32, s * 0.04, s * 0.5, s * 0.5, s * 0.55);
    tint.addColorStop(0, 'rgba(255, 248, 224, 0.14)');
    tint.addColorStop(0.65, 'rgba(0, 0, 0, 0.08)');
    tint.addColorStop(1, 'rgba(0, 0, 0, 0.48)');
    ctx.fillStyle = tint;
    ctx.fillRect(wellPad, wellPad, s - wellPad * 2, s - wellPad * 2);

    if (this.canRoll && !this.isRolling) {
      const pulse = 0.5 + 0.5 * Math.sin(this.pulseTime * 4.5);
      const glow = ctx.createRadialGradient(s * 0.5, s * 0.5, s * 0.05, s * 0.5, s * 0.5, s * 0.44);
      glow.addColorStop(0, `${palette.light}${Math.round((0.18 + pulse * 0.2) * 255).toString(16).padStart(2, '0')}`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(wellPad, wellPad, s - wellPad * 2, s - wellPad * 2);
    }

    // Inner recessed lip shadow
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.46)';
    ctx.lineWidth = 6;
    this.roundRect(ctx, wellPad - 1, wellPad - 1, s - wellPad * 2 + 2, s - wellPad * 2 + 2, innerR * 0.72);
    ctx.stroke();
    ctx.restore();

    // 3) Grounded contact shadow of the die
    const cx = s * 0.5 + this.offsetX;
    const cy = s * 0.5 + this.offsetY;
    const halfSize = s * 0.175;
    const liftPx = this.height * s * 0.12;
    const shScale = Math.max(0.56, 1.08 - this.height * 0.32);
    const shAlpha = Math.max(0.18, 0.52 - this.height * 0.24);
    const shX = cx + 4 + this.height * 8;
    const shY = cy + 6 + this.height * 10;

    ctx.save();
    const shGrad = ctx.createRadialGradient(shX, shY, 2, shX, shY, halfSize * 1.48 * shScale);
    shGrad.addColorStop(0, `rgba(8, 12, 10, ${shAlpha})`);
    shGrad.addColorStop(0.68, `rgba(8, 12, 10, ${shAlpha * 0.42})`);
    shGrad.addColorStop(1, 'rgba(8, 12, 10, 0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(shX, shY, halfSize * 1.38 * shScale, halfSize * 1.18 * shScale, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 4) 3D-projected ivory resin die with recessed chamfered pips (clipped inside felt tray)
    ctx.save();
    this.roundRect(ctx, wellPad + 1, wellPad + 1, s - (wellPad + 1) * 2, s - (wellPad + 1) * 2, innerR * 0.68);
    ctx.clip();

    const dieCenterX = cx;
    const dieCenterY = cy - liftPx;
    const camDist = 6.2;
    const dieScale = halfSize * (1 + this.height * 0.12);

    const lightDir: Vec3 = { x: -0.42, y: -0.48, z: 0.77 };
    const lightLen = Math.hypot(lightDir.x, lightDir.y, lightDir.z);
    const lx = lightDir.x / lightLen;
    const ly = lightDir.y / lightLen;
    const lz = lightDir.z / lightLen;

    const scaleX = 1 / Math.sqrt(Math.max(0.74, this.squash));
    const scaleY = Math.max(0.74, this.squash);

    const project = (pt: Vec3): { x: number; y: number; z: number } => {
      const r = rotateVec(pt, this.curRx, this.curRy, this.curRz);
      const persp = camDist / (camDist - r.z);
      return {
        x: dieCenterX + r.x * dieScale * persp * scaleX,
        y: dieCenterY + r.y * dieScale * persp * scaleY,
        z: r.z,
      };
    };

    const visibleFaces = CUBE_FACES.map((face) => {
      const rn = rotateVec(face.normal, this.curRx, this.curRy, this.curRz);
      return { face, rn };
    })
      .filter((entry) => entry.rn.z > -0.02)
      .sort((a, b) => a.rn.z - b.rn.z);

    for (const { face, rn } of visibleFaces) {
      const corners = face.corners.map(project);
      const diffuse = Math.max(0, rn.x * lx + rn.y * ly + rn.z * lz);
      const shade = 0.76 + diffuse * 0.24;

      // Rounded ivory face polygon
      ctx.save();
      this.drawRoundedQuad(ctx, corners, 0.16);
      const rCol = Math.min(255, Math.round(248 * shade));
      const gCol = Math.min(255, Math.round(240 * shade));
      const bCol = Math.min(255, Math.round(220 * shade));

      const minX = Math.min(...corners.map((p) => p.x));
      const maxX = Math.max(...corners.map((p) => p.x));
      const minY = Math.min(...corners.map((p) => p.y));
      const maxY = Math.max(...corners.map((p) => p.y));

      const faceGrad = ctx.createLinearGradient(minX, minY, maxX, maxY);
      faceGrad.addColorStop(0, `rgb(${Math.min(255, rCol + 8)}, ${Math.min(255, gCol + 7)}, ${Math.min(255, bCol + 5)})`);
      faceGrad.addColorStop(0.65, `rgb(${rCol}, ${gCol}, ${bCol})`);
      faceGrad.addColorStop(1, `rgb(${Math.max(0, rCol - 22)}, ${Math.max(0, gCol - 24)}, ${Math.max(0, bCol - 26)})`);
      ctx.fillStyle = faceGrad;
      ctx.fill();

      // Thick rounded ivory bevel edge
      ctx.strokeStyle = `rgba(${Math.max(0, rCol - 44)}, ${Math.max(0, gCol - 48)}, ${Math.max(0, bCol - 52)}, 0.85)`;
      ctx.lineWidth = Math.max(2, s * 0.032);
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Bright inner bevel catchlight
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.32 + diffuse * 0.35})`;
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Recessed chamfered pips (skip nearly edge-on faces to prevent border bleed)
      if (rn.z <= 0.08) {
        ctx.restore();
        continue;
      }
      const pips = PIP_LAYOUTS[face.value];
      const ru = rotateVec(face.uAxis, this.curRx, this.curRy, this.curRz);
      const rv = rotateVec(face.vAxis, this.curRx, this.curRy, this.curRz);
      const pipBaseRadius = dieScale * (face.value === 1 ? 0.25 : 0.175);
      const dotColor = face.value === 1 ? '#c42e38' : '#241e26';
      const dotHighlight = face.value === 1 ? '#ff9fa6' : '#584e5e';

      for (const [u, v] of pips) {
        const localPt: Vec3 = {
          x: face.normal.x + face.uAxis.x * u + face.vAxis.x * v,
          y: face.normal.y + face.uAxis.y * u + face.vAxis.y * v,
          z: face.normal.z + face.uAxis.z * u + face.vAxis.z * v,
        };
        const pScreen = project(localPt);
        const persp = camDist / (camDist - pScreen.z);
        const pr = pipBaseRadius * persp;

        // Approximate foreshortened ellipse along the projected face normal
        const ux = ru.x;
        const uy = ru.y;
        const vx = rv.x;
        const vy = rv.y;

        ctx.save();
        ctx.translate(pScreen.x, pScreen.y);
        ctx.transform(ux * scaleX, uy * scaleY, vx * scaleX, vy * scaleY, 0, 0);

        // Recessed rim highlight on lower-right inner lip
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.beginPath();
        ctx.arc(pr * 0.12, pr * 0.14, pr * 1.03, 0, Math.PI * 2);
        ctx.fill();

        // Concave pip dimple
        const pipGrad = ctx.createRadialGradient(-pr * 0.2, -pr * 0.2, pr * 0.08, 0, 0, pr);
        pipGrad.addColorStop(0, '#0f0a0e');
        pipGrad.addColorStop(0.55, dotColor);
        pipGrad.addColorStop(1, dotHighlight);
        ctx.fillStyle = pipGrad;
        ctx.beginPath();
        ctx.arc(0, 0, pr, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }

      ctx.restore();
    }
    ctx.restore();
  }

  private drawRoundedQuad(
    ctx: CanvasRenderingContext2D,
    pts: { x: number; y: number }[],
    ratio: number,
  ): void {
    ctx.beginPath();
    for (let i = 0; i < 4; i += 1) {
      const prev = pts[(i + 3) % 4];
      const curr = pts[i];
      const next = pts[(i + 1) % 4];
      const p1x = curr.x + (prev.x - curr.x) * ratio;
      const p1y = curr.y + (prev.y - curr.y) * ratio;
      const p2x = curr.x + (next.x - curr.x) * ratio;
      const p2y = curr.y + (next.y - curr.y) * ratio;
      if (i === 0) ctx.moveTo(p1x, p1y);
      else ctx.lineTo(p1x, p1y);
      ctx.quadraticCurveTo(curr.x, curr.y, p2x, p2y);
    }
    ctx.closePath();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
