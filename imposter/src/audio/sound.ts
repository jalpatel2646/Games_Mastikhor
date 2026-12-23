const MUTE_KEY = 'mastikhor_imposter_muted';

/** Zero-asset Web Audio foley synthesizer for spy cards, stamps, ticks, and fanfares. */
export class ImposterAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private muted: boolean;

  constructor() {
    try {
      this.muted = globalThis.localStorage?.getItem(MUTE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      globalThis.localStorage?.setItem(MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      // ignore
    }
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.65, this.ctx.currentTime, 0.015);
    }
    if (!this.muted) {
      this.unlock();
      this.playClick();
    }
    return this.muted;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.65;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch {
      // ignore
    }
  }

  private ready(): AudioContext | null {
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private tone(
    ctx: AudioContext,
    when: number,
    dur: number,
    type: OscillatorType,
    f0: number,
    f1: number,
    peak: number,
  ): void {
    if (!this.master) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, when);
    if (f0 !== f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(peak, when + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(when);
    osc.stop(when + dur + 0.02);
  }

  playClick(): void {
    const ctx = this.ready();
    if (!ctx) return;
    this.tone(ctx, ctx.currentTime, 0.045, 'triangle', 620, 390, 0.08);
  }

  playCardFlip(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 0.09, 'triangle', 260, 520, 0.12);
    this.tone(ctx, t + 0.04, 0.11, 'sine', 780, 1020, 0.07);
  }

  playCluePop(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 0.08, 'sine', 490, 680, 0.11);
  }

  playVoteLock(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 0.12, 'triangle', 220, 120, 0.22);
    this.tone(ctx, t + 0.01, 0.08, 'square', 110, 65, 0.06);
  }

  playStamp(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 0.16, 'sine', 165, 48, 0.3);
    this.tone(ctx, t + 0.04, 0.28, 'triangle', 320, 220, 0.14);
  }

  playTick(urgent: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    this.tone(
      ctx,
      ctx.currentTime,
      0.035,
      'square',
      urgent ? 1040 : 760,
      urgent ? 880 : 660,
      urgent ? 0.06 : 0.032,
    );
  }

  playVictory(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(ctx, t + i * 0.085, 0.36, 'triangle', f, f, 0.13);
    });
  }

  playDefeat(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    [392, 349.23, 311.13, 261.63].forEach((f, i) => {
      this.tone(ctx, t + i * 0.11, 0.32, 'triangle', f, f * 0.98, 0.12);
    });
  }

  dispose(): void {
    if (this.ctx) void this.ctx.close().catch(() => {});
    this.ctx = null;
    this.master = null;
  }
}
