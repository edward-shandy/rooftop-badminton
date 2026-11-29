// Adaptive resolution: watches how long frames take and steps the render resolution (the
// pixel ratio) down when the device cannot keep up, then tries a step back up after a
// stretch of smooth frames. A step up that brings the stutter back makes the next try wait
// twice as long, so a device on the edge does not flicker between two sizes.

/** Average frame time (ms) over a window above which the resolution steps down (< ~50 fps). */
export const DOWN_MS = 20;
/** Average frame time (ms) below which a window counts as smooth (>= ~57 fps). */
export const UP_MS = 17.5;
/** Seconds per measuring window. */
export const WINDOW = 2;
/** Seconds of smooth windows before the first step back up. */
export const FIRST_UP_WAIT = 10;
/** Frames longer than this (a tab switch, a load hitch) are ignored. */
const HITCH = 0.25;

export class AdaptiveResolution {
  private levels: number[] = [1];
  private level = 0;
  private time = 0;
  private sum = 0;
  private frames = 0;
  private smooth = 0;
  private upWait = FIRST_UP_WAIT;
  /** Seconds since the last step up; a quick fall back doubles the wait. */
  private sinceUp = Infinity;

  constructor(private readonly apply: (pixelRatio: number) => void) {}

  /** The allowed pixel ratios, best first; starts again at the best one. */
  setLevels(levels: number[]): void {
    this.levels = levels.length ? levels : [1];
    this.level = 0;
    this.upWait = FIRST_UP_WAIT;
    this.reset();
    this.smooth = 0;
    this.apply(this.levels[0]);
  }

  get pixelRatio(): number {
    return this.levels[this.level];
  }

  /** Feed every frame's real duration in seconds. */
  sample(dt: number): void {
    if (dt <= 0 || dt > HITCH) return;
    this.sinceUp += dt;
    this.time += dt;
    this.sum += dt;
    this.frames++;
    if (this.time < WINDOW) return;
    const avgMs = (this.sum / this.frames) * 1000;
    this.reset();
    if (avgMs > DOWN_MS) {
      this.smooth = 0;
      if (this.level < this.levels.length - 1) {
        if (this.sinceUp < WINDOW * 3) this.upWait *= 2;
        this.level++;
        this.apply(this.pixelRatio);
      }
    } else if (avgMs < UP_MS && this.level > 0) {
      this.smooth += WINDOW;
      if (this.smooth >= this.upWait) {
        this.smooth = 0;
        this.level--;
        this.sinceUp = 0;
        this.apply(this.pixelRatio);
      }
    } else this.smooth = 0;
  }

  private reset(): void {
    this.time = 0;
    this.sum = 0;
    this.frames = 0;
  }
}

/**
 * Pixel ratios to try for a graphics setting, best first. High starts at the screen's own
 * ratio capped at 1.5; Low starts at 1. Both may drop below 1 on a struggling device.
 */
export function resolutionLevels(quality: 'high' | 'low', devicePixelRatio: number): number[] {
  const top = quality === 'low' ? 1 : Math.max(1, Math.min(devicePixelRatio, 1.5));
  const steps = quality === 'low' ? [0.85, 0.7] : [1.25, 1, 0.85];
  return [top, ...steps.filter((s) => s < top - 0.01)];
}
