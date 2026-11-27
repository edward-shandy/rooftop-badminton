import { describe, expect, it } from 'vitest';
import { HALF_LENGTH } from './court';
import { createRng } from './rng';
import { chooseShot, contactDistance, gradeContact, idealHeight, planShot, racketColumn, type ShotType } from './shots';
import { positionAfter, simulateFlight, solveLaunch, stepFlight, TERMINAL_SPEED, v3 } from './shuttle';

describe('shuttle flight', () => {
  it('falls at its terminal speed', () => {
    const pos = v3(0, 50, 3);
    const vel = v3();
    for (let i = 0; i < 120 * 4; i++) stepFlight(pos, vel);
    expect(-vel.y).toBeCloseTo(TERMINAL_SPEED, 1);
  });

  it('loses most of a fast start within a second', () => {
    const pos = v3(0, 2, 6);
    const vel = v3(0, 0, -60);
    for (let i = 0; i < 120; i++) stepFlight(pos, vel);
    expect(Math.hypot(vel.x, vel.y, vel.z)).toBeLessThan(12);
  });

  it('predicts exactly where a stepped shuttle lands', () => {
    const pos = v3(0.5, 2.2, 5);
    const vel = v3(-1, 14, -22);
    const flight = simulateFlight(pos, vel);
    const p = positionAfter(pos, vel, flight.time - 1 / 120);
    expect(Math.hypot(p.x - flight.landing.x, p.z - flight.landing.z)).toBeLessThan(0.15);
  });

  it('stops at the net when it is hit too low', () => {
    const flight = simulateFlight(v3(0, 1.0, 2), v3(0, 0.5, -12));
    expect(flight.hitNet).toBe(true);
    expect(flight.landing.z).toBeGreaterThan(0);
  });
});

describe('shot solver', () => {
  it('lands a clear deep in the far court over the net', () => {
    const from = v3(0.4, 1.9, 5.2);
    const target = { x: -1.5, z: -6.0 };
    const l = solveLaunch(from, target, { pitches: [52, 44, 60], maxSpeed: 70, netMargin: 0.6 });
    expect(l.error).toBeLessThan(0.25);
    expect(l.netMargin).toBeGreaterThan(0.6);
    const f = simulateFlight(from, l.vel);
    expect(f.hitNet).toBe(false);
    expect(f.landing.z).toBeLessThan(-5.5);
  });

  it('finds a drop from the back court that still clears the net', () => {
    const from = v3(0, 1.8, 5.8);
    const l = solveLaunch(from, { x: 0.5, z: -1.6 }, { pitches: [16, 24, 32, 10, 42, 52], maxSpeed: 40, netMargin: 0.15 });
    expect(l.error).toBeLessThan(0.25);
    expect(simulateFlight(from, l.vel).hitNet).toBe(false);
  });

  const shots: ShotType[] = ['clear', 'smash', 'drop', 'net'];
  for (const shot of shots) {
    it(`plays a perfect ${shot} into the far half`, () => {
      const rng = createRng(3);
      const from = shot === 'smash' ? v3(0, 2.5, 4) : shot === 'net' ? v3(0, 1.0, 1.6) : v3(0, 1.6, 5);
      for (let i = 0; i < 20; i++) {
        const plan = planShot(shot, from, 'near', 'perfect', i % 3 - 1, rng);
        const f = simulateFlight(from, plan.vel);
        expect(f.hitNet).toBe(false);
        expect(f.landing.z).toBeLessThan(0);
        expect(f.landing.z).toBeGreaterThan(-HALF_LENGTH);
        expect(Math.abs(f.landing.x)).toBeLessThan(2.59);
      }
    });
  }

  it('lets the far player hit back towards the camera', () => {
    const plan = planShot('clear', v3(0, 1.6, -5), 'far', 'perfect', null, createRng(1));
    const f = simulateFlight(v3(0, 1.6, -5), plan.vel);
    expect(f.landing.z).toBeGreaterThan(4.5);
  });

  it('serves diagonally', () => {
    const from = v3(1, 1.0, 3);
    const plan = planShot('serveShort', from, 'near', 'good', null, createRng(2));
    expect(plan.target.x).toBeLessThan(0);
    expect(simulateFlight(from, plan.vel).hitNet).toBe(false);
  });
});

describe('contact', () => {
  it('grades contact by distance from the racket column', () => {
    const col = racketColumn(0, 5, 'near');
    expect(gradeContact(contactDistance(v3(col.x, 1.5, col.z), col, false))).toBe('perfect');
    expect(gradeContact(contactDistance(v3(col.x + 0.5, 1.5, col.z), col, false))).toBe('good');
    expect(gradeContact(contactDistance(v3(col.x + 1.0, 1.5, col.z), col, false))).toBe('weak');
    expect(gradeContact(contactDistance(v3(col.x + 2, 1.5, col.z), col, false))).toBeNull();
  });

  it('reaches higher when jumping', () => {
    const col = racketColumn(0, 5, 'near');
    const high = v3(col.x, 2.8, col.z);
    expect(gradeContact(contactDistance(high, col, false))).not.toBe('perfect');
    expect(gradeContact(contactDistance(high, col, true))).toBe('perfect');
  });

  it('needs timing: a shuttle falling through the racket is perfect only for a short moment', () => {
    const col = racketColumn(0, 5, 'near');
    const pos = v3(col.x, 6, col.z);
    const vel = v3();
    let perfect = 0;
    let reachable = 0;
    while (pos.y > 0) {
      stepFlight(pos, vel);
      const g = gradeContact(contactDistance(pos, col, false, idealHeight('power', false, pos.z)));
      if (g === 'perfect') perfect++;
      if (g) reachable++;
    }
    expect(perfect / 120).toBeGreaterThan(0.1);
    expect(perfect / 120).toBeLessThan(0.22);
    expect(reachable).toBeGreaterThan(perfect * 2);
  });

  it('picks smash for a high power hit and net shot for a soft hit near the net', () => {
    expect(chooseShot('power', v3(0, 2.4, 4))).toBe('smash');
    expect(chooseShot('power', v3(0, 1.2, 4))).toBe('clear');
    expect(chooseShot('soft', v3(0, 1.0, 1.5))).toBe('net');
    expect(chooseShot('soft', v3(0, 1.8, 5))).toBe('drop');
  });
});
