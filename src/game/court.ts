// Court geometry and line rules. Pure logic: no Three.js imports in src/game.
import data from '../../shared/court.json';

export const COURT = data.court;
export const ROOF = data.roof;

/** Half the court length: the back lines sit at z = ±HALF_LENGTH. */
export const HALF_LENGTH = COURT.length / 2;

export type Side = 'near' | 'far';

/** Which half a point on the floor belongs to. The near half faces the camera (z > 0). */
export function sideOf(z: number): Side {
  return z >= 0 ? 'near' : 'far';
}

/**
 * Whether a shuttle landing at (x, z) is in. Lines count as in, so the boundary is the
 * outer edge of each line. Singles uses the inner sidelines and the full length.
 */
export function isIn(x: number, z: number, mode: 'singles' | 'doubles' = 'singles'): boolean {
  const halfWidth = (mode === 'singles' ? COURT.widthSingles : COURT.widthDoubles) / 2;
  return Math.abs(x) <= halfWidth && Math.abs(z) <= HALF_LENGTH;
}
