// The practice partner for M1 ("rally against a wall"). It reads the shuttle's predicted
// flight, runs to meet it and returns it with a clear or a drop. It can play either side:
// the far side in the game, both sides in tests and the ?demo autoplay.
// It lets shots that are going out drop, so you see the call. M2 replaces it with the AI.
// Pure logic: no Three.js imports in src/game.

import { isIn, sideOf, type Side } from './court';
import type { PlayerInput, Rally } from './rally';
import { range, type Rng } from './rng';
import { CONTACT_DELAY, racketColumn, type Button } from './shots';
import { copy3, SIM_DT, stepFlight, type Vec3 } from './shuttle';

/** Height the feeder likes to meet a falling shuttle at (between the power and soft ideals). */
const MEET_HEIGHT = 1.65;
/** Distance from the net where it waits between shots. */
const BASE_DEPTH = 4.6;

interface Plan {
  /** Seconds after the flight started when it meets the shuttle. */
  at: number;
  point: Vec3;
  button: Button;
  pressed: boolean;
}

export interface FeederMemory {
  flightId: number;
  elapsed: number;
  plan: Plan | null;
}

export function createFeederMemory(): FeederMemory {
  return { flightId: -1, elapsed: 0, plan: null };
}

export function stepFeeder(rally: Rally, side: Side, mem: FeederMemory, rng: Rng, dt: number): PlayerInput {
  if (rally.flightId !== mem.flightId) {
    mem.flightId = rally.flightId;
    mem.elapsed = 0;
    mem.plan = rally.lastHitter !== null && rally.lastHitter !== side ? planIntercept(rally, side, rng) : null;
  } else {
    mem.elapsed += dt;
  }

  const p = rally.players[side];
  const presses: Button[] = [];
  let goal = { x: 0, z: side === 'far' ? -BASE_DEPTH : BASE_DEPTH };
  let run = false;
  if (mem.plan && rally.phase === 'play') {
    // Stand so the racket column, not the body, meets the shuttle.
    const col = racketColumn(0, 0, side);
    goal = { x: mem.plan.point.x - col.x, z: mem.plan.point.z - col.z };
    run = true;
    const remaining = mem.plan.at - mem.elapsed;
    if (!mem.plan.pressed && remaining <= CONTACT_DELAY + SIM_DT / 2) {
      mem.plan.pressed = true;
      presses.push(mem.plan.button);
    }
  }

  const dx = goal.x - p.x;
  const dz = goal.z - p.z;
  const d = Math.hypot(dx, dz);
  // Slow down for the last few centimetres so it settles instead of jittering.
  const k = d < 0.03 ? 0 : Math.min(1, d / 0.25);
  return {
    move: { x: d > 0 ? (dx / d) * k : 0, forward: d > 0 ? (-dz / d) * k : 0, run },
    presses,
  };
}

/** Finds where the incoming shuttle can be met on this side, or null to let it drop. */
function planIntercept(rally: Rally, side: Side, rng: Rng): Plan | null {
  const flight = rally.flight;
  if (!flight || flight.hitNet) return null;
  if (sideOf(flight.landing.z) !== side || !isIn(flight.landing.x, flight.landing.z)) return null;
  const s = side === 'far' ? -1 : 1;

  const pos = copy3(rally.pos);
  const vel = copy3(rally.vel);
  let t = 0;
  let low: { t: number; p: Vec3 } | null = null;
  while (t < flight.time) {
    stepFlight(pos, vel);
    t += SIM_DT;
    if (pos.z * s <= 0.4) continue; // not over this half yet
    if (vel.y < 0 && pos.y <= MEET_HEIGHT) return makePlan(t, pos, rng);
    if (pos.y > 0.35) low = { t, p: copy3(pos) };
  }
  // Short, low shots never come down through the meeting height: take them late.
  return low ? makePlan(low.t, low.p, rng) : null;
}

function makePlan(at: number, point: Vec3, rng: Rng): Plan {
  return { at, point: copy3(point), button: range(rng, 0, 1) < 0.65 ? 'power' : 'soft', pressed: false };
}
