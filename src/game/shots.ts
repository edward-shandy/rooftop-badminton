// Shot types, how a button press becomes a shot, and how well it was hit.
// Pure logic: no Three.js imports in src/game.

import { COURT, type Side } from './court';
import { range, type Rng } from './rng';
import { solveLaunch, type Vec3 } from './shuttle';

/** `power` is the Z key (clear or smash), `soft` is the X key (drop or net shot). */
export type Button = 'power' | 'soft';
export type ShotType = 'clear' | 'smash' | 'drop' | 'net' | 'serveHigh' | 'serveShort';
export type Quality = 'perfect' | 'good' | 'weak';

/** Seconds from the key press to racket contact. Press a beat before the shuttle arrives. */
export const CONTACT_DELAY = 15 / 120;
/** Seconds the whole swing animation lasts; no new swing until it ends. */
export const SWING_TIME = 0.34;

/** The racket sweeps a vertical column beside and slightly ahead of the player. */
export const RACKET_SIDE = 0.38;
export const RACKET_AHEAD = 0.32;
export const RACKET_LOW = 0.2;
export const RACKET_HIGH = 2.25;
/** Jumping for a smash raises the top of the column to this. */
export const RACKET_JUMP_HIGH = 2.95;

/** Contact distance from the racket column for each grade, metres. */
export const PERFECT_DIST = 0.32;
export const GOOD_DIST = 0.72;
export const REACH_DIST = 1.15;

/** Smash needs contact at least this high. */
export const SMASH_MIN_HEIGHT = 1.85;
/** A soft shot played this close to the net becomes a net shot. */
const NET_ZONE = 2.7;

/** Where the racket column stands for a player at (x, z) on a given side. */
export function racketColumn(x: number, z: number, side: Side): { x: number; z: number } {
  // The near player's right hand is +x and they face -z; the far player is mirrored.
  const s = side === 'near' ? 1 : -1;
  return { x: x + RACKET_SIDE * s, z: z - RACKET_AHEAD * s };
}

/**
 * How much being above or below the ideal contact height counts, compared with being off
 * to the side. A falling shuttle drops ~6.7 m/s, so with PERFECT_DIST this gives a perfect
 * window of roughly 0.15 s: the timing of the key press matters, not just the footwork.
 */
const HEIGHT_WEIGHT = 0.6;

/** Best contact height for a swing: overhead for power, lower for soft, lowest at the net. */
export function idealHeight(button: Button, jump: boolean, z: number): number {
  if (button === 'power') return jump ? 2.6 : 1.8;
  return Math.abs(z) <= NET_ZONE ? 0.9 : 1.5;
}

/**
 * Distance from the shuttle to the racket's sweet spot: sideways from the racket column,
 * plus (weighted) how far it is from the ideal height, plus a penalty for being outside the
 * height the racket can reach at all.
 */
export function contactDistance(
  shuttle: Vec3,
  column: { x: number; z: number },
  jump: boolean,
  ideal = jump ? 2.6 : 1.8,
): number {
  const top = jump ? RACKET_JUMP_HIGH : RACKET_HIGH;
  const outside = shuttle.y < RACKET_LOW ? RACKET_LOW - shuttle.y : shuttle.y > top ? shuttle.y - top : 0;
  const dy = Math.abs(shuttle.y - ideal) * HEIGHT_WEIGHT + outside;
  return Math.hypot(shuttle.x - column.x, shuttle.z - column.z, dy);
}

export function gradeContact(distance: number): Quality | null {
  if (distance <= PERFECT_DIST) return 'perfect';
  if (distance <= GOOD_DIST) return 'good';
  if (distance <= REACH_DIST) return 'weak';
  return null;
}

export function chooseShot(button: Button, contact: Vec3): ShotType {
  if (button === 'power') return contact.y >= SMASH_MIN_HEIGHT ? 'smash' : 'clear';
  return Math.abs(contact.z) <= NET_ZONE ? 'net' : 'drop';
}

interface ShotSpec {
  /** Distance past the net where it should land: [min, max], metres. */
  depth: [number, number];
  pitches: number[];
  maxSpeed: number;
  netMargin: number;
}

const HALF = COURT.length / 2;

const SPECS: Record<ShotType, ShotSpec> = {
  clear: { depth: [HALF - 1.1, HALF - 0.45], pitches: [52, 44, 60, 36, 68], maxSpeed: 70, netMargin: 0.6 },
  smash: { depth: [HALF - 3.6, HALF - 1.6], pitches: [-14, -10, -6, -2, 4, 10], maxSpeed: 55, netMargin: 0.12 },
  drop: { depth: [1.0, 2.1], pitches: [16, 24, 32, 10, 42, 52], maxSpeed: 40, netMargin: 0.15 },
  net: { depth: [0.45, 1.3], pitches: [48, 36, 60, 26, 70], maxSpeed: 20, netMargin: 0.08 },
  serveHigh: { depth: [HALF - 1.0, HALF - 0.5], pitches: [58, 50, 66], maxSpeed: 70, netMargin: 0.8 },
  serveShort: { depth: [COURT.shortServiceFromNet + 0.15, COURT.shortServiceFromNet + 0.6], pitches: [22, 30, 14, 40], maxSpeed: 30, netMargin: 0.1 },
};

/** Sideways reach of an aimed shot: just inside the singles (or doubles) sideline. */
const AIM_HALF_WIDTH = COURT.widthSingles / 2 - 0.45;
const AIM_HALF_WIDTH_DOUBLES = COURT.widthDoubles / 2 - 0.5;
/** A doubles high serve must land before the doubles long service line, 0.76 m in. */
const SERVE_HIGH_DOUBLES: [number, number] = [HALF - COURT.longServiceDoublesFromBack - 0.75, HALF - COURT.longServiceDoublesFromBack - 0.3];

export interface ShotPlan {
  shot: ShotType;
  target: { x: number; z: number };
  vel: Vec3;
}

/**
 * Turns a hit into a launch. `aimX` is -1..1 (screen left/right from the hitter's view, so
 * the far player's right is flipped), or null to let the shot pick its own line. Doubles
 * aims wider and keeps high serves short of the doubles long service line.
 */
export function planShot(
  shot: ShotType,
  from: Vec3,
  side: Side,
  quality: Quality,
  aimX: number | null,
  rng: Rng,
  doubles = false,
): ShotPlan {
  const spec = SPECS[shot];
  const toward = side === 'near' ? -1 : 1; // the far half is negative z for the near player
  const depths = doubles && shot === 'serveHigh' ? SERVE_HIGH_DOUBLES : spec.depth;
  let depth = range(rng, depths[0], depths[1]);
  const aimHalf = doubles ? AIM_HALF_WIDTH_DOUBLES : AIM_HALF_WIDTH;

  let x: number;
  if (shot === 'serveHigh' || shot === 'serveShort') {
    // Serve diagonally: from the right box (x > 0 for the near player) into the opposite one.
    const box = Math.sign(from.x) || (side === 'near' ? 1 : -1);
    x = -box * range(rng, 0.6, aimHalf - 0.2);
  } else if (aimX !== null && aimX !== 0) {
    x = Math.sign(aimX) * (side === 'near' ? 1 : -1) * aimHalf;
  } else {
    // No aim: play back towards the middle with a little variety.
    x = from.x * 0.25 + range(rng, -1, 1) * 0.9;
  }

  // How far off a poor contact sends the shot.
  const spread = quality === 'perfect' ? 0 : quality === 'good' ? 0.35 : 1.0;
  x += range(rng, -1, 1) * spread;
  depth += range(rng, -1, 1) * spread * 1.2;
  depth = Math.max(0.3, depth);

  const target = { x, z: toward * depth };
  const launch = solveLaunch(from, target, {
    pitches: spec.pitches,
    maxSpeed: spec.maxSpeed,
    netMargin: spec.netMargin,
  });
  const vel = launch.vel;
  if (quality === 'weak') {
    // A mistimed hit loses or gains a bit of pace: it may sail long or find the net.
    const k = range(rng, 0.82, 1.08);
    vel.x *= k;
    vel.y *= k;
    vel.z *= k;
  }
  return { shot, target, vel };
}
