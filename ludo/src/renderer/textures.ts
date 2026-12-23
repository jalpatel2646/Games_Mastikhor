/**
 * Procedural offscreen Canvas textures cached once so the handcrafted walnut frame,
 * ivory linen-enamel playing surface, and velvet dice tray render at crisp 60 FPS
 * with zero external image assets.
 */
export interface ProceduralTextures {
  woodHorizontal: HTMLCanvasElement;
  woodVertical: HTMLCanvasElement;
  enamelGrain: HTMLCanvasElement;
  feltTray: HTMLCanvasElement;
}

function makeSeeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildWoodCanvas(width: number, height: number, vertical: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeeded(vertical ? 88421 : 33917);

  // Rich warm walnut/teak base gradient
  const baseGrad = vertical
    ? ctx.createLinearGradient(0, 0, width, 0)
    : ctx.createLinearGradient(0, 0, 0, height);
  baseGrad.addColorStop(0, '#6a4024');
  baseGrad.addColorStop(0.28, '#533018');
  baseGrad.addColorStop(0.55, '#6d4326');
  baseGrad.addColorStop(0.82, '#4a2813');
  baseGrad.addColorStop(1, '#3b1f0e');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, width, height);

  // Layered wavy hardwood grain lines
  const lines = vertical ? width * 1.4 : height * 1.4;
  for (let i = 0; i < lines; i += 1) {
    const pos = rand() * (vertical ? width : height);
    const freq = 0.008 + rand() * 0.018;
    const amp = 1.5 + rand() * 4.5;
    const phase = rand() * Math.PI * 2;
    const dark = rand() > 0.35;
    ctx.strokeStyle = dark
      ? `rgba(28, 13, 5, ${0.08 + rand() * 0.19})`
      : `rgba(176, 118, 66, ${0.05 + rand() * 0.12})`;
    ctx.lineWidth = 0.6 + rand() * 1.8;

    ctx.beginPath();
    const span = vertical ? height : width;
    for (let s = 0; s <= span; s += 8) {
      const wave = Math.sin(s * freq + phase) * amp + Math.sin(s * freq * 2.3 + phase * 1.7) * (amp * 0.35);
      const x = vertical ? pos + wave : s;
      const y = vertical ? s : pos + wave;
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Subtle wood pores
  ctx.fillStyle = 'rgba(20, 9, 3, 0.22)';
  for (let i = 0; i < 320; i += 1) {
    const x = rand() * width;
    const y = rand() * height;
    const len = 3 + rand() * 10;
    if (vertical) ctx.fillRect(x, y, 0.85, len);
    else ctx.fillRect(x, y, len, 0.85);
  }

  // Subtle satin varnish sheen
  const sheen = ctx.createLinearGradient(0, 0, width, height);
  sheen.addColorStop(0, 'rgba(255, 224, 180, 0.08)');
  sheen.addColorStop(0.5, 'rgba(255, 224, 180, 0.0)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, width, height);

  return canvas;
}

function buildEnamelGrainCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeeded(91823);

  ctx.fillStyle = '#fbf6ec';
  ctx.fillRect(0, 0, size, size);

  // Subtle woven linen lacquer cross-hatch
  for (let y = 0; y < size; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(130, 108, 78, 0.024)' : 'rgba(255, 255, 255, 0.03)';
    ctx.fillRect(0, y, size, 1);
  }
  for (let x = 0; x < size; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? 'rgba(130, 108, 78, 0.018)' : 'rgba(255, 255, 255, 0.025)';
    ctx.fillRect(x, 0, 1, size);
  }

  // Faint ceramic speckle noise
  for (let i = 0; i < 1600; i += 1) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    ctx.fillStyle =
      rand() > 0.5 ? `rgba(120, 96, 68, ${rand() * 0.035})` : `rgba(255, 252, 244, ${rand() * 0.055})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  return canvas;
}

function buildFeltCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = makeSeeded(55109);

  ctx.fillStyle = '#2f4940';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 2400; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle =
      rand() > 0.5
        ? `rgba(255, 255, 240, ${0.018 + rand() * 0.03})`
        : `rgba(10, 20, 16, ${0.04 + rand() * 0.06})`;
    ctx.fillRect(x, y, 1.4, 1.4);
  }
  return canvas;
}

let cachedTextures: ProceduralTextures | null = null;

export function getProceduralTextures(): ProceduralTextures {
  if (cachedTextures) return cachedTextures;
  cachedTextures = {
    woodHorizontal: buildWoodCanvas(512, 160, false),
    woodVertical: buildWoodCanvas(160, 512, true),
    enamelGrain: buildEnamelGrainCanvas(192),
    feltTray: buildFeltCanvas(160),
  };
  return cachedTextures;
}
