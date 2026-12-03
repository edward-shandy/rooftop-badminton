// A small read-out under the hamburger button: frames per second, the average frame time,
// the slowest frame in the last half second, and the render resolution the adaptive
// resolution has picked, and online the ping to the room's server. Switched on or off from
// the hamburger menu.

const UPDATE_EVERY = 0.5;

export class PerfMeter {
  private readonly el: HTMLElement;
  private time = 0;
  private frames = 0;
  private worst = 0;
  private ping: number | null = null;

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML('beforeend', '<div class="perf" aria-hidden="true"><b>–</b><span></span></div>');
    this.el = root.querySelector('.perf')!;
  }

  setVisible(on: boolean): void {
    this.el.hidden = !on;
    // Pages with panels in that corner make room for it.
    document.body.classList.toggle('perf-on', on);
  }

  /** The round trip to the online room's server, ms, or null when not online. */
  setPing(ms: number | null): void {
    this.ping = ms === null ? null : Math.round(ms);
  }

  /** Feed every frame's real duration in seconds and the current pixel ratio. */
  sample(dt: number, pixelRatio: number): void {
    if (this.el.hidden || dt <= 0) return;
    this.time += dt;
    this.frames++;
    this.worst = Math.max(this.worst, dt);
    if (this.time < UPDATE_EVERY) return;
    const ms = (this.time / this.frames) * 1000;
    const fps = Math.round(1000 / ms);
    this.el.className = `perf ${fps >= 55 ? 'good' : fps >= 40 ? 'ok' : 'bad'}`;
    this.el.firstElementChild!.textContent = `${fps} FPS`;
    this.el.lastElementChild!.textContent = `${ms.toFixed(1)} ms · max ${(this.worst * 1000).toFixed(0)} · ${pixelRatio}×${this.ping === null ? '' : ` · ping ${this.ping}`}`;
    this.time = 0;
    this.frames = 0;
    this.worst = 0;
  }
}
