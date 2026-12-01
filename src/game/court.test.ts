import { describe, expect, it } from 'vitest';
import { COURT, HALF_LENGTH, isIn, isInServiceCourt, serviceCourtSign, sideOf } from './court';
import { clampToHalf, createPlayer, stepPlayer } from './player';

describe('court', () => {
  it('uses regulation badminton sizes', () => {
    expect(COURT.length).toBe(13.4);
    expect(COURT.widthDoubles).toBe(6.1);
    expect(COURT.widthSingles).toBe(5.18);
    expect(COURT.netHeightPost).toBe(1.55);
  });

  it('counts the lines as in', () => {
    expect(isIn(0, 0)).toBe(true);
    expect(isIn(COURT.widthSingles / 2, HALF_LENGTH)).toBe(true);
    expect(isIn(COURT.widthSingles / 2 + 0.01, 0)).toBe(false);
    expect(isIn(0, -HALF_LENGTH - 0.01)).toBe(false);
  });

  it('uses the wider sidelines in doubles', () => {
    const x = (COURT.widthSingles + COURT.widthDoubles) / 4;
    expect(isIn(x, 0, 'singles')).toBe(false);
    expect(isIn(x, 0, 'doubles')).toBe(true);
  });

  it('puts the near half towards the camera', () => {
    expect(sideOf(3)).toBe('near');
    expect(sideOf(-3)).toBe('far');
  });
});

describe('player movement', () => {
  it('starts near the back of its own half', () => {
    expect(createPlayer('near').z).toBeGreaterThan(4);
    expect(createPlayer('far').z).toBeLessThan(-4);
  });

  it('moves towards the net when going forward', () => {
    const p = createPlayer('near');
    const z0 = p.z;
    stepPlayer(p, { x: 0, forward: 1, run: false }, 0.5);
    expect(p.z).toBeLessThan(z0);
  });

  it('runs faster than it walks and does not speed up on diagonals', () => {
    const walk = createPlayer('near');
    const run = createPlayer('near');
    stepPlayer(walk, { x: 1, forward: 0, run: false }, 0.1);
    stepPlayer(run, { x: 1, forward: 0, run: true }, 0.1);
    expect(run.x).toBeGreaterThan(walk.x);

    const diag = createPlayer('near');
    const z0 = diag.z;
    stepPlayer(diag, { x: 1, forward: 1, run: false }, 0.1);
    expect(Math.hypot(diag.x, diag.z - z0)).toBeCloseTo(walk.x, 5);
  });

  it('never crosses the net', () => {
    const near = createPlayer('near');
    near.z = -5;
    clampToHalf(near);
    expect(near.z).toBeGreaterThan(0);

    const far = createPlayer('far');
    far.z = 5;
    clampToHalf(far);
    expect(far.z).toBeLessThan(0);
  });
});

describe('service courts', () => {
  it('puts the near right court at +x and the far right court at -x', () => {
    expect(serviceCourtSign('near', 'right')).toBe(1);
    expect(serviceCourtSign('far', 'right')).toBe(-1);
    expect(serviceCourtSign('far', 'left')).toBe(1);
  });

  it('accepts a serve only in the right service court', () => {
    // Near serves from the right court into the far right court (x < 0).
    expect(isInServiceCourt(-1, -4, 'far', 'right')).toBe(true);
    expect(isInServiceCourt(1, -4, 'far', 'right')).toBe(false);
    expect(isInServiceCourt(-1, -1.5, 'far', 'right')).toBe(false); // short of the line
    expect(isInServiceCourt(-1, -6.8, 'far', 'right')).toBe(false); // long
    expect(isInServiceCourt(-2.7, -4, 'far', 'right')).toBe(false); // wide in singles
    expect(isInServiceCourt(1, 4, 'near', 'right')).toBe(true);
  });
});

describe('doubles service court', () => {
  it('is wider than singles and stops at the doubles long service line', () => {
    const half = HALF_LENGTH;
    // Between the singles and doubles sidelines: out in singles, in for doubles.
    const x = (COURT.widthSingles + COURT.widthDoubles) / 4;
    expect(isInServiceCourt(x, 4, 'near', 'right')).toBe(false);
    expect(isInServiceCourt(x, 4, 'near', 'right', true)).toBe(true);
    // Between the doubles long service line and the back line: in singles only.
    const z = half - COURT.longServiceDoublesFromBack / 2;
    expect(isInServiceCourt(1, z, 'near', 'right')).toBe(true);
    expect(isInServiceCourt(1, z, 'near', 'right', true)).toBe(false);
  });
});
