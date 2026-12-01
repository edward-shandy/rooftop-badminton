/**
 * Small seeded random generator (mulberry32), so rallies replay the same way in tests.
 * Its `state` can be read and set, so an online client can take over the server's.
 */
export interface Rng {
  (): number;
  state: number;
}

export function createRng(seed: number): Rng {
  const rng = (() => {
    rng.state = (rng.state + 0x6d2b79f5) >>> 0;
    let t = rng.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as Rng;
  rng.state = seed >>> 0;
  return rng;
}

export function range(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}
