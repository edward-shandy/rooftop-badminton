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

/** Which half of a side the right/left service court is in: sign of x. */
export function serviceCourtSign(side: Side, court: 'right' | 'left'): number {
  // The near player faces -z, so their right is +x; the far player's right is -x.
  const right = side === 'near' ? 1 : -1;
  return court === 'right' ? right : -right;
}

/**
 * Whether a serve landing at (x, z) is in the receiver's service court: past the short
 * service line and on the court's half of the centre line. Singles: long and narrow (back
 * line, singles sideline). Doubles: short and wide (the doubles long service line 0.76 m in
 * from the back, doubles sideline). Lines count as in.
 */
export function isInServiceCourt(x: number, z: number, receiver: Side, court: 'right' | 'left', doubles = false): boolean {
  if (sideOf(z) !== receiver) return false;
  const depth = Math.abs(z);
  const back = doubles ? HALF_LENGTH - COURT.longServiceDoublesFromBack : HALF_LENGTH;
  if (depth < COURT.shortServiceFromNet || depth > back) return false;
  const s = serviceCourtSign(receiver, court);
  const halfWidth = (doubles ? COURT.widthDoubles : COURT.widthSingles) / 2;
  return x * s >= -COURT.lineWidth / 2 && Math.abs(x) <= halfWidth;
}
