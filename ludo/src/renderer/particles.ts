export interface SparkParticle {
  kind: 'spark' | 'dust';
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface RingRipple {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
  lineWidth: number;
}

export interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vRot: number;
  w: number;
  h: number;
  color: string;
  life: number;
  maxLife: number;
}

export class ParticleSystem {
  private sparks: SparkParticle[] = [];
  private ripples: RingRipple[] = [];
  private confetti: ConfettiPiece[] = [];

  clear(): void {
    this.sparks = [];
    this.ripples = [];
    this.confetti = [];
  }

  hasActive(): boolean {
    return this.sparks.length > 0 || this.ripples.length > 0 || this.confetti.length > 0;
  }

  spawnRipple(x: number, y: number, color: string, maxRadius: number, lineWidth = 2.6, maxLife = 0.55): void {
    this.ripples.push({
      x,
      y,
      radius: maxRadius * 0.18,
      maxRadius,
      life: 0,
      maxLife,
      color,
      lineWidth,
    });
  }

  spawnLandingDust(x: number, y: number, scale: number, count = 6): void {
    for (let i = 0; i < count; i += 1) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const speed = (18 + Math.random() * 26) * scale;
      this.sparks.push({
        kind: 'dust',
        x: x + Math.cos(ang) * 4 * scale,
        y: y + Math.sin(ang) * 3 * scale,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed * 0.7 - 6 * scale,
        life: 0,
        maxLife: 0.28 + Math.random() * 0.16,
        size: (2.2 + Math.random() * 2) * scale,
        color: 'rgba(155, 132, 102, 0.45)',
      });
    }
  }

  spawnCaptureBurst(x: number, y: number, attackerHex: string, victimHex: string, scale: number, reducedMotion: boolean): void {
    const count = reducedMotion ? 8 : 22;
    const colors = [attackerHex, victimHex, '#f7d560', '#fff8e8'];
    for (let i = 0; i < count; i += 1) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const speed = (75 + Math.random() * 145) * scale;
      this.sparks.push({
        kind: 'spark',
        x,
        y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed - 35 * scale,
        life: 0,
        maxLife: 0.38 + Math.random() * 0.28,
        size: (2.5 + Math.random() * 3.8) * scale,
        color: colors[i % colors.length],
      });
    }
    this.spawnRipple(x, y, victimHex, 52 * scale, 3.5, 0.48);
    this.spawnRipple(x, y, '#f4c64f', 36 * scale, 2.2, 0.36);
  }

  spawnHomeBurst(x: number, y: number, colorHex: string, scale: number, reducedMotion: boolean): void {
    const count = reducedMotion ? 6 : 16;
    for (let i = 0; i < count; i += 1) {
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.2;
      const speed = (48 + Math.random() * 95) * scale;
      this.sparks.push({
        kind: 'spark',
        x,
        y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed - 24 * scale,
        life: 0,
        maxLife: 0.5 + Math.random() * 0.26,
        size: (2.4 + Math.random() * 3.2) * scale,
        color: i % 2 === 0 ? '#f7cf54' : colorHex,
      });
    }
    this.spawnRipple(x, y, '#f4c64f', 48 * scale, 3, 0.65);
  }

  spawnVictoryConfetti(width: number, height: number, colors: readonly string[], reducedMotion: boolean): void {
    const count = reducedMotion ? 24 : 96;
    for (let i = 0; i < count; i += 1) {
      const fromLeft = i % 2 === 0;
      this.confetti.push({
        x: fromLeft ? width * 0.16 + Math.random() * width * 0.2 : width * 0.64 + Math.random() * width * 0.2,
        y: height * (0.14 + Math.random() * 0.22),
        vx: (fromLeft ? 1 : -1) * (45 + Math.random() * 140) + (Math.random() - 0.5) * 90,
        vy: -(120 + Math.random() * 210),
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 11,
        w: 5 + Math.random() * 7,
        h: 3 + Math.random() * 4.5,
        color: colors[i % colors.length],
        life: 0,
        maxLife: 2.3 + Math.random() * 1.4,
      });
    }
  }

  update(dt: number): void {
    for (let i = this.sparks.length - 1; i >= 0; i -= 1) {
      const p = this.sparks[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.sparks.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy = p.vy * 0.94 + (p.kind === 'spark' ? 210 : -15) * dt;
    }

    for (let i = this.ripples.length - 1; i >= 0; i -= 1) {
      const r = this.ripples[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.ripples.splice(i, 1);
        continue;
      }
      const t = r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - t, 3);
      r.radius = r.maxRadius * (0.18 + 0.82 * eased);
    }

    for (let i = this.confetti.length - 1; i >= 0; i -= 1) {
      const c = this.confetti[i];
      c.life += dt;
      if (c.life >= c.maxLife) {
        this.confetti.splice(i, 1);
        continue;
      }
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vx *= 0.985;
      c.vy += 310 * dt;
      c.rot += c.vRot * dt;
    }
  }

  drawBoardSpace(ctx: CanvasRenderingContext2D): void {
    for (const r of this.ripples) {
      const t = r.life / r.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t) * 0.82;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth * (1 - t * 0.55);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (const p of this.sparks) {
      const t = p.life / p.maxLife;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t * t);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.6, p.size * (1 - t * 0.45)), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const c of this.confetti) {
      const t = c.life / c.maxLife;
      const flip = Math.cos(c.rot * 1.8);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.scale(1, Math.max(0.2, Math.abs(flip)));
      ctx.globalAlpha = t > 0.72 ? (1 - t) / 0.28 : 1;
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }
  }
}
