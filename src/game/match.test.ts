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

describe('doubles serving order (BWF)', () => {
  /** Who serves to whom, as "near0>far0 R". */
  const turn = (m: Match) => `${m.server}${m.serverSlot}>${m.server === 'near' ? 'far' : 'near'}${m.receiverSlot} ${m.court === 'right' ? 'R' : 'L'}`;

  it('keeps the server while the serving side scores, swapping courts each time', () => {
    const m = new Match({ pointsToWin: 21, bestOf: 1 }, 'near', true);
    expect(turn(m)).toBe('near0>far0 R');
    m.point('near');
    expect(turn(m)).toBe('near0>far1 L');
    m.point('near');
    expect(turn(m)).toBe('near0>far0 R');
  });

  it('hands the serve over without anyone changing court, the score picking the server', () => {
    const m = new Match({ pointsToWin: 21, bestOf: 1 }, 'near', true);
    m.point('near'); // 1-0: near0 moves to the left court
    m.point('far'); // 1-1: far serves from its left court, where slot 1 stands
    expect(turn(m)).toBe('far1>near0 L');
    m.point('far'); // 1-2: far1 crosses to the right
    expect(turn(m)).toBe('far1>near1 R');
    m.point('near'); // 2-2: near serves from the right, where slot 1 stands now
    expect(turn(m)).toBe('near1>far1 R'); // far1 has been in far's right court since 1-2
  });

  it('starts every game with slot 0 in the right court, and singles always uses slot 0', () => {
    const m = new Match({ pointsToWin: 11, bestOf: 3 }, 'near', true);
    play(m, 'nnnfn' + 'n'.repeat(7));
    expect(m.games.near).toBe(1);
    expect(m.rightCourt).toEqual({ near: 0, far: 0 });
    const s = new Match();
    play(s, 'nfnnf');
    expect([s.serverSlot, s.receiverSlot]).toEqual([0, 0]);
  });
});
