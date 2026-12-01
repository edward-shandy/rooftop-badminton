import { describe, expect, it } from 'vitest';
import { Ai, HUMAN_BIAS } from './ai';
import { serviceCourtSign, type Side } from './court';
import { Game, type GameEvent } from './game';
import type { Level } from './game';
import { Rally } from './rally';
import { SIM_DT } from './shuttle';

/** Plays doubles matches with an AI standing in for the human; returns every event. */
function play(level: Level, seeds: number[]): { events: GameEvent[]; games: Game[] } {
  const events: GameEvent[] = [];
  const games: Game[] = [];
  for (const seed of seeds) {
    const g = new Game({ mode: 'match', level, match: { pointsToWin: 21, bestOf: 1 }, format: 'doubles' }, seed);
    const me = new Ai('near', 'normal', seed + 500, 0, -HUMAN_BIAS);
    for (let t = 0; t < 900 && g.state !== 'over'; t += SIM_DT) {
      g.step(SIM_DT, me.step(g.rally, SIM_DT));
      events.push(...g.drain());
    }
    games.push(g);
  }
  return { events, games };
}

const nearShare = (events: GameEvent[]) => {
  const points = events.filter((e) => e.type === 'point');
  return points.filter((e) => e.type === 'point' && e.winner === 'near').length / points.length;
};

describe('doubles', () => {
  it('places server and receiver diagonally, partners in the other half further back', () => {
    const r = new Rally(1, 2);
    r.startPoint('near', 'left', 1, 0);
    const [near0, near1] = r.teams.near;
    const [far0, far1] = r.teams.far;
    expect(Math.sign(near1.x)).toBe(serviceCourtSign('near', 'left'));
    expect(Math.sign(far0.x)).toBe(serviceCourtSign('far', 'left'));
    expect(Math.sign(near0.x)).toBe(-Math.sign(near1.x));
    expect(Math.abs(near0.z)).toBeGreaterThan(Math.abs(near1.z));
    expect(Math.abs(far1.z)).toBeGreaterThan(Math.abs(far0.z));
    // Only the server's press serves.
    r.step(SIM_DT, [{ move: { x: 0, forward: 0, run: false }, presses: ['power'] }], []);
    expect(r.phase).toBe('serve');
    r.step(SIM_DT, [{ move: { x: 0, forward: 0, run: false }, presses: [] }, { move: { x: 0, forward: 0, run: false }, presses: ['power'] }], []);
    expect(r.phase).toBe('play');
  });

  const { events, games } = play('normal', [1, 2, 3, 4, 5, 6]);

  it('plays whole matches with real rallies and no serve faults', () => {
    expect(games.every((g) => g.state === 'over')).toBe(true);
    const points = events.filter((e) => e.type === 'point');
    const hits = events.filter((e) => e.type === 'hit');
    expect(hits.length / points.length).toBeGreaterThan(4);
    expect(points.some((e) => e.type === 'point' && e.reason === 'fault')).toBe(false);
  });

  it('never lets one team hit twice in a row, and both partners play', () => {
    let last: Side | null = null;
    const bySlot: Record<string, number> = {};
    for (const e of events) {
      if (e.type === 'serveReady') last = null;
      if (e.type !== 'hit') continue;
      expect(e.side).not.toBe(last);
      last = e.side;
      bySlot[e.side + e.slot] = (bySlot[e.side + e.slot] ?? 0) + 1;
    }
    for (const side of ['near', 'far']) {
      const team = bySlot[side + 0] + bySlot[side + 1];
      expect(bySlot[side + 0] / team).toBeGreaterThan(0.25);
      expect(bySlot[side + 1] / team).toBeGreaterThan(0.25);
    }
  });

  it('gets harder with the level', () => {
    const easy = nearShare(play('easy', [1, 2, 3, 4]).events);
    const hard = nearShare(play('hard', [1, 2, 3, 4]).events);
    const normal = nearShare(events);
    expect(easy).toBeGreaterThan(normal);
    expect(normal).toBeGreaterThan(hard);
  });
});
