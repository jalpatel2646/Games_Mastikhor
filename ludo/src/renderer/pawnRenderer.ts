import { COLOR_PALETTE } from '../engine/board.ts';
import type { PlayerColor } from '../engine/types.ts';

export interface PawnDrawParams {
  ctx: CanvasRenderingContext2D;
  x: number;
  y: number;
  /** Base radius roughly 0.30..0.38 of cell size */
  radius: number;
  color: PlayerColor;
  /** Height lifted off the board in cell-radius units (0 = resting, >0 = hopping) */
  lift?: number;
  /** Squash/stretch multiplier (1 = normal, <1 squashed wider, >1 stretched taller) */
  squash?: number;
  /** Tumble rotation in radians (used when captured pawn arcs back to yard) */
  rotation?: number;
  isMovable?: boolean;
  isHovered?: boolean;
  isDimmed?: boolean;
  isFinished?: boolean;
  pulsePhase?: number;
  /** Optional small key-hint or stack count badge */
  badgeText?: string;
  keyHint?: string;
  opacity?: number;
}

/**
 * Draws a handcrafted lathe-turned 3D-shaded Ludo pawn with beveled base,
 * ivory/brass collar ring, glossy dome head, rim light, and dynamic lift shadow.
 */
export function drawPawn(params: PawnDrawParams): void {
  const {
    ctx,
    x,
    y,
    radius,
    color,
    lift = 0,
    squash = 1,
    rotation = 0,
    isMovable = false,
    isHovered = false,
    isDimmed = false,
    isFinished = false,
    pulsePhase = 0,
    badgeText,
    keyHint,
    opacity = 1,
  } = params;

  const palette = COLOR_PALETTE[color];
  const r = radius;
  const hoverLift = isHovered ? 0.22 : isMovable ? 0.08 + Math.sin(pulsePhase * 4.5) * 0.06 : 0;
  const totalLift = lift + hoverLift;
  const liftPx = totalLift * r * 1.15;

  ctx.save();
  ctx.globalAlpha = opacity * (isDimmed ? 0.62 : 1);

  // 1) Active / Movable spotlight aura directly on the board plane
  if (isMovable) {
    const pulse = 0.5 + 0.5 * Math.sin(pulsePhase * 5.2);
    const ringR = r * (1.16 + pulse * 0.22 + (isHovered ? 0.14 : 0));
    ctx.save();
    ctx.strokeStyle = isHovered ? '#ffffff' : palette.light;
    ctx.lineWidth = Math.max(2, r * 0.14);
    ctx.globalAlpha = (isHovered ? 0.96 : 0.45 + pulse * 0.4) * opacity;
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.08, ringR, ringR * 0.86, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 212, 92, 0.72)';
    ctx.lineWidth = Math.max(1.2, r * 0.08);
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.08, ringR * 1.12, ringR * 0.96, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 2) Grounded directional drop shadow (offsets down-right and softens with height)
  const shadowOffsetX = r * (0.14 + totalLift * 0.42);
  const shadowOffsetY = r * (0.24 + totalLift * 0.55);
  const shadowScale = Math.max(0.56, 1.05 - totalLift * 0.14);
  const shadowAlpha = Math.max(0.16, 0.42 - totalLift * 0.1);

  const shadowGrad = ctx.createRadialGradient(
    x + shadowOffsetX,
    y + shadowOffsetY,
    r * 0.1,
    x + shadowOffsetX,
    y + shadowOffsetY,
    r * 1.18 * shadowScale,
  );
  shadowGrad.addColorStop(0, `rgba(24, 14, 10, ${shadowAlpha})`);
  shadowGrad.addColorStop(0.62, `rgba(24, 14, 10, ${shadowAlpha * 0.46})`);
  shadowGrad.addColorStop(1, 'rgba(24, 14, 10, 0)');

  ctx.fillStyle = shadowGrad;
  ctx.beginPath();
  ctx.ellipse(
    x + shadowOffsetX,
    y + shadowOffsetY,
    r * 1.16 * shadowScale,
    r * 0.86 * shadowScale,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();

  // 3) Pawn body transformed for lift, squash-and-stretch, and optional capture tumble
  ctx.translate(x, y - liftPx);
  if (rotation !== 0) ctx.rotate(rotation);
  const scaleX = 1 / Math.sqrt(Math.max(0.65, squash));
  const scaleY = Math.max(0.65, squash);
  ctx.scale(scaleX, scaleY);

  // Subtle vertical offset so the lathe silhouette rises naturally above the ground plane
  const baseY = r * 0.14;

  // Lower brass/enamel stepped foot rim
  const rimGrad = ctx.createLinearGradient(-r, baseY - r * 0.25, r, baseY + r * 0.35);
  rimGrad.addColorStop(0, palette.highlight);
  rimGrad.addColorStop(0.28, palette.primary);
  rimGrad.addColorStop(0.76, palette.deep);
  rimGrad.addColorStop(1, '#1d0d0a');

  ctx.fillStyle = rimGrad;
  ctx.beginPath();
  ctx.ellipse(0, baseY, r * 0.96, r * 0.68, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 250, 238, 0.45)';
  ctx.lineWidth = Math.max(0.8, r * 0.055);
  ctx.beginPath();
  ctx.ellipse(0, baseY - r * 0.05, r * 0.88, r * 0.58, 0, Math.PI * 1.05, Math.PI * 1.9);
  ctx.stroke();

  // Main lathe-turned base skirt tapering into the waist
  const bodyGrad = ctx.createRadialGradient(-r * 0.28, baseY - r * 0.35, r * 0.08, 0, baseY - r * 0.1, r * 1.05);
  bodyGrad.addColorStop(0, palette.light);
  bodyGrad.addColorStop(0.38, palette.primary);
  bodyGrad.addColorStop(0.84, palette.deep);
  bodyGrad.addColorStop(1, '#1c0b09');

  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-r * 0.82, baseY - r * 0.06);
  ctx.bezierCurveTo(-r * 0.78, baseY - r * 0.52, -r * 0.42, baseY - r * 0.76, -r * 0.34, baseY - r * 1.06);
  ctx.lineTo(r * 0.34, baseY - r * 1.06);
  ctx.bezierCurveTo(r * 0.42, baseY - r * 0.76, r * 0.78, baseY - r * 0.52, r * 0.82, baseY - r * 0.06);
  ctx.ellipse(0, baseY - r * 0.06, r * 0.82, r * 0.52, 0, 0, Math.PI, false);
  ctx.closePath();
  ctx.fill();

  // Dark subtle hairline base outline for crisp readability on same-colored home lanes
  ctx.strokeStyle = 'rgba(28, 16, 12, 0.48)';
  ctx.lineWidth = Math.max(1, r * 0.075);
  ctx.stroke();

  // Inlaid ivory-gold turned collar ring around the neck
  const collarY = baseY - r * 0.96;
  const collarGrad = ctx.createLinearGradient(-r * 0.5, collarY, r * 0.5, collarY);
  collarGrad.addColorStop(0, '#fff7dc');
  collarGrad.addColorStop(0.32, '#f2d48b');
  collarGrad.addColorStop(0.75, '#b68934');
  collarGrad.addColorStop(1, '#6f4e16');

  ctx.fillStyle = collarGrad;
  ctx.beginPath();
  ctx.ellipse(0, collarY, r * 0.46, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(56, 36, 12, 0.42)';
  ctx.lineWidth = Math.max(0.7, r * 0.045);
  ctx.stroke();

  // Sculpted glossy spherical dome head
  const headY = baseY - r * 1.32;
  const headR = r * 0.56;

  // Ambient occlusion shadow under head on collar
  ctx.fillStyle = 'rgba(28, 14, 8, 0.34)';
  ctx.beginPath();
  ctx.ellipse(r * 0.04, collarY - r * 0.01, r * 0.37, r * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();

  const headGrad = ctx.createRadialGradient(
    -headR * 0.36,
    headY - headR * 0.38,
    headR * 0.08,
    0,
    headY,
    headR * 1.12,
  );
  headGrad.addColorStop(0, '#ffffff');
  headGrad.addColorStop(0.14, palette.highlight);
  headGrad.addColorStop(0.42, palette.primary);
  headGrad.addColorStop(0.84, palette.deep);
  headGrad.addColorStop(1, '#1a0a08');

  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.arc(0, headY, headR, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(24, 14, 10, 0.4)';
  ctx.lineWidth = Math.max(0.9, r * 0.06);
  ctx.stroke();

  // Clear-coat specular oval highlight (warm top-left studio light)
  ctx.save();
  ctx.translate(-headR * 0.32, headY - headR * 0.34);
  ctx.rotate(-0.52);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.beginPath();
  ctx.ellipse(0, 0, headR * 0.28, headR * 0.15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Secondary subtle skirt specular sweep
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 252, 240, 0.32)';
  ctx.lineWidth = Math.max(1.2, r * 0.11);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-r * 0.48, baseY - r * 0.32);
  ctx.quadraticCurveTo(-r * 0.38, baseY - r * 0.56, -r * 0.28, baseY - r * 0.76);
  ctx.stroke();
  ctx.restore();

  // Cool soft rim-light crescent on lower-right edge of dome
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 232, 198, 0.38)';
  ctx.lineWidth = Math.max(0.9, r * 0.06);
  ctx.beginPath();
  ctx.arc(0, headY, headR * 0.84, Math.PI * 0.12, Math.PI * 0.58);
  ctx.stroke();
  ctx.restore();

  // Finished gold crown emblem sitting atop finished tokens
  if (isFinished) {
    drawMiniCrown(ctx, 0, headY - headR * 0.72, r * 0.42);
  }

  ctx.restore();

  // Stack badge / keyboard shortcut badge drawn un-rotated in board space
  if (badgeText) {
    const bx = x + r * 0.78;
    const by = y - liftPx - r * 1.1;
    const br = Math.max(7.5, r * 0.46);
    ctx.save();
    ctx.fillStyle = '#1f1828';
    ctx.strokeStyle = '#fff5dd';
    ctx.lineWidth = Math.max(1.2, r * 0.08);
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff9ec';
    ctx.font = `700 ${Math.round(br * 1.12)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, bx, by + 0.5);
    ctx.restore();
  } else if (keyHint && isMovable) {
    const kx = x;
    const ky = y - liftPx - r * 2.15;
    const kr = Math.max(7, r * 0.4);
    ctx.save();
    ctx.globalAlpha = isHovered ? 1 : 0.88;
    ctx.fillStyle = '#fffaf2';
    ctx.strokeStyle = palette.deep;
    ctx.lineWidth = Math.max(1.1, r * 0.075);
    ctx.beginPath();
    ctx.arc(kx, ky, kr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = palette.deep;
    ctx.font = `800 ${Math.round(kr * 1.25)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(keyHint, kx, ky + 0.6);
    ctx.restore();
  }
}

function drawMiniCrown(ctx: CanvasRenderingContext2D, cx: number, cy: number, w: number): void {
  const hw = w;
  const h = w * 0.72;
  ctx.save();
  ctx.translate(cx, cy);
  const grad = ctx.createLinearGradient(-hw, -h, hw, h * 0.4);
  grad.addColorStop(0, '#fff4b8');
  grad.addColorStop(0.5, '#f4c13a');
  grad.addColorStop(1, '#a97009');
  ctx.fillStyle = grad;
  ctx.strokeStyle = '#5a3a05';
  ctx.lineWidth = Math.max(0.9, w * 0.08);
  ctx.beginPath();
  ctx.moveTo(-hw * 0.82, h * 0.25);
  ctx.lineTo(-hw * 0.96, -h * 0.55);
  ctx.lineTo(-hw * 0.36, -h * 0.12);
  ctx.lineTo(0, -h * 0.78);
  ctx.lineTo(hw * 0.36, -h * 0.12);
  ctx.lineTo(hw * 0.96, -h * 0.55);
  ctx.lineTo(hw * 0.82, h * 0.25);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
