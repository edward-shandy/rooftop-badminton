// The city at golden hour, heard from a rooftop: a low traffic hum, wind that rises and
// falls, birds now and then, and the odd far-off car horn.

import type { AudioEngine } from './audio';

export class Ambience {
  private started = false;
  private nextBird = 0;
  private nextHorn = 0;

  constructor(private readonly engine: AudioEngine) {
    engine.whenReady(() => this.start());
  }

  private start(): void {
    if (this.started || !this.engine.ctx) return;
    this.started = true;
    const ctx = this.engine.ctx;
    const out = this.engine.buses.ambience;

    // Traffic hum: brown noise, low-passed.
    const hum = ctx.createBufferSource();
    hum.buffer = this.engine.brown;
    hum.loop = true;
    const humLp = ctx.createBiquadFilter();
    humLp.type = 'lowpass';
    humLp.frequency.value = 320;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.22;
    hum.connect(humLp).connect(humGain).connect(out);
    hum.start();

    // Wind: band-passed noise whose level and colour drift slowly.
    const wind = ctx.createBufferSource();
    wind.buffer = this.engine.noise;
    wind.loop = true;
    const windBp = ctx.createBiquadFilter();
    windBp.type = 'bandpass';
    windBp.frequency.value = 700;
    windBp.Q.value = 0.6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.018;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.014;
    lfo.connect(lfoDepth).connect(windGain.gain);
    const lfo2 = ctx.createOscillator();
    lfo2.frequency.value = 0.045;
    const lfo2Depth = ctx.createGain();
    lfo2Depth.gain.value = 260;
    lfo2.connect(lfo2Depth).connect(windBp.frequency);
    wind.connect(windBp).connect(windGain).connect(out);
    wind.start();
    lfo.start();
    lfo2.start();

    this.nextBird = ctx.currentTime + 3 + Math.random() * 5;
    this.nextHorn = ctx.currentTime + 15 + Math.random() * 20;
  }

  /** Call every frame; schedules the occasional bird or horn. */
  update(): void {
    const ctx = this.engine.ctx;
    if (!this.started || !ctx) return;
    const t = ctx.currentTime;
    if (t >= this.nextBird) {
      this.bird(t);
      this.nextBird = t + 6 + Math.random() * 10;
    }
    if (t >= this.nextHorn) {
      this.horn(t);
      this.nextHorn = t + 25 + Math.random() * 30;
    }
  }

  /** A little run of chirps. */
  private bird(t: number): void {
    const v = this.engine.voice('ambience');
    const pan = Math.random() * 1.6 - 0.8;
    const n = 2 + Math.floor(Math.random() * 4);
    const base = 2800 + Math.random() * 1600;
    for (let i = 0; i < n; i++) {
      const at = t + i * (0.09 + Math.random() * 0.05);
      v.tone('sine', base, base * (1.3 + Math.random() * 0.3), at, 0.05, 0.06, pan, 0.005);
    }
  }

  /** A car horn far down in the street: two tones, muffled by distance. */
  private horn(t: number): void {
    const ctx = this.engine.ctx!;
    const out = this.engine.buses.ambience;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.025, t + 0.03);
    g.gain.setValueAtTime(0.025, t + 0.28);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.random() * 1.4 - 0.7;
    lp.connect(g).connect(p).connect(out);
    for (const f of [392, 494]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f;
      o.connect(lp);
      o.start(t);
      o.stop(t + 0.45);
    }
  }
}
