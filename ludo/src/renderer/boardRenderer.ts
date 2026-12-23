import {
  ALL_COLORS,
  COLOR_PALETTE,
  GRID_SIZE,
  HOME_ENTRY_GATE_INDEX,
  HOME_GATE_DIRECTION,
  HOME_STRETCH_CELLS,
  OUTER_TRACK,
  STAR_SAFE_INDICES,
  TRACK_START_COLOR,
  YARD_BOUNDS,
  YARD_WELLS,
} from '../engine/board.ts';
import type { PlayerColor } from '../engine/types.ts';
import { getProceduralTextures } from './textures.ts';

export interface BoardMetrics {
  canvasSize: number;
  boardX: number;
  boardY: number;
  boardSize: number;
  cellSize: number;
  frameThickness: number;
  dpr: number;
}

export function computeBoardMetrics(canvasWidth: number, canvasHeight: number, dpr: number): BoardMetrics {
  const minDim = Math.min(canvasWidth, canvasHeight);
  // Leave a subtle tabletop shadow cushion around the wooden walnut frame
  const outerMargin = Math.max(10, minDim * 0.028);
  const frameThickness = Math.max(14, Math.min(34, minDim * 0.044));
  const boardSize = Math.max(240, minDim - outerMargin * 2 - frameThickness * 2);
  const boardX = (canvasWidth - boardSize) / 2;
  const boardY = (canvasHeight - boardSize) / 2;
  return {
    canvasSize: minDim,
    boardX,
    boardY,
    boardSize,
    cellSize: boardSize / GRID_SIZE,
    frameThickness,
    dpr,
  };
}

/**
 * Renders the static handcrafted wooden-framed Ludo board onto an offscreen canvas.
 * Re-rendered only when canvas dimensions or DPR change, ensuring 60 FPS animation blits.
 */
export function buildStaticBoardCanvas(
  canvasWidth: number,
  canvasHeight: number,
  metrics: BoardMetrics,
): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = Math.round(canvasWidth * metrics.dpr);
  off.height = Math.round(canvasHeight * metrics.dpr);
  const ctx = off.getContext('2d')!;
  ctx.setTransform(metrics.dpr, 0, 0, metrics.dpr, 0, 0);

  const { boardX, boardY, boardSize, cellSize, frameThickness } = metrics;
  const fx = boardX - frameThickness;
  const fy = boardY - frameThickness;
  const fw = boardSize + frameThickness * 2;
  const fh = boardSize + frameThickness * 2;
  const outerRadius = Math.max(12, frameThickness * 0.78);
  const textures = getProceduralTextures();

  // 1) Multi-layered soft tabletop contact shadow under wooden frame
  ctx.save();
  ctx.shadowColor = 'rgba(42, 24, 18, 0.28)';
  ctx.shadowBlur = Math.max(18, frameThickness * 1.15);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.max(8, frameThickness * 0.42);
  ctx.fillStyle = '#3c2110';
  roundRect(ctx, fx, fy, fw, fh, outerRadius);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.shadowColor = 'rgba(30, 18, 12, 0.22)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = 3;
  ctx.shadowOffsetY = 5;
  roundRect(ctx, fx, fy, fw, fh, outerRadius);
  ctx.fillStyle = '#4e2c16';
  ctx.fill();
  ctx.restore();

  // 2) Mitered Walnut/Teak Wooden Frame
  ctx.save();
  roundRect(ctx, fx, fy, fw, fh, outerRadius);
  ctx.clip();

  // Horizontal top & bottom frame planks
  ctx.drawImage(textures.woodHorizontal, fx, fy, fw, frameThickness + 6);
  ctx.drawImage(textures.woodHorizontal, fx, boardY + boardSize - 6, fw, frameThickness + 6);

  // Vertical left & right planks clipped with 45-degree miter seams
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(boardX, boardY);
  ctx.lineTo(boardX, boardY + boardSize);
  ctx.lineTo(fx, fy + fh);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(textures.woodVertical, fx, fy, frameThickness + 4, fh);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(fx + fw, fy);
  ctx.lineTo(boardX + boardSize, boardY);
  ctx.lineTo(boardX + boardSize, boardY + boardSize);
  ctx.lineTo(fx + fw, fy + fh);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(textures.woodVertical, boardX + boardSize - 4, fy, frameThickness + 4, fh);
  ctx.restore();

  // Warm bevelled top-left catchlight and bottom-right shade across frame
  const bevelTop = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
  bevelTop.addColorStop(0, 'rgba(255, 224, 172, 0.24)');
  bevelTop.addColorStop(0.24, 'rgba(255, 224, 172, 0.04)');
  bevelTop.addColorStop(0.75, 'rgba(0, 0, 0, 0.06)');
  bevelTop.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
  ctx.fillStyle = bevelTop;
  ctx.fillRect(fx, fy, fw, fh);

  // Outer carved chamfer highlight
  ctx.strokeStyle = 'rgba(255, 224, 180, 0.34)';
  ctx.lineWidth = 2;
  roundRect(ctx, fx + 1, fy + 1, fw - 2, fh - 2, outerRadius - 1);
  ctx.stroke();

  // Fine miter seam hairlines
  ctx.strokeStyle = 'rgba(22, 10, 4, 0.42)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(fx, fy);
  ctx.lineTo(boardX, boardY);
  ctx.moveTo(fx + fw, fy);
  ctx.lineTo(boardX + boardSize, boardY);
  ctx.moveTo(fx, fy + fh);
  ctx.lineTo(boardX, boardY + boardSize);
  ctx.moveTo(fx + fw, fy + fh);
  ctx.lineTo(boardX + boardSize, boardY + boardSize);
  ctx.stroke();

  // Brass corner inlays with domed rivets
  drawCornerBrass(ctx, fx, fy, frameThickness, 'tl');
  drawCornerBrass(ctx, fx + fw, fy, frameThickness, 'tr');
  drawCornerBrass(ctx, fx, fy + fh, frameThickness, 'bl');
  drawCornerBrass(ctx, fx + fw, fy + fh, frameThickness, 'br');

  ctx.restore();

  // Inner brass trim border surrounding the enamel playing face
  const trimPad = Math.max(2.5, frameThickness * 0.14);
  ctx.save();
  roundRect(
    ctx,
    boardX - trimPad,
    boardY - trimPad,
    boardSize + trimPad * 2,
    boardSize + trimPad * 2,
    5,
  );
  const brassGrad = ctx.createLinearGradient(fx, fy, fx + fw, fy + fh);
  brassGrad.addColorStop(0, '#fae29a');
  brassGrad.addColorStop(0.5, '#c69330');
  brassGrad.addColorStop(1, '#7c5512');
  ctx.strokeStyle = brassGrad;
  ctx.lineWidth = Math.max(2.2, trimPad * 1.05);
  ctx.stroke();
  ctx.restore();

  // 3) Glossy ivory linen-enamel board face
  ctx.save();
  roundRect(ctx, boardX, boardY, boardSize, boardSize, 3);
  ctx.clip();

  const enamelPat = ctx.createPattern(textures.enamelGrain, 'repeat');
  ctx.fillStyle = enamelPat ?? '#fbf6ec';
  ctx.fillRect(boardX, boardY, boardSize, boardSize);

  // Subtle top-left studio lighting vignette across board
  const lightGrad = ctx.createLinearGradient(boardX, boardY, boardX + boardSize, boardY + boardSize);
  lightGrad.addColorStop(0, 'rgba(255, 255, 250, 0.25)');
  lightGrad.addColorStop(0.55, 'rgba(255, 250, 240, 0)');
  lightGrad.addColorStop(1, 'rgba(120, 92, 62, 0.08)');
  ctx.fillStyle = lightGrad;
  ctx.fillRect(boardX, boardY, boardSize, boardSize);

  // 4) Outer 52-cell track tiles
  const starSet = new Set(STAR_SAFE_INDICES);
  const gateColorsByIndex = new Map<number, PlayerColor>();
  for (const color of ALL_COLORS) {
    gateColorsByIndex.set(HOME_ENTRY_GATE_INDEX[color], color);
  }

  for (let i = 0; i < OUTER_TRACK.length; i += 1) {
    const cell = OUTER_TRACK[i];
    const x = boardX + cell.col * cellSize;
    const y = boardY + cell.row * cellSize;
    const startColor = TRACK_START_COLOR[i];
    const isStar = starSet.has(i);
    const gateColor = gateColorsByIndex.get(i);

    if (startColor) {
      drawColoredTrackTile(ctx, x, y, cellSize, startColor);
      drawFivePointStar(
        ctx,
        x + cellSize / 2,
        y + cellSize / 2,
        cellSize * 0.29,
        '#fff9e8',
        'rgba(86, 42, 16, 0.35)',
      );
    } else {
      drawIvoryTrackTile(ctx, x, y, cellSize);
      if (isStar) {
        // Subtle recessed enamel halo under gold star safe square
        ctx.save();
        ctx.fillStyle = 'rgba(220, 166, 36, 0.14)';
        ctx.beginPath();
        ctx.arc(x + cellSize / 2, y + cellSize / 2, cellSize * 0.38, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        drawFivePointStar(
          ctx,
          x + cellSize / 2,
          y + cellSize / 2,
          cellSize * 0.31,
          '#e1a420',
          '#7b4f06',
        );
      } else if (gateColor) {
        drawGateChevron(ctx, x + cellSize / 2, y + cellSize / 2, cellSize, gateColor);
      }
    }
  }

  // 5) 5 colored home-stretch tiles per player
  for (const color of ALL_COLORS) {
    for (const cell of HOME_STRETCH_CELLS[color]) {
      const x = boardX + cell.col * cellSize;
      const y = boardY + cell.row * cellSize;
      drawColoredTrackTile(ctx, x, y, cellSize, color, true);
    }
  }

  // 6) 4 Corner Home Yards with recessed circular token wells
  for (const color of ALL_COLORS) {
    drawHomeYard(ctx, boardX, boardY, cellSize, color, textures.enamelGrain);
  }

  // 7) Marquetry Center Finish Triangles + Brass Medallion
  drawCenterMarquetry(ctx, boardX + 6 * cellSize, boardY + 6 * cellSize, cellSize * 3);

  // Subtle recessed inner drop shadow from wooden frame lip onto board surface
  const lipShadow = Math.max(5, cellSize * 0.16);
  const topSh = ctx.createLinearGradient(0, boardY, 0, boardY + lipShadow);
  topSh.addColorStop(0, 'rgba(38, 22, 12, 0.24)');
  topSh.addColorStop(1, 'rgba(38, 22, 12, 0)');
  ctx.fillStyle = topSh;
  ctx.fillRect(boardX, boardY, boardSize, lipShadow);

  const leftSh = ctx.createLinearGradient(boardX, 0, boardX + lipShadow, 0);
  leftSh.addColorStop(0, 'rgba(38, 22, 12, 0.2)');
  leftSh.addColorStop(1, 'rgba(38, 22, 12, 0)');
  ctx.fillStyle = leftSh;
  ctx.fillRect(boardX, boardY, lipShadow, boardSize);

  ctx.restore();

  return off;
}

function drawCornerBrass(
  ctx: CanvasRenderingContext2D,
  cornerX: number,
  cornerY: number,
  thickness: number,
  which: 'tl' | 'tr' | 'bl' | 'br',
): void {
  const sx = which === 'tl' || which === 'bl' ? 1 : -1;
  const sy = which === 'tl' || which === 'tr' ? 1 : -1;
  const arm = thickness * 1.48;
  const w = thickness * 0.56;

  ctx.save();
  const grad = ctx.createLinearGradient(cornerX, cornerY, cornerX + sx * arm, cornerY + sy * arm);
  grad.addColorStop(0, '#f8e094');
  grad.addColorStop(0.5, '#c8922f');
  grad.addColorStop(1, '#7a5210');

  ctx.fillStyle = grad;
  ctx.strokeStyle = 'rgba(56, 36, 8, 0.55)';
  ctx.lineWidth = 0.9;

  ctx.beginPath();
  ctx.moveTo(cornerX, cornerY);
  ctx.lineTo(cornerX + sx * arm, cornerY);
  ctx.lineTo(cornerX + sx * arm, cornerY + sy * w);
  ctx.lineTo(cornerX + sx * w, cornerY + sy * w);
  ctx.lineTo(cornerX + sx * w, cornerY + sy * arm);
  ctx.lineTo(cornerX, cornerY + sy * arm);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Domed brass rivets
  const rivets = [
    [sx * (w * 0.45), sy * (w * 0.45)],
    [sx * (arm * 0.78), sy * (w * 0.46)],
    [sx * (w * 0.46), sy * (arm * 0.78)],
  ];
  for (const [ox, oy] of rivets) {
    const rx = cornerX + ox;
    const ry = cornerY + oy;
    const rr = Math.max(1.8, thickness * 0.09);
    const rg = ctx.createRadialGradient(rx - rr * 0.3, ry - rr * 0.3, 0.2, rx, ry, rr);
    rg.addColorStop(0, '#fff7cc');
    rg.addColorStop(0.6, '#c48f2c');
    rg.addColorStop(1, '#583b0a');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(rx, ry, rr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawIvoryTrackTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
): void {
  const pad = Math.max(0.6, s * 0.025);
  const grad = ctx.createLinearGradient(x, y, x + s, y + s);
  grad.addColorStop(0, 'rgba(255, 253, 248, 0.76)');
  grad.addColorStop(1, 'rgba(232, 222, 204, 0.56)');
  ctx.fillStyle = grad;
  ctx.fillRect(x + pad, y + pad, s - pad * 2, s - pad * 2);

  ctx.strokeStyle = 'rgba(130, 106, 78, 0.34)';
  ctx.lineWidth = Math.max(0.75, s * 0.025);
  ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);

  // Subtle top/left highlight for recessed enamel tile edge
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x + s - 1, y + 1.5);
  ctx.lineTo(x + 1.5, y + 1.5);
  ctx.lineTo(x + 1.5, y + s - 1);
  ctx.stroke();
}

function drawColoredTrackTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  color: PlayerColor,
  isHomeLane = false,
): void {
  const p = COLOR_PALETTE[color];
  const grad = ctx.createLinearGradient(x, y, x + s, y + s);
  grad.addColorStop(0, p.light);
  grad.addColorStop(0.58, isHomeLane ? p.laneFill : p.primary);
  grad.addColorStop(1, p.deep);
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, s, s);

  // Glossy specular bevel top-left
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillRect(x + 1, y + 1, s - 2, s * 0.24);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(x + s - 1, y + 1);
  ctx.lineTo(x + 1, y + 1);
  ctx.lineTo(x + 1, y + s - 1);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(42, 22, 16, 0.32)';
  ctx.lineWidth = Math.max(0.85, s * 0.028);
  ctx.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
}

function drawGateChevron(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  cellSize: number,
  color: PlayerColor,
): void {
  const p = COLOR_PALETTE[color];
  const dir = HOME_GATE_DIRECTION[color];
  const angle = Math.atan2(dir.dy, dir.dx);
  const r = cellSize * 0.28;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.fillStyle = p.primary;
  ctx.strokeStyle = p.deep;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(r * 1.05, 0);
  ctx.lineTo(-r * 0.65, -r * 0.72);
  ctx.lineTo(-r * 0.25, 0);
  ctx.lineTo(-r * 0.65, r * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawHomeYard(
  ctx: CanvasRenderingContext2D,
  boardX: number,
  boardY: number,
  cellSize: number,
  color: PlayerColor,
  enamelGrain: HTMLCanvasElement,
): void {
  const b = YARD_BOUNDS[color];
  const p = COLOR_PALETTE[color];
  const x = boardX + b.col * cellSize;
  const y = boardY + b.row * cellSize;
  const size = b.size * cellSize;

  // Jewel-toned enameled outer yard frame
  const bgGrad = ctx.createLinearGradient(x, y, x + size, y + size);
  bgGrad.addColorStop(0, p.light);
  bgGrad.addColorStop(0.45, p.yardBg);
  bgGrad.addColorStop(1, p.deep);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(x, y, size, size);

  // Subtle decorative inset frame line
  const outerInset = cellSize * 0.16;
  ctx.strokeStyle = 'rgba(255, 245, 214, 0.28)';
  ctx.lineWidth = Math.max(1, cellSize * 0.035);
  roundRect(ctx, x + outerInset, y + outerInset, size - outerInset * 2, size - outerInset * 2, cellSize * 0.34);
  ctx.stroke();

  // Inner ivory porcelain recessed panel
  const inset = cellSize * 0.88;
  const px = x + inset;
  const py = y + inset;
  const pSize = size - inset * 2;
  const panelRadius = cellSize * 0.56;

  ctx.save();
  // Drop shadow cast into colored yard frame rim
  ctx.shadowColor = 'rgba(20, 10, 6, 0.34)';
  ctx.shadowBlur = cellSize * 0.28;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = cellSize * 0.06;
  roundRect(ctx, px, py, pSize, pSize, panelRadius);
  ctx.fillStyle = '#faf4e8';
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, px, py, pSize, pSize, panelRadius);
  ctx.clip();
  const pat = ctx.createPattern(enamelGrain, 'repeat');
  ctx.fillStyle = pat ?? '#faf4e8';
  ctx.fillRect(px, py, pSize, pSize);

  // Gentle top-left studio light gradient on ivory tray
  const trayLight = ctx.createLinearGradient(px, py, px + pSize, py + pSize);
  trayLight.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
  trayLight.addColorStop(1, 'rgba(130, 105, 75, 0.09)');
  ctx.fillStyle = trayLight;
  ctx.fillRect(px, py, pSize, pSize);

  // Crisp subtle colored hairline inlay inside ivory panel
  const hairline = cellSize * 0.16;
  ctx.strokeStyle = `${p.primary}44`;
  ctx.lineWidth = Math.max(1, cellSize * 0.032);
  roundRect(ctx, px + hairline, py + hairline, pSize - hairline * 2, pSize - hairline * 2, panelRadius * 0.72);
  ctx.stroke();

  // Four subtle ornamental compass corner accents
  const corners = [
    [px + hairline * 1.9, py + hairline * 1.9],
    [px + pSize - hairline * 1.9, py + hairline * 1.9],
    [px + hairline * 1.9, py + pSize - hairline * 1.9],
    [px + pSize - hairline * 1.9, py + pSize - hairline * 1.9],
  ];
  for (const [cx, cy] of corners) {
    ctx.fillStyle = `${p.primary}55`;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(1.8, cellSize * 0.06), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Crisp outer rim border of the yard
  ctx.strokeStyle = 'rgba(32, 18, 12, 0.34)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);

  // 4 Recessed circular token wells
  const wells = YARD_WELLS[color];
  for (const w of wells) {
    const wx = boardX + w.col * cellSize;
    const wy = boardY + w.row * cellSize;
    const wr = cellSize * 0.56;

    // Outer metallic-tinted ring bezel
    ctx.save();
    ctx.fillStyle = p.softTint;
    ctx.beginPath();
    ctx.arc(wx, wy, wr * 1.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = p.primary;
    ctx.lineWidth = Math.max(1.5, cellSize * 0.068);
    ctx.stroke();

    // Recessed concave socket gradient (darker top-left, bright bottom-right lip)
    const socket = ctx.createRadialGradient(
      wx - wr * 0.25,
      wy - wr * 0.25,
      wr * 0.1,
      wx,
      wy,
      wr * 1.05,
    );
    socket.addColorStop(0, 'rgba(38, 22, 16, 0.22)');
    socket.addColorStop(0.58, `${p.primary}22`);
    socket.addColorStop(0.88, 'rgba(255, 255, 255, 0.55)');
    socket.addColorStop(1, 'rgba(255, 255, 255, 0.72)');
    ctx.fillStyle = socket;
    ctx.beginPath();
    ctx.arc(wx, wy, wr * 0.96, 0, Math.PI * 2);
    ctx.fill();

    // Soft dashed gold/colored guide circle inside empty well
    ctx.strokeStyle = `${p.deep}40`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(wx, wy, wr * 0.52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawCenterMarquetry(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
): void {
  const cx = x + size / 2;
  const cy = y + size / 2;

  const tris: { color: PlayerColor; pts: [number, number][] }[] = [
    {
      color: 'red',
      pts: [
        [x, y],
        [cx, cy],
        [x, y + size],
      ],
    },
    {
      color: 'green',
      pts: [
        [x, y],
        [x + size, y],
        [cx, cy],
      ],
    },
    {
      color: 'yellow',
      pts: [
        [x + size, y],
        [x + size, y + size],
        [cx, cy],
      ],
    },
    {
      color: 'blue',
      pts: [
        [x, y + size],
        [cx, cy],
        [x + size, y + size],
      ],
    },
  ];

  ctx.save();
  for (const t of tris) {
    const p = COLOR_PALETTE[t.color];
    const [a, b, c] = t.pts;
    const mx = (a[0] + b[0] + c[0]) / 3;
    const my = (a[1] + b[1] + c[1]) / 3;
    const grad = ctx.createRadialGradient(mx - size * 0.08, my - size * 0.08, 2, cx, cy, size * 0.72);
    grad.addColorStop(0, p.light);
    grad.addColorStop(0.55, p.primary);
    grad.addColorStop(1, p.deep);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(c[0], c[1]);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 244, 212, 0.52)';
    ctx.lineWidth = Math.max(1.2, size * 0.016);
    ctx.stroke();
  }

  // Outer frame border around center 3x3 finish square
  ctx.strokeStyle = '#7e5614';
  ctx.lineWidth = Math.max(1.8, size * 0.022);
  ctx.strokeRect(x, y, size, size);

  // Gleaming inlaid brass center medallion with subtle rosette
  const medR = size * 0.112;
  const medGrad = ctx.createRadialGradient(cx - medR * 0.35, cy - medR * 0.35, medR * 0.08, cx, cy, medR);
  medGrad.addColorStop(0, '#fff7cf');
  medGrad.addColorStop(0.42, '#ebc050');
  medGrad.addColorStop(0.84, '#9a6810');
  medGrad.addColorStop(1, '#583804');

  ctx.save();
  ctx.shadowColor = 'rgba(24, 12, 4, 0.45)';
  ctx.shadowBlur = size * 0.05;
  ctx.fillStyle = medGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, medR, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = '#fff3be';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, medR * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  drawFivePointStar(ctx, cx, cy, medR * 0.48, '#fff7d6', '#7b4f06');
  ctx.restore();
}

export function drawFivePointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  fill: string,
  stroke: string,
): void {
  const innerR = outerR * 0.44;
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  const grad = ctx.createLinearGradient(cx - outerR, cy - outerR, cx + outerR, cy + outerR);
  if (fill === '#e1a420') {
    grad.addColorStop(0, '#ffe37a');
    grad.addColorStop(0.5, '#e0a01c');
    grad.addColorStop(1, '#a97009');
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = fill;
  }
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = Math.max(0.85, outerR * 0.08);
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function roundRect(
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
