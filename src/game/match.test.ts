import { describe, expect, it } from 'vitest';
import type { Side } from './court';
import { Match } from './match';

function play(m: Match, points: string): void {
  for (const c of points) m.point(c === 'n' ? 'near' : 'far');
}

describe('match scoring', () => {
  it('wins a game at 11 with a two-point lead', () => {
    const m = new Match();
    play(m, 'n'.repeat(10));
    expect(m.gamePoint).toBe('near');
    const r = m.point('near');
    expect(r.gameWinner).toBe('near');
    expect(r.matchWinner).toBe('near');
    expect(m.over).toBe(true);
  });

  it('goes to deuce at 10-10 and needs two clear points', () => {
    const m = new Match();
    play(m, 'nf'.repeat(10));
    expect(m.deuce).toBe(true);
    play(m, 'n');
    expect(m.over).toBe(false);
    play(m, 'f');
    expect(m.deuce).toBe(true);
    play(m, 'nn');
    expect(m.winner).toBe('near');
    expect(m.history[0]).toEqual({ near: 13, far: 11 });
  });

  it('stops at the cap: 15 at 11 points', () => {
    const m = new Match();
    play(m, 'nf'.repeat(14));
    expect(m.score).toEqual({ near: 14, far: 14 });
    const r = m.point('far');
    expect(r.gameWinner).toBe('far');
    expect(m.history[0]).toEqual({ near: 14, far: 15 });
  });

  it('caps a 21-point game at 30', () => {
    const m = new Match({ pointsToWin: 21, bestOf: 1 });
    play(m, 'nf'.repeat(29));
    expect(m.over).toBe(false);
    m.point('near');
    expect(m.history[0]).toEqual({ near: 30, far: 29 });
  });

  it('plays best of three and resets the score between games', () => {
    const m = new Match({ pointsToWin: 11, bestOf: 3 });
    play(m, 'n'.repeat(11));
    expect(m.games).toEqual({ near: 1, far: 0 });
    expect(m.score).toEqual({ near: 0, far: 0 });
    expect(m.over).toBe(false);
    play(m, 'f'.repeat(11));
    expect(m.server).toBe('far');
    play(m, 'n'.repeat(11));
    expect(m.winner).toBe('near');
    expect(m.history).toHaveLength(3);
  });

  it('gives the serve to the rally winner and picks the court by the server score', () => {
    const m = new Match(undefined, 'near');
    expect(m.court).toBe('right');
    m.point('near'); // 1-0, near serves from the left
    expect(m.server).toBe('near');
    expect(m.court).toBe('left');
    m.point('far'); // 1-1, far serves from the left
    expect(m.server).toBe('far' as Side);
    expect(m.court).toBe('left');
    m.point('far'); // 1-2, far serves from the right
    expect(m.court).toBe('right');
  });
});
