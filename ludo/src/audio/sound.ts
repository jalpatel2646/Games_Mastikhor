const MUTE_STORAGE_KEY = 'mastikhor_ludo_muted';

/**
 * Zero-asset procedural Web Audio API foley synthesizer.
 * Creates tactile walnut wood knocks, dice cup rattles, velocity-scaled
 * die bounces, brass chimes, capture clacks, and celebratory fanfares.
 */
export class LudoAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private muted: boolean;

  constructor() {
    this.muted = this.readStoredMute();
  }

  private readStoredMute(): boolean {
    try {
      return globalThis.localStorage?.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private writeStoredMute(value: boolean): void {
    try {
      globalThis.localStorage?.setItem(MUTE_STORAGE_KEY, value ? '1' : '0');
    } catch {
      // Ignore storage access errors in restricted sandboxed iframes
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(value: boolean): void {
    this.muted = value;
    this.writeStoredMute(value);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(value ? 0 : 0.72, this.ctx.currentTime, 0.015);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.unlock();
      this.playUiClick();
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
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.72;
        this.masterGain.connect(this.ctx.destination);
        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // Audio unavailable in headless / restricted environments
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.4);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private ready(): AudioContext | null {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') {
      return null;
    }
    return this.ctx;
  }

  private noiseBurst(
    ctx: AudioContext,
    when: number,
    duration: number,
    filterType: BiquadFilterType,
    frequency: number,
    q: number,
    gainPeak: number,
  ): void {
    if (!this.noiseBuffer || !this.masterGain) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(frequency, when);
    filter.Q.setValueAtTime(q, when);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(gainPeak, when + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);

    src.start(when);
    src.stop(when + duration + 0.02);
  }

  private tone(
    ctx: AudioContext,
    when: number,
    duration: number,
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    gainPeak: number,
  ): void {
    if (!this.masterGain) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, when);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), when + duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(gainPeak, when + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start(when);
    osc.stop(when + duration + 0.02);
  }

  playUiClick(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 0.045, 'triangle', 680, 420, 0.08);
  }

  playDiceRattle(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const hits = 5;
    for (let i = 0; i < hits; i += 1) {
      const offset = i * 0.042 + Math.random() * 0.012;
      const pitch = 1750 + Math.random() * 900;
      const amp = 0.09 + (i / hits) * 0.08;
      this.noiseBurst(ctx, now + offset, 0.032, 'bandpass', pitch, 3.2, amp);
      this.tone(ctx, now + offset, 0.028, 'sine', 340 + Math.random() * 110, 180, amp * 0.45);
    }
  }

  /** Velocity-scaled wood/resin bounce clack (intensity in 0..1) */
  playDiceBounce(intensity: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const power = Math.max(0.12, Math.min(1, intensity));
    const t = ctx.currentTime;
    const bodyFreq = 250 + Math.random() * 110 + power * 60;
    this.tone(ctx, t, 0.055 * (0.65 + power * 0.35), 'triangle', bodyFreq, bodyFreq * 0.48, 0.16 * power);
    this.noiseBurst(ctx, t, 0.036, 'bandpass', 1900 + Math.random() * 750, 2.8, 0.24 * power);
    this.noiseBurst(ctx, t, 0.014, 'highpass', 3600, 1.4, 0.11 * power);
  }

  /** Hollow carved-wood pawn tock on landing; climbs pentatonically in home stretch */
  playPawnHop(stepInHomeLane: number | null): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    if (stepInHomeLane !== null) {
      const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
      const freq = scale[Math.max(0, Math.min(scale.length - 1, stepInHomeLane))];
      this.tone(ctx, t, 0.16, 'triangle', freq, freq * 0.99, 0.14);
      this.tone(ctx, t, 0.12, 'sine', freq * 2, freq * 1.98, 0.05);
      this.noiseBurst(ctx, t, 0.025, 'bandpass', 1400, 2.4, 0.1);
      return;
    }
    const base = 360 + Math.random() * 65;
    this.tone(ctx, t, 0.055, 'triangle', base, base * 0.46, 0.18);
    this.noiseBurst(ctx, t, 0.024, 'bandpass', 1200 + Math.random() * 350, 2.6, 0.12);
  }

  playYardExit(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 0.09, 'sine', 330, 560, 0.14);
    this.tone(ctx, t + 0.055, 0.08, 'triangle', 460, 260, 0.12);
    this.noiseBurst(ctx, t + 0.055, 0.028, 'bandpass', 1500, 2.5, 0.11);
  }

  playCapture(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    // Heavy impact clack
    this.tone(ctx, t, 0.12, 'sine', 165, 52, 0.34);
    this.noiseBurst(ctx, t, 0.055, 'bandpass', 1800, 2.1, 0.32);
    this.noiseBurst(ctx, t, 0.025, 'highpass', 3200, 1.2, 0.18);
    // Ascending/descending playful cut swoosh
    this.noiseBurst(ctx, t + 0.06, 0.24, 'bandpass', 950, 1.6, 0.13);
    this.tone(ctx, t + 0.07, 0.26, 'triangle', 620, 190, 0.14);
  }

  playSafeStar(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 0.32, 'sine', 880, 876, 0.12);
    this.tone(ctx, t, 0.24, 'triangle', 1318.5, 1314, 0.055);
    this.tone(ctx, t + 0.06, 0.38, 'sine', 1174.66, 1170, 0.09);
  }

  playHomeFinish(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      const start = t + idx * 0.07;
      this.tone(ctx, start, 0.38, 'triangle', f, f, 0.14);
      this.tone(ctx, start, 0.28, 'sine', f * 2, f * 2, 0.05);
    });
  }

  playSixRolled(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 0.14, 'triangle', 587.33, 587.33, 0.11);
    this.tone(ctx, t + 0.075, 0.22, 'triangle', 880, 880, 0.13);
  }

  playTripleSixForfeit(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 0.16, 'triangle', 260, 180, 0.18);
    this.tone(ctx, t + 0.12, 0.24, 'triangle', 210, 120, 0.18);
  }

  playTimerTick(urgent: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.tone(ctx, t, 0.04, 'square', urgent ? 1050 : 780, urgent ? 920 : 680, urgent ? 0.065 : 0.04);
  }

  playVictory(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime;
    const fanfare = [
      { f: 523.25, d: 0.12 },
      { f: 659.25, d: 0.12 },
      { f: 783.99, d: 0.12 },
      { f: 1046.5, d: 0.6 },
    ];
    let offset = 0;
    for (const note of fanfare) {
      this.tone(ctx, t + offset, note.d + 0.12, 'triangle', note.f, note.f, 0.14);
      this.tone(ctx, t + offset, note.d + 0.06, 'sine', note.f * 0.5, note.f * 0.5, 0.07);
      offset += note.d;
    }
    // Warm final chord shimmer
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chord.forEach((freq) => {
      this.tone(ctx, t + 0.36, 0.95, 'sine', freq, freq, 0.065);
    });
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.noiseBuffer = null;
  }
}
