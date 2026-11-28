import { describe, expect, it } from 'vitest';
import { Ai, type AiLevel } from './ai';
import { Game } from './game';
import { Rally, type PlayerInput, type RallyEvent } from './rally';
import { SIM_DT } from './shuttle';

const idle: PlayerInput = { move: { x: 0, forward: 0, run: false }, presses: [] };

/** Runs a practice rally for `seconds`, with the practice partner on the far side. */
function run(rally: Rally, seconds: number, nearLevel: AiLevel | null = null): RallyEvent[] {
  const far = new Ai('far', 'practice', 5);
  const near = nearLevel ? new Ai('near', nearLevel, 9) : null;
  const events: RallyEvent[] = [];
  for (let t = 0; t < seconds; t += SIM_DT) {
    const n = near ? near.step(rally, SIM_DT) : idle;
    rally.step(SIM_DT, n, far.step(rally, SIM_DT));
    events.push(...rally.drain());
  }
  return events;
}

const press = (rally: Rally, button: 'power' | 'soft') => {
  rally.step(SIM_DT, { ...idle, presses: [button] }, idle);
};

describe('rally', () => {
  it('waits for the serve, then puts the shuttle in play', () => {
    const rally = new Rally(1);
    run(rally, 1);
    expect(rally.phase).toBe('serve');
    press(rally, 'power');
    expect(rally.phase).toBe('play');
    expect(rally.hits).toBe(1);
    expect(rally.drain().some((e) => e.type === 'hit' && e.shot === 'serveHigh')).toBe(true);
  });

  it('has the practice partner return a serve and win the point when nobody hits back', () => {
    const rally = new Rally(2);
    press(rally, 'power');
    rally.drain();
    const events = run(rally, 8);
    const hits = events.filter((e) => e.type === 'hit');
    expect(hits[0]).toMatchObject({ side: 'far', quality: 'perfect' });
    expect(events.find((e) => e.type === 'land')).toMatchObject({ side: 'near', reason: 'in', winner: 'far' });
  });

  it('keeps a long rally going between two practice partners', () => {
    const rally = new Rally(3);
    press(rally, 'power');
    const events = run(rally, 25, 'practice');
    const firstLand = events.findIndex((e) => e.type === 'land');
    const hits = events.slice(0, firstLand === -1 ? undefined : firstLand).filter((e) => e.type === 'hit');
    expect(hits.length).toBeGreaterThanOrEqual(8);
  });

  it('whiffs a swing that is nowhere near the shuttle', () => {
    const rally = new Rally(4);
    press(rally, 'power');
    press(rally, 'power');
    const events = run(rally, 0.3);
    expect(events.some((e) => e.type === 'whiff' && e.side === 'near')).toBe(true);
  });

  it('places both players in their service courts and keeps them still until the serve', () => {
    const rally = new Rally(5);
    rally.startPoint('far', 'left');
    // Far serves from its left court: far's left is +x; the receiver stands diagonally.
    expect(rally.players.far.x).toBeGreaterThan(0);
    expect(rally.players.near.x).toBeLessThan(0);
    const x0 = rally.players.near.x;
    rally.step(SIM_DT, { move: { x: 1, forward: 0, run: true }, presses: [] }, idle);
    expect(rally.players.near.x).toBe(x0);
  });

  it('calls a serve into the wrong court a fault', () => {
    const rally = new Rally(6);
    rally.startPoint('near', 'right');
    rally.players.near.x = -0.9; // standing in the wrong court sends it to the wrong box
    rally.step(SIM_DT, idle, idle); // the shuttle moves to the server's hand
    press(rally, 'soft');
    const events = run(rally, 4);
    const land = events.find((e) => e.type === 'land');
    expect(land).toMatchObject({ reason: 'fault', winner: 'far' });
  });
});

describe('match against the computer', () => {
  /** Plays a whole match with an AI on the near side too; returns points won per side. */
  function playMatch(nearLevel: AiLevel, farLevel: 'easy' | 'normal' | 'hard', seed: number) {
    const game = new Game({ mode: 'match', level: farLevel, match: { pointsToWin: 11, bestOf: 1 } }, seed);
    const near = new Ai('near', nearLevel, seed + 100);
    const points = { near: 0, far: 0 };
    for (let t = 0; t < 900 && game.state !== 'over'; t += SIM_DT) {
      game.step(SIM_DT, near.step(game.rally, SIM_DT));
      for (const e of game.drain()) if (e.type === 'point') points[e.winner]++;
    }
    return { game, points };
  }

  it('plays a full match to a legal result', () => {
    const { game, points } = playMatch('normal', 'normal', 3);
    expect(game.state).toBe('over');
    const m = game.match!;
    expect(m.winner).not.toBeNull();
    const final = m.history[0];
    const w = final[m.winner!];
    const l = final[m.winner === 'near' ? 'far' : 'near'];
    expect(w === 15 || (w >= 11 && w - l >= 2)).toBe(true);
    expect(points.near + points.far).toBe(final.near + final.far);
  });

  it('makes the hard level win more points than the easy level against the same opponent', () => {
    let easyShare = 0;
    let hardShare = 0;
    for (const seed of [1, 2, 3]) {
      const e = playMatch('normal', 'easy', seed).points;
      const h = playMatch('normal', 'hard', seed).points;
      easyShare += e.far / (e.near + e.far);
      hardShare += h.far / (h.near + h.far);
    }
    expect(hardShare).toBeGreaterThan(easyShare + 0.3);
  });
});
