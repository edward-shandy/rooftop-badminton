import { describe, expect, it } from 'vitest';
import { createFeederMemory, stepFeeder } from './feeder';
import { Rally, type PlayerInput, type RallyEvent } from './rally';
import { createRng } from './rng';
import { SIM_DT } from './shuttle';

const idle: PlayerInput = { move: { x: 0, forward: 0, run: false }, presses: [] };

/** Runs the rally for `seconds`, with an optional bot playing the near side. */
function run(rally: Rally, seconds: number, nearBot = false, seed = 11): RallyEvent[] {
  const mem = createFeederMemory();
  const rng = createRng(seed);
  const events: RallyEvent[] = [];
  for (let t = 0; t < seconds; t += SIM_DT) {
    const near = nearBot ? stepFeeder(rally, 'near', mem, rng, SIM_DT) : idle;
    rally.step(SIM_DT, near);
    events.push(...rally.drain());
  }
  return events;
}

const serve = (rally: Rally, button: 'power' | 'soft') => {
  rally.step(SIM_DT, { move: idle.move, presses: [button] });
};

describe('rally', () => {
  it('waits for the serve, then puts the shuttle in play', () => {
    const rally = new Rally(1);
    run(rally, 1);
    expect(rally.phase).toBe('serve');
    serve(rally, 'power');
    expect(rally.phase).toBe('play');
    expect(rally.hits).toBe(1);
    expect(rally.drain().some((e) => e.type === 'hit' && e.shot === 'serveHigh')).toBe(true);
  });

  it('has the feeder return a serve and wins the point when nobody hits back', () => {
    const rally = new Rally(2);
    serve(rally, 'power');
    rally.drain();
    const events = run(rally, 8);
    const hits = events.filter((e) => e.type === 'hit');
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]).toMatchObject({ side: 'far', quality: 'perfect' });
    const land = events.find((e) => e.type === 'land');
    expect(land).toMatchObject({ side: 'near', reason: 'in', winner: 'far' });
  });

  it('keeps a long rally going when both sides are played by the feeder', () => {
    const rally = new Rally(3);
    serve(rally, 'power');
    const events = run(rally, 25, true);
    const firstLand = events.findIndex((e) => e.type === 'land');
    const hits = events.slice(0, firstLand === -1 ? undefined : firstLand).filter((e) => e.type === 'hit');
    expect(hits.length).toBeGreaterThanOrEqual(8);
  });

  it('whiffs a swing that is nowhere near the shuttle', () => {
    const rally = new Rally(4);
    serve(rally, 'power');
    rally.step(SIM_DT, { move: idle.move, presses: ['power'] });
    const events = run(rally, 0.3);
    expect(events.some((e) => e.type === 'whiff' && e.side === 'near')).toBe(true);
  });

  it('serves again after the point', () => {
    const rally = new Rally(5);
    serve(rally, 'soft');
    const events = run(rally, 12);
    expect(events.some((e) => e.type === 'land')).toBe(true);
    expect(events.some((e) => e.type === 'serveReady')).toBe(true);
    expect(rally.phase).toBe('serve');
    expect(rally.hits).toBe(0);
  });
});
