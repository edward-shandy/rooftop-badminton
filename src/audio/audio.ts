// Every sound in the game is synthesized with Web Audio: no files to download, nothing to
// license. Three buses (effects, ambience, music) feed a master gain. The context starts
// suspended until the first click or key press, as browsers require.

import type { Quality, ShotType } from '../game/shots';

export type Bus = 'sfx' | 'ambience' | 'music';

/** Short helpers for building one-shot voices. */
export class Voice {
  constructor(
    readonly ctx: AudioContext,
    readonly out: AudioNode,
  ) {}

  /** A gain envelope: attack to `peak`, exponential decay to silence over `decay` seconds. */
  env(at: number, peak: number, attack: number, decay: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    return g;
  }

  tone(type: OscillatorType, f0: number, f1: number, at: number, peak: number, decay: number, pan = 0, attack = 0.003): void {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), at + decay);
    const g = this.env(at, peak, attack, decay);
    o.connect(g).connect(this.panner(pan));
    o.start(at);
    o.stop(at + attack + decay + 0.05);
  }

  noise(
    buffer: AudioBuffer,
    filter: BiquadFilterType,
    f0: number,
    f1: number,
    q: number,
    at: number,
    peak: number,
    decay: number,
    pan = 0,
    attack = 0.002,
  ): void {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), at + attack + decay);
    const g = this.env(at, peak, attack, decay);
    src.connect(f).connect(g).connect(this.panner(pan));
    src.start(at, Math.random() * 0.5);
    src.stop(at + attack + decay + 0.05);
  }

  panner(pan: number): AudioNode {
    if (!pan) return this.out;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(this.out);
    return p;
  }
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  readonly buses = {} as Record<Bus, GainNode>;
  private noiseBuf!: AudioBuffer;
  private brownBuf!: AudioBuffer;
  private sfxVoice!: Voice;
  private enabled = { sound: true, music: true };
  private readyListeners: (() => void)[] = [];

  constructor() {
    const unlock = () => this.unlock();
    addEventListener('pointerdown', unlock, { capture: true });
    addEventListener('keydown', unlock, { capture: true });
  }

  /** Runs `fn` once audio is running (immediately if it already is). */
  whenReady(fn: () => void): void {
    if (this.ctx?.state === 'running') fn();
    else this.readyListeners.push(fn);
  }

  private unlock(): void {
    if (!this.ctx) {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.master = ctx.createGain();
      // A gentle limiter so stacked hits and cheers never clip.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.ratio.value = 6;
      this.master.connect(comp).connect(ctx.destination);
      for (const [bus, level] of [['sfx', 0.9], ['ambience', 0.55], ['music', 0.32]] as const) {
        const g = ctx.createGain();
        g.gain.value = level;
        g.connect(this.master);
        this.buses[bus] = g;
      }
      this.noiseBuf = this.makeNoise(false);
      this.brownBuf = this.makeNoise(true);
      this.sfxVoice = new Voice(ctx, this.buses.sfx);
      this.applyEnabled();
    }
    // A context made inside a click is often running straight away; otherwise resume it.
    if (this.ctx.state === 'running') this.flushReady();
    else this.ctx.resume().then(() => this.flushReady());
  }

  private flushReady(): void {
    const l = this.readyListeners;
    this.readyListeners = [];
    l.forEach((fn) => fn());
  }

  private makeNoise(brown: boolean): AudioBuffer {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  /** Turns all sound, or just the music, on or off. */
  setEnabled(kind: 'sound' | 'music', on: boolean): void {
    this.enabled[kind] = on;
    this.applyEnabled();
  }

  isEnabled(kind: 'sound' | 'music'): boolean {
    return this.enabled[kind];
  }

  private applyEnabled(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.enabled.sound ? 1 : 0, t, 0.05);
    this.buses.music.gain.setTargetAtTime(this.enabled.music ? 0.32 : 0, t, 0.1);
  }

  get noise(): AudioBuffer {
    return this.noiseBuf;
  }

  get brown(): AudioBuffer {
    return this.brownBuf;
  }

  /** A voice on any bus, for the ambience and music modules. */
  voice(bus: Bus): Voice {
    return new Voice(this.ctx!, this.buses[bus]);
  }

  private get live(): boolean {
    return !!this.ctx && this.ctx.state === 'running' && this.enabled.sound;
  }

  private get now(): number {
    return this.ctx!.currentTime + 0.005;
  }

  // --- Effects ---------------------------------------------------------------------------

  /**
   * Racket on shuttle. Soft shots are a dry "tok", clears a fuller "thwack" with a short
   * string ring, smashes add a crack and a low thump; a perfect contact adds a bright ping.
   * `far` hits are quieter; `pan` places the sound left/right.
   */
  hit(shot: ShotType, quality: Quality, pan: number, far: boolean): void {
    if (!this.live) return;
    const v = this.sfxVoice;
    const t = this.now;
    const level = far ? 0.55 : 1;
    const soft = shot === 'drop' || shot === 'net' || shot === 'serveShort';
    if (soft) {
      v.noise(this.noise, 'bandpass', 3200, 2200, 1.2, t, 0.28 * level, 0.06, pan);
      v.tone('triangle', 880, 560, t, 0.18 * level, 0.05, pan);
    } else {
      v.noise(this.noise, 'bandpass', 2300, 1400, 1.0, t, 0.5 * level, 0.09, pan);
      v.tone('sine', 520, 250, t, 0.32 * level, 0.08, pan);
      v.tone('triangle', 1250, 1180, t, 0.06 * level, 0.18, pan); // string ring
    }
    if (shot === 'smash') {
      v.noise(this.noise, 'highpass', 4200, 4200, 0.7, t, 0.55 * level, 0.035, pan);
      v.tone('sine', 140, 60, t, 0.5 * level, 0.12, pan);
    }
    if (quality === 'perfect' && !far) {
      v.tone('sine', 1760, 1760, t + 0.01, 0.07, 0.3, pan);
      v.tone('sine', 2637, 2637, t + 0.02, 0.045, 0.26, pan);
    }
    if (quality === 'weak') v.tone('square', 260, 200, t, 0.05 * level, 0.06, pan); // a dull clack
  }

  /** A swing that missed: a whoosh. */
  whiff(pan: number): void {
    if (!this.live) return;
    this.sfxVoice.noise(this.noise, 'bandpass', 1600, 420, 1.4, this.now, 0.18, 0.16, pan, 0.03);
  }

  /** The shuttle into the net: a soft rattle. */
  net(pan: number): void {
    if (!this.live) return;
    const v = this.sfxVoice;
    const t = this.now;
    for (let i = 0; i < 4; i++) v.noise(this.noise, 'lowpass', 1100, 600, 0.8, t + i * 0.035, 0.18 / (i + 1), 0.05, pan);
  }

  /** The shuttle landing on the court. */
  land(pan: number, far: boolean): void {
    if (!this.live) return;
    const v = this.sfxVoice;
    const t = this.now;
    const level = far ? 0.5 : 0.8;
    v.tone('sine', 190, 90, t, 0.22 * level, 0.07, pan);
    v.noise(this.noise, 'lowpass', 500, 300, 0.7, t, 0.15 * level, 0.05, pan);
  }

  /** A shoe squeak on a sharp stop or turn. */
  squeak(pan: number, far: boolean): void {
    if (!this.live) return;
    const v = this.sfxVoice;
    const t = this.now;
    const f = 1700 + Math.random() * 600;
    v.tone('sine', f, f * 1.45, t, (far ? 0.03 : 0.055), 0.07, pan, 0.01);
    v.tone('sine', f * 2.01, f * 2.9, t, (far ? 0.012 : 0.02), 0.06, pan, 0.01);
  }

  /** The flip scoreboard card. */
  flip(): void {
    if (!this.live) return;
    const v = this.sfxVoice;
    const t = this.now;
    v.noise(this.noise, 'highpass', 3000, 3000, 0.7, t, 0.12, 0.012, 0.5);
    v.tone('triangle', 1200, 900, t + 0.06, 0.05, 0.02, 0.5);
  }

  /** A soft UI click. */
  click(): void {
    if (!this.live) return;
    this.sfxVoice.tone('sine', 700, 520, this.now, 0.08, 0.05);
  }

  /** Two-note chime for a point: rising for the player, falling for the CPU. */
  pointChime(won: boolean): void {
    if (!this.live) return;
    const v = this.sfxVoice;
    const t = this.now;
    const [a, b] = won ? [659.3, 987.8] : [587.3, 440];
    v.tone('triangle', a, a, t, 0.08, 0.18);
    v.tone('triangle', b, b, t + 0.11, 0.08, 0.3);
  }

  /** Arpeggio for a won game or match; a slow fall for a lost match. */
  fanfare(kind: 'game' | 'win' | 'lose'): void {
    if (!this.live) return;
    const v = this.sfxVoice;
    const t = this.now;
    const notes =
      kind === 'lose' ? [523.3, 466.2, 392, 311.1] : kind === 'game' ? [523.3, 659.3, 784, 1046.5] : [523.3, 659.3, 784, 1046.5, 1318.5, 1568];
    const step = kind === 'lose' ? 0.22 : 0.09;
    notes.forEach((f, i) => {
      v.tone('triangle', f, f, t + i * step, 0.09, kind === 'lose' ? 0.5 : 0.35);
      v.tone('sine', f * 2, f * 2, t + i * step, 0.025, 0.3);
    });
  }

  /**
   * Crowd reaction. A cheer is a swell of many voices (band-passed noise with a wobble), a
   * few rising "woo"s and scattered claps; `power` 0..1 scales it. An "ooh" (a near miss) is a
   * short low murmur.
   */
  crowd(kind: 'cheer' | 'ooh', power: number, seconds = 1.6): void {
    if (!this.live) return;
    const ctx = this.ctx!;
    const t = this.now;
    const out = this.buses.sfx;
    if (kind === 'ooh') {
      for (let i = 0; i < 3; i++) {
        const f = 320 + i * 140;
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t);
        o.frequency.linearRampToValueAtTime(f * 0.82, t + 0.7);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 700;
        const g = this.sfxVoice.env(t + i * 0.03, 0.025 * power, 0.12, 0.6);
        o.connect(lp).connect(g).connect(out);
        o.start(t);
        o.stop(t + 1);
      }
      return;
    }
    // The swell.
    for (let i = 0; i < 6; i++) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 500 + Math.random() * 1800;
      bp.Q.value = 1.2;
      const g = ctx.createGain();
      const peak = 0.05 * power;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.25);
      g.gain.setValueAtTime(peak, t + seconds * 0.55);
      g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
      // Wobble, so it sounds like many people rather than hiss.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 3 + Math.random() * 5;
      const depth = ctx.createGain();
      depth.gain.value = peak * 0.5;
      lfo.connect(depth).connect(g.gain);
      const p = ctx.createStereoPanner();
      p.pan.value = Math.random() * 1.6 - 0.8;
      src.connect(bp).connect(g).connect(p).connect(out);
      src.start(t, Math.random());
      lfo.start(t);
      src.stop(t + seconds + 0.1);
      lfo.stop(t + seconds + 0.1);
    }
    // A few "woo"s.
    const woos = Math.round(2 + power * 3);
    for (let i = 0; i < woos; i++) {
      const at = t + 0.05 + Math.random() * 0.4;
      const f = 260 + Math.random() * 220;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f, at);
      o.frequency.exponentialRampToValueAtTime(f * 1.5, at + 0.35);
      o.frequency.exponentialRampToValueAtTime(f * 1.2, at + 0.8);
      const formant = ctx.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.value = 600;
      formant.Q.value = 2.5;
      const g = this.sfxVoice.env(at, 0.03 * power, 0.12, 0.7);
      const p = ctx.createStereoPanner();
      p.pan.value = Math.random() * 1.6 - 0.8;
      o.connect(formant).connect(g).connect(p).connect(out);
      o.start(at);
      o.stop(at + 1);
    }
    // Claps.
    const claps = Math.round(power * seconds * 14);
    for (let i = 0; i < claps; i++) {
      const at = t + 0.1 + Math.random() * seconds * 0.85;
      this.sfxVoice.noise(this.noise, 'bandpass', 1500 + Math.random() * 900, 1200, 1.1, at, 0.05 * power, 0.03, Math.random() * 1.4 - 0.7);
    }
  }
}

export const audio = new AudioEngine();
