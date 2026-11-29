// A laid-back lo-fi loop, played by the code itself: soft electric-piano chords, a round
// bass, a dusty swung drum pattern and a bed of vinyl crackle. 78 BPM, four bars, repeating.
// Notes are scheduled a little ahead on the audio clock so timing stays steady.

import type { AudioEngine } from './audio';

const BPM = 78;
const STEP = 60 / BPM / 4; // a 16th note, seconds
const SWING = 0.28; // late every other 16th by this share of a step
const LOOKAHEAD = 0.2;

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** Fmaj9 – Em7 – Dm9 – Cmaj7: voicings in MIDI notes, and the bass root. */
const BARS: { chord: number[]; bass: number }[] = [
  { chord: [53, 57, 60, 64, 67], bass: 41 },
  { chord: [52, 55, 59, 62], bass: 40 },
  { chord: [50, 53, 57, 60, 64], bass: 38 },
  { chord: [48, 52, 55, 59], bass: 36 },
];

/** 16-step patterns per bar (1 = hit). */
const KICK = [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0];
const SNARE = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0];
const HAT = [1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1];
/** Where the chord is struck within the bar, and how long it rings (in steps). */
const COMP: [number, number][] = [
  [0, 6],
  [7, 3],
  [10, 6],
];
const BASS: [number, number][] = [
  [0, 5],
  [6, 2],
  [10, 4],
];

export class Music {
  private started = false;
  private step = 0;
  private nextTime = 0;
  private out: GainNode | null = null;

  constructor(private readonly engine: AudioEngine) {
    engine.whenReady(() => this.start());
  }

  private start(): void {
    const ctx = this.engine.ctx;
    if (this.started || !ctx) return;
    this.started = true;
    // Everything goes through a warm low-pass, like an old tape.
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    lp.connect(this.engine.buses.music);
    this.out = ctx.createGain();
    this.out.gain.value = 1;
    this.out.connect(lp);

    // Vinyl: soft hiss plus random crackles.
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.engine.noise;
    hiss.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 5000;
    hp.Q.value = 0.5;
    const hg = ctx.createGain();
    hg.gain.value = 0.012;
    hiss.connect(hp).connect(hg).connect(this.engine.buses.music);
    hiss.start();

    this.nextTime = ctx.currentTime + 0.3;
  }

  /** Call every frame; queues the notes due in the next moment. */
  update(): void {
    const ctx = this.engine.ctx;
    if (!this.started || !ctx || !this.out) return;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
      this.play(this.step, this.nextTime);
      this.nextTime += STEP;
      this.step = (this.step + 1) % (16 * BARS.length);
    }
  }

  private play(step: number, at: number): void {
    const s = step % 16;
    const bar = BARS[Math.floor(step / 16)];
    const t = at + (s % 2 === 1 ? SWING * STEP : 0);
    const ctx = this.engine.ctx!;
    const out = this.out!;
    const voice = this.engine.voice('music');

    for (const [on, len] of COMP) {
      if (on === s) bar.chord.forEach((n, i) => this.keys(midi(n + 12), t + i * 0.012, len * STEP));
    }
    for (const [on, len] of BASS) {
      if (on === s) this.bass(midi(bar.bass), t, len * STEP);
    }
    if (KICK[s]) {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(110, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      const g = voice.env(t, 0.5, 0.004, 0.22);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + 0.3);
    }
    if (SNARE[s]) {
      voice.noise(this.engine.noise, 'bandpass', 1900, 1500, 0.9, t, 0.16, 0.16);
      voice.tone('triangle', 190, 160, t, 0.08, 0.08);
    }
    if (HAT[s]) voice.noise(this.engine.noise, 'highpass', 7500, 7500, 0.7, t, s % 4 === 0 ? 0.05 : 0.03, 0.035);
    // Crackle.
    if (Math.random() < 0.18) voice.noise(this.engine.noise, 'highpass', 3000, 3000, 0.5, t + Math.random() * STEP, 0.02 + Math.random() * 0.03, 0.006);
  }

  /** Electric-piano note: a sine with a soft bell partial, slow decay, a little tremolo. */
  private keys(f: number, at: number, len: number): void {
    const ctx = this.engine.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.05, at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len + 0.6);
    const trem = ctx.createOscillator();
    trem.frequency.value = 4.5;
    const td = ctx.createGain();
    td.gain.value = 0.012;
    trem.connect(td).connect(g.gain);
    for (const [mult, level] of [[1, 1], [2, 0.18], [3.01, 0.06]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * mult * (1 + (Math.random() - 0.5) * 0.003);
      const og = ctx.createGain();
      og.gain.value = level;
      o.connect(og).connect(g);
      o.start(at);
      o.stop(at + len + 0.7);
    }
    trem.start(at);
    trem.stop(at + len + 0.7);
    g.connect(this.out!);
  }

  private bass(f: number, at: number, len: number): void {
    const v = this.engine.voice('music');
    const ctx = this.engine.ctx!;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const g = v.env(at, 0.16, 0.01, len + 0.15);
    o.connect(g).connect(this.out!);
    o.start(at);
    o.stop(at + len + 0.3);
  }
}
