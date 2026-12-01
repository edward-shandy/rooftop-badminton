import { describe, expect, it } from 'vitest';
import { Ai } from './ai';
import { Game, type GameEvent } from './game';
import { Rally } from './rally';
import { SIM_DT } from './shuttle';
import { PATIENCE, Tutorial } from './tutorial';

const still = { x: 0, forward: 0, run: false };
const walk = { x: 1, forward: 0, run: false };
const hit = (shot: string, quality = 'good'): GameEvent => ({ type: 'hit', side: 'near', slot: 0, shot, quality, at: { x: 0, y: 1, z: 3 } }) as GameEvent;

describe('tutorial', () => {
  it('walks through the steps as the player does each thing', () => {
    const t = new Tutorial();
    expect(t.step).toBe('move');
    t.update(0.5, walk, []);
    expect(t.step).toBe('move');
    expect(t.update(0.5, walk, [])).toBe(true);
    expect(t.step).toBe('serve');
    t.update(0.1, still, [hit('serveHigh', 'perfect')]);
    expect(t.step).toBe('return');
    t.update(0.1, still, [hit('clear')]);
    expect(t.tip).toBe('nice');
    t.update(0.1, still, [hit('drop')]);
    expect(t.step).toBe('perfect');
    t.update(0.1, still, [hit('clear', 'perfect')]);
    expect(t.step).toBe('shots');
    t.update(0.1, still, [hit('smash')]);
    expect(t.step).toBe('done');
  });

  it('does not count serves as returns, and moves on after enough tries', () => {
    const t = new Tutorial();
    t.step = 'return';
    t.update(0.1, still, [hit('serveShort'), hit('serveHigh')]);
    expect(t.step).toBe('return');
    t.step = 'perfect';
    for (let i = 0; i < PATIENCE - 1; i++) t.update(0.1, still, [hit('clear', 'good')]);
    expect(t.step).toBe('perfect');
    t.update(0.1, still, [hit('clear', 'weak')]);
    expect(t.step).toBe('shots');
  });

  it('notes misses and lost points', () => {
    const t = new Tutorial();
    t.step = 'return';
    t.update(0.1, still, [{ type: 'whiff', side: 'near', slot: 0 }]);
    expect(t.tip).toBe('whiff');
    t.update(0.1, still, [{ type: 'land', at: { x: 0, z: 3 }, reason: 'in', side: 'near', winner: 'far' }]);
    expect(t.tip).toBe('lost');
    t.update(0.1, still, []);
    expect(t.tip).toBe(null);
  });
});

describe('timing guide', () => {
  it('points at a moment ahead, and pressing its button then hits well', () => {
    const g = new Game({ mode: 'practice', level: 'easy', match: { pointsToWin: 11, bestOf: 1 } }, 3);
    g.step(SIM_DT, { move: still, presses: ['power'] });
    const qualities: string[] = [];
    for (let t = 0; t < 12; t += SIM_DT) {
      const r = g.rally;
      const guide = r.timingGuide('near');
      // Walk the racket to where the shuttle can be met (or to its landing spot), and
      // press the guide's button when it says now.
      const target = guide ? guide.at : r.flight && r.lastHitter === 'far' ? r.flight.landing : null;
      let move = still;
      if (target && !(guide && guide.quality === 'perfect')) {
        const c = r.column('near');
        const dx = target.x - c.x;
        const dz = target.z - c.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.1) move = { x: dx / d, forward: -dz / d, run: d > 1 };
      }
      const presses = guide && guide.in <= SIM_DT / 2 && !r.swings.near ? [guide.button] : [];
      g.step(SIM_DT, { move, presses });
      for (const e of g.drain()) if (e.type === 'hit' && e.side === 'near' && !e.shot.startsWith('serve')) qualities.push(e.quality);
    }
    expect(qualities.length).toBeGreaterThanOrEqual(2);
    expect(qualities.filter((q) => q === 'perfect').length).toBeGreaterThanOrEqual(1);
  });

  it('is empty while serving and after the player has just hit', () => {
    const r = new Rally(1);
    expect(r.timingGuide('near')).toBeNull();
    r.step(SIM_DT, { move: still, presses: ['power'] }, { move: still, presses: [] });
    expect(r.timingGuide('near')).toBeNull();
    // The far side has something coming.
    void new Ai('far', 'practice', 1);
    expect(r.timingGuide('far')).not.toBeNull();
  });
});
