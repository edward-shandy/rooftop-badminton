import { describe, expect, it } from 'vitest';
import { AdaptiveResolution, FIRST_UP_WAIT, resolutionLevels, WINDOW } from './adaptive';

/** Runs `seconds` of frames that each take `ms`. */
function run(a: AdaptiveResolution, ms: number, seconds: number): void {
  for (let t = 0; t < seconds; t += ms / 1000) a.sample(ms / 1000);
}

describe('adaptive resolution', () => {
  it('lists levels best first', () => {
    expect(resolutionLevels('high', 2)).toEqual([1.5, 1.25, 1, 0.85]);
    expect(resolutionLevels('high', 1)).toEqual([1, 0.85]);
    expect(resolutionLevels('low', 3)).toEqual([1, 0.85, 0.7]);
  });

  it('holds the best level while frames are smooth', () => {
    const applied: number[] = [];
    const a = new AdaptiveResolution((p) => applied.push(p));
    a.setLevels([1.5, 1.25, 1]);
    run(a, 16.7, 30);
    expect(a.pixelRatio).toBe(1.5);
    expect(applied).toEqual([1.5]);
  });

  it('steps down while slow, one window at a time, and stops at the bottom', () => {
    const a = new AdaptiveResolution(() => {});
    a.setLevels([1.5, 1.25, 1]);
    run(a, 30, WINDOW + 0.1);
    expect(a.pixelRatio).toBe(1.25);
    run(a, 30, WINDOW * 5);
    expect(a.pixelRatio).toBe(1);
  });

  it('steps back up after a smooth stretch, and waits longer after a failed try', () => {
    const a = new AdaptiveResolution(() => {});
    a.setLevels([1.5, 1.25]);
    run(a, 30, WINDOW + 0.1);
    expect(a.pixelRatio).toBe(1.25);
    run(a, 16, FIRST_UP_WAIT + WINDOW);
    expect(a.pixelRatio).toBe(1.5);
    // Too slow again straight away: down, and the next try needs twice the wait.
    run(a, 30, WINDOW + 0.1);
    expect(a.pixelRatio).toBe(1.25);
    run(a, 16, FIRST_UP_WAIT + WINDOW);
    expect(a.pixelRatio).toBe(1.25);
    run(a, 16, FIRST_UP_WAIT + WINDOW);
    expect(a.pixelRatio).toBe(1.5);
  });

  it('ignores hitches such as a tab switch', () => {
    const a = new AdaptiveResolution(() => {});
    a.setLevels([1.5, 1]);
    for (let i = 0; i < 20; i++) a.sample(0.5);
    expect(a.pixelRatio).toBe(1.5);
  });
});
