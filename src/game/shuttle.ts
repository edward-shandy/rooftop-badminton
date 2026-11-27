// Shuttlecock flight. Pure logic: no Three.js imports in src/game.
//
// A shuttle has huge drag for its weight, so it leaves the racket fast, slows down hard and
// falls almost straight down. We model that with quadratic drag:
//
//   a = g - k * |v| * v,   k = g / vt²
//
// where vt is the terminal (falling) speed. Every simulation, prediction and solver uses the
// same fixed step and integrator, so a predicted landing is exactly where the shuttle lands.

import { COURT } from './court';

export const GRAVITY = 9.81;
export const TERMINAL_SPEED = 6.7; // m/s, a real feather shuttle falls at about this speed
export const DRAG = GRAVITY / (TERMINAL_SPEED * TERMINAL_SPEED);
export const SIM_DT = 1 / 120;
/** Longest flight we ever simulate ahead, seconds. */
const MAX_FLIGHT = 8;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const copy3 = (v: Vec3): Vec3 => ({ x: v.x, y: v.y, z: v.z });

/**
 * Advances position and velocity by one step. The drag term is applied implicitly
 * (divide instead of subtract) so very fast smashes stay stable at a fixed step.
 */
export function stepFlight(pos: Vec3, vel: Vec3, dt = SIM_DT): void {
  const speed = Math.hypot(vel.x, vel.y, vel.z);
  const damp = 1 / (1 + DRAG * speed * dt);
  vel.x *= damp;
  vel.y = (vel.y - GRAVITY * dt) * damp;
  vel.z *= damp;
  pos.x += vel.x * dt;
  pos.y += vel.y * dt;
  pos.z += vel.z * dt;
}

/** Net height at a given x: the tape sags slightly towards the middle. */
export function netHeightAt(x: number): number {
  const t = Math.min(1, Math.abs(x) / (COURT.widthDoubles / 2));
  return COURT.netHeightCenter + (COURT.netHeightPost - COURT.netHeightCenter) * t;
}

/** Half-width of the net between the posts. */
export const NET_HALF_WIDTH = COURT.widthDoubles / 2 + 0.05;

export interface NetCrossing {
  x: number;
  y: number;
  /** Height above the net tape where it crossed; negative means it hit the net. */
  margin: number;
}

/**
 * If the segment from `prevZ` to `pos` crosses the net plane (z = 0), returns where.
 */
export function netCrossing(prev: Vec3, pos: Vec3): NetCrossing | null {
  if (prev.z === 0 || Math.sign(prev.z) === Math.sign(pos.z)) return null;
  const t = prev.z / (prev.z - pos.z);
  const x = prev.x + (pos.x - prev.x) * t;
  const y = prev.y + (pos.y - prev.y) * t;
  return { x, y, margin: y - netHeightAt(x) };
}

export interface Flight {
  /** Where it touches the floor (or comes to rest after the net). */
  landing: { x: number; z: number };
  /** Seconds until it lands. */
  time: number;
  /** Set when the flight crosses the net plane. */
  crossing: NetCrossing | null;
  /** True when the shuttle hits the net (only when nets are not ignored). */
  hitNet: boolean;
}

/** Response when the shuttle hits the net: it loses nearly all its speed and drops. */
export function bounceOffNet(pos: Vec3, vel: Vec3, prev: Vec3): void {
  pos.z = Math.sign(prev.z) * 0.04;
  vel.x *= 0.15;
  vel.y = Math.min(vel.y, 0) * 0.2;
  vel.z = -vel.z * 0.06;
}

/**
 * Simulates a flight from (pos, vel) without touching the inputs. With `ignoreNet` the
 * shuttle flies through the net, which the solver uses to keep distance monotonic.
 */
export function simulateFlight(pos0: Vec3, vel0: Vec3, ignoreNet = false): Flight {
  const pos = copy3(pos0);
  const vel = copy3(vel0);
  const prev = v3();
  let crossing: NetCrossing | null = null;
  let hitNet = false;
  let t = 0;
  while (t < MAX_FLIGHT) {
    prev.x = pos.x;
    prev.y = pos.y;
    prev.z = pos.z;
    stepFlight(pos, vel);
    t += SIM_DT;
    if (!crossing) {
      const c = netCrossing(prev, pos);
      if (c && Math.abs(c.x) <= NET_HALF_WIDTH) {
        crossing = c;
        if (!ignoreNet && c.margin < 0) {
          hitNet = true;
          bounceOffNet(pos, vel, prev);
        }
      }
    }
    if (pos.y <= 0) {
      // Interpolate back to the floor for a precise landing spot.
      const f = prev.y / (prev.y - pos.y);
      return {
        landing: { x: prev.x + (pos.x - prev.x) * f, z: prev.z + (pos.z - prev.z) * f },
        time: t - SIM_DT * (1 - f),
        crossing,
        hitNet,
      };
    }
  }
  return { landing: { x: pos.x, z: pos.z }, time: t, crossing, hitNet };
}

/** Position of the shuttle `time` seconds from now (stepped, not interpolated). */
export function positionAfter(pos0: Vec3, vel0: Vec3, time: number): Vec3 {
  const pos = copy3(pos0);
  const vel = copy3(vel0);
  const steps = Math.round(time / SIM_DT);
  for (let i = 0; i < steps && pos.y > 0; i++) stepFlight(pos, vel);
  return pos;
}

export interface LaunchOptions {
  /** Launch elevations to try, in degrees, in order of preference. */
  pitches: number[];
  maxSpeed: number;
  /** How far above the tape the shuttle must pass, metres. */
  netMargin: number;
}

export interface Launch {
  vel: Vec3;
  /** Distance between the target and where this launch actually lands, metres. */
  error: number;
  netMargin: number;
}

function launchVelocity(dirX: number, dirZ: number, pitchDeg: number, speed: number): Vec3 {
  const p = (pitchDeg * Math.PI) / 180;
  const h = Math.cos(p) * speed;
  return { x: dirX * h, y: Math.sin(p) * speed, z: dirZ * h };
}

/**
 * Finds a launch velocity from `from` that lands on `target` and clears the net. For each
 * pitch in turn the speed is found by bisection (landing distance grows with speed); the
 * first pitch that clears the net with the asked margin wins. If none clears, the one that
 * comes closest to clearing is returned, so a weak shot can still find the net.
 */
export function solveLaunch(from: Vec3, target: { x: number; z: number }, opts: LaunchOptions): Launch {
  const dx = target.x - from.x;
  const dz = target.z - from.z;
  const dist = Math.hypot(dx, dz);
  const dirX = dist > 1e-6 ? dx / dist : 0;
  const dirZ = dist > 1e-6 ? dz / dist : -Math.sign(from.z || 1);
  const crossesNet = Math.sign(from.z) !== Math.sign(target.z);

  let best: Launch | null = null;
  for (const pitch of opts.pitches) {
    const reach = (speed: number) => {
      const f = simulateFlight(from, launchVelocity(dirX, dirZ, pitch, speed), true);
      return { f, d: (f.landing.x - from.x) * dirX + (f.landing.z - from.z) * dirZ };
    };
    let lo = 0.5;
    let hi = opts.maxSpeed;
    let r = reach(hi);
    if (r.d >= dist) {
      for (let i = 0; i < 28; i++) {
        const mid = (lo + hi) / 2;
        if (reach(mid).d < dist) lo = mid;
        else hi = mid;
      }
      r = reach(hi);
    }
    const vel = launchVelocity(dirX, dirZ, pitch, hi);
    const error = Math.hypot(r.f.landing.x - target.x, r.f.landing.z - target.z);
    const margin = crossesNet ? (r.f.crossing ? r.f.crossing.margin : -1) : Infinity;
    const candidate: Launch = { vel, error, netMargin: margin };
    if (margin >= opts.netMargin && error < 0.25) return candidate;
    if (
      !best ||
      (margin >= opts.netMargin && (best.netMargin < opts.netMargin || error < best.error)) ||
      (best.netMargin < opts.netMargin && margin > best.netMargin)
    ) {
      best = candidate;
    }
  }
  return best!;
}
