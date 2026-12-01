// Computer player. It reads the shuttle's predicted flight (the same simulation the game
// runs), picks a shot, runs to meet it and presses the button a beat before contact, like a
// person would. Levels differ only in human limits: reaction time, foot speed, timing
// error, misjudging where to stand, and how ambitious the shot choice is.
// The 'practice' level is the M1 practice partner: instant, exact, clears and drops only.
//
// In doubles each AI plays one slot of a team. The teammate whose racket is nearer where the
// shuttle comes down takes it (an AI next to a human leaves the close calls to the human),
// and the other moves into formation: front and back while the team attacks, side by side
// while it defends.
// Pure logic: no Three.js imports in src/game.

import { isIn, isInServiceCourt, sideOf, type Side } from './court';
import type { PlayerInput, Rally } from './rally';
import { createRng, range, type Rng } from './rng';
import { CONTACT_DELAY, racketColumn, type Button } from './shots';
import { copy3, SIM_DT, stepFlight, type Vec3 } from './shuttle';
import type { ShotType } from './shots';

export type AiLevel = 'practice' | 'easy' | 'normal' | 'hard';

export interface AiProfile {
  /** Seconds after the opponent's hit before it starts to move. */
  reaction: number;
  /** Share of full running speed it can reach. */
  speed: number;
  /** Standard deviation of the key-press timing error, seconds. */
  timingError: number;
  /** How far off (at most) it may stand from the right spot, metres. */
  misjudge: number;
  /** Chance to smash when the shuttle comes down high in its mid or back court. */
  smash: number;
  /** Chance to play a net shot (rather than lift) when meeting the shuttle near the net. */
  net: number;
  /** Chance to drop (rather than clear) from the mid or back court. */
  drop: number;
  /** Chance to aim away from the opponent instead of back down the middle. */
  aimLine: number;
  /** Chance to serve short instead of high. */
  serveShort: number;
  /** Seconds it waits before serving. */
  serveDelay: number;
  /** Distance from the net where it waits between shots. */
  baseDepth: number;
}

export const AI_PROFILES: Record<AiLevel, AiProfile> = {
  practice: { reaction: 0, speed: 1, timingError: 0, misjudge: 0, smash: 0, net: 0, drop: 0.35, aimLine: 0, serveShort: 0.3, serveDelay: 0.9, baseDepth: 4.6 },
  easy: { reaction: 0.34, speed: 0.72, timingError: 0.07, misjudge: 0.5, smash: 0.1, net: 0.3, drop: 0.25, aimLine: 0.15, serveShort: 0.2, serveDelay: 1.3, baseDepth: 4.4 },
  normal: { reaction: 0.2, speed: 0.86, timingError: 0.04, misjudge: 0.25, smash: 0.35, net: 0.5, drop: 0.35, aimLine: 0.45, serveShort: 0.45, serveDelay: 1.0, baseDepth: 4.2 },
  hard: { reaction: 0.1, speed: 1, timingError: 0.018, misjudge: 0.08, smash: 0.65, net: 0.65, drop: 0.4, aimLine: 0.75, serveShort: 0.6, serveDelay: 0.8, baseDepth: 4.0 },
};

/** Heights it likes to meet the shuttle at for each kind of shot. */
const MEET_SMASH = 2.55;
const MEET_HIGH = 1.7;
const MEET_LOW = 0.95;
/** Closer to the net than this, a soft shot becomes a net shot. Matches shots.ts. */
const NET_ZONE = 2.7;
/**
 * Doubles: an AI whose partner is human takes the shuttle only when its racket is this much
 * nearer the landing spot than the human's, so the human gets everything within reach.
 */
export const HUMAN_BIAS = 0.6;
/** Doubles formation spots: depth from the net, and the side-by-side spread. */
const FRONT_DEPTH = 2.3;
const BACK_DEPTH = 4.6;
const SIDE_DEPTH = 3.7;
const SIDE_X = 1.35;
/** Shots that put the hitter's team on the attack, and lifts that hand the attack over. */
const ATTACKING: ShotType[] = ['smash', 'drop', 'net', 'serveShort'];
const LIFTS: ShotType[] = ['clear', 'serveHigh'];

interface Plan {
  /** Seconds after the flight was first seen when it meets the shuttle. */
  at: number;
  point: Vec3;
  button: Button;
  aim: number | null;
  /** Offset from the ideal spot, from misjudging. */
  miss: { x: number; z: number };
  /** Press when this many seconds are left (contact delay plus timing error). */
  pressAt: number;
  pressed: boolean;
}

export class Ai {
  readonly profile: AiProfile;
  private readonly rng: Rng;
  private flightId = -1;
  private elapsed = 0;
  private plan: Plan | null = null;
  private serveTimer = 0;

  /**
   * `slot` is which player of the team it plays. `lean` (doubles) is how much nearer than its
   * partner, in metres, it must be to take the shuttle: HUMAN_BIAS for a partner leaving the
   * close calls to a human, minus that for an AI standing in for the human (demo, tests).
   */
  constructor(
    readonly side: Side,
    readonly level: AiLevel,
    seed = 7,
    readonly slot = 0,
    readonly lean = 0,
  ) {
    this.profile = AI_PROFILES[level];
    this.rng = createRng(seed);
  }

  step(rally: Rally, dt: number): PlayerInput {
    const presses: Button[] = [];
    const idle: PlayerInput = { move: { x: 0, forward: 0, run: false }, presses, aim: null };

    if (rally.phase === 'serve') {
      this.plan = null;
      if (rally.server !== this.side || rally.serverSlot !== this.slot) return idle;
      this.serveTimer += dt;
      if (this.serveTimer >= this.profile.serveDelay) {
        this.serveTimer = 0;
        presses.push(this.rng() < this.profile.serveShort ? 'soft' : 'power');
      }
      return idle;
    }
    this.serveTimer = 0;

    if (rally.flightId !== this.flightId) {
      this.flightId = rally.flightId;
      this.elapsed = 0;
      const incoming = rally.lastHitter !== null && rally.lastHitter !== this.side;
      this.plan = incoming && this.mine(rally) ? this.planIntercept(rally) : null;
    } else {
      this.elapsed += dt;
    }

    const p = rally.teams[this.side][this.slot];
    let goal = rally.doubles ? this.formation(rally) : { x: 0, z: this.side === 'far' ? -this.profile.baseDepth : this.profile.baseDepth };
    let run = false;
    let speed = this.profile.speed;
    let aim: number | null = null;
    const plan = rally.phase === 'play' ? this.plan : null;
    if (plan) {
      aim = plan.aim;
      if (this.elapsed < this.profile.reaction) {
        goal = { x: p.x, z: p.z }; // still reading the shot
      } else {
        // Stand so the racket column, not the body, meets the shuttle.
        const col = racketColumn(0, 0, this.side);
        goal = { x: plan.point.x - col.x + plan.miss.x, z: plan.point.z - col.z + plan.miss.z };
        run = true;
      }
      if (!plan.pressed && plan.at - this.elapsed <= plan.pressAt) {
        plan.pressed = true;
        presses.push(plan.button);
      }
    } else {
      speed = Math.min(speed, 0.8); // recover to base at a jog
    }

    const dx = goal.x - p.x;
    const dz = goal.z - p.z;
    const d = Math.hypot(dx, dz);
    // Slow down for the last few centimetres so it settles instead of jittering.
    const k = d < 0.03 ? 0 : Math.min(1, d / 0.25) * speed;
    return {
      move: { x: d > 0 ? (dx / d) * k : 0, forward: d > 0 ? (-dz / d) * k : 0, run },
      presses,
      aim,
    };
  }

  /** Decides where and how to meet the incoming shuttle, or null to let it drop. */
  private planIntercept(rally: Rally): Plan | null {
    const flight = rally.flight;
    if (!flight || flight.hitNet) return null;
    // A shot going out is left alone; the easy level sometimes reads it wrong and plays it.
    const { x, z } = flight.landing;
    const serve = rally.court !== null && rally.hits === 1;
    const landsIn = sideOf(z) === this.side && (serve ? isInServiceCourt(x, z, this.side, rally.court!, rally.doubles) : isIn(x, z, rally.doubles ? 'doubles' : 'singles'));
    const sloppy = this.level === 'easy' && this.rng() < 0.25;
    if (!landsIn && !(sloppy && sideOf(flight.landing.z) === this.side)) return null;

    const s = this.side === 'far' ? -1 : 1;
    const samples: { t: number; p: Vec3; down: boolean }[] = [];
    const pos = copy3(rally.pos);
    const vel = copy3(rally.vel);
    for (let t = SIM_DT; t < flight.time && pos.y > 0; t += SIM_DT) {
      stepFlight(pos, vel);
      if (pos.z * s > 0.4 && pos.y > 0.3) samples.push({ t, p: copy3(pos), down: vel.y < 0 });
    }
    if (samples.length === 0) return null;
    const firstBelow = (h: number) => samples.find((x) => x.down && x.p.y <= h);

    const prof = this.profile;
    let pick: { t: number; p: Vec3 } | undefined;
    let button: Button;
    const smashSpot = firstBelow(MEET_SMASH);
    const high = firstBelow(MEET_HIGH);
    const depth = Math.abs(flight.landing.z);
    if (smashSpot && smashSpot.p.y > MEET_SMASH - 0.25 && Math.abs(smashSpot.p.z) > NET_ZONE && this.rng() < prof.smash) {
      pick = smashSpot;
      button = 'power';
    } else if (depth <= NET_ZONE + 0.3) {
      pick = firstBelow(MEET_LOW) ?? samples[samples.length - 1];
      button = this.rng() < prof.net ? 'soft' : 'power';
    } else {
      pick = high ?? samples[samples.length - 1];
      button = this.rng() < prof.drop ? 'soft' : 'power';
    }

    const angle = range(this.rng, 0, Math.PI * 2);
    const missBy = range(this.rng, 0, prof.misjudge);
    const err = gaussian(this.rng) * prof.timingError;
    return {
      at: pick.t,
      point: pick.p,
      button,
      aim: this.chooseAim(rally),
      miss: { x: Math.cos(angle) * missBy, z: Math.sin(angle) * missBy },
      pressAt: CONTACT_DELAY + SIM_DT / 2 + err,
      pressed: false,
    };
  }

  /** Aim away from the opponents (their middle in doubles), in the hitter's own terms, or null. */
  private chooseAim(rally: Rally): number | null {
    if (this.rng() >= this.profile.aimLine) return null;
    const opponents = rally.teams[this.side === 'near' ? 'far' : 'near'];
    const x = opponents.reduce((sum, o) => sum + o.x, 0) / opponents.length;
    const worldSign = x >= 0 ? -1 : 1;
    return this.side === 'near' ? worldSign : -worldSign;
  }

  /**
   * Doubles: whether this player takes the incoming shuttle. Both teammates work it out from
   * the same positions and the same predicted landing, so two AIs always agree.
   */
  private mine(rally: Rally): boolean {
    if (!rally.doubles || !rally.flight) return true;
    const { x, z } = rally.flight.landing;
    const reach = (slot: number) => {
      const c = rally.column(this.side, slot);
      return Math.hypot(x - c.x, z - c.z);
    };
    const me = reach(this.slot);
    const mate = reach(1 - this.slot);
    if (Math.abs(me - (mate - this.lean)) < 1e-6) return this.slot === 0;
    return me < mate - this.lean;
  }

  /** Doubles: where to wait. Front and back on the attack, side by side in defence. */
  private formation(rally: Rally): { x: number; z: number } {
    const s = this.side === 'far' ? -1 : 1;
    const me = rally.teams[this.side][this.slot];
    const mate = rally.teams[this.side][1 - this.slot];
    const shot = rally.lastShot;
    const ours = rally.lastHitter === this.side;
    const attacking = shot !== null && (ours ? ATTACKING.includes(shot) : LIFTS.includes(shot));
    if (attacking) {
      // Whoever is nearer the net covers the front; both follow the shuttle a little.
      const front = Math.abs(me.z) < Math.abs(mate.z) || (Math.abs(me.z) === Math.abs(mate.z) && this.slot === 0);
      const x = Math.max(-1, Math.min(1, rally.pos.x * 0.35));
      return { x, z: s * (front ? FRONT_DEPTH : BACK_DEPTH) };
    }
    // Side by side: whoever stands further to the (world) right takes that half.
    const right = me.x > mate.x || (me.x === mate.x && this.slot === 0);
    return { x: right ? SIDE_X : -SIDE_X, z: s * SIDE_DEPTH };
  }
}

function gaussian(rng: Rng): number {
  const u = Math.max(1e-9, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
