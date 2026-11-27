// One rally at a time: serve, hits, the shuttle's flight, and how the rally ends.
// Pure logic: no Three.js imports in src/game. Step it at SIM_DT.

import { isIn, sideOf, type Side } from './court';
import { stepFeeder, createFeederMemory, type FeederMemory } from './feeder';
import { clampToHalf, createPlayer, stepPlayer, type MoveInput, type PlayerState } from './player';
import { createRng, type Rng } from './rng';
import {
  chooseShot,
  CONTACT_DELAY,
  contactDistance,
  gradeContact,
  idealHeight,
  planShot,
  racketColumn,
  SMASH_MIN_HEIGHT,
  SWING_TIME,
  type Button,
  type Quality,
  type ShotType,
} from './shots';
import {
  bounceOffNet,
  copy3,
  NET_HALF_WIDTH,
  netCrossing,
  positionAfter,
  simulateFlight,
  stepFlight,
  v3,
  type Flight,
  type Vec3,
} from './shuttle';

export type Phase = 'serve' | 'play' | 'dead';
export type EndReason = 'in' | 'out' | 'net';

export type RallyEvent =
  | { type: 'swing'; side: Side; button: Button; jump: boolean }
  | { type: 'hit'; side: Side; shot: ShotType; quality: Quality; at: Vec3 }
  | { type: 'whiff'; side: Side }
  | { type: 'net'; at: Vec3 }
  | { type: 'land'; at: { x: number; z: number }; reason: EndReason; side: Side; winner: Side }
  | { type: 'serveReady'; server: Side };

export interface Swing {
  button: Button;
  t: number;
  jump: boolean;
  contacted: boolean;
}

export interface PlayerInput {
  move: MoveInput;
  presses: Button[];
}

/** Seconds the result stays on screen before the next serve. */
const DEAD_TIME = 1.5;
/** How far the swing assist may pull the player towards the shuttle, metres. */
const ASSIST_RANGE = 1.3;
const ASSIST_SPEED = 2.2;

export class Rally {
  phase: Phase = 'serve';
  server: Side = 'near';
  readonly players: Record<Side, PlayerState> = { near: createPlayer('near'), far: createPlayer('far') };
  readonly swings: Record<Side, Swing | null> = { near: null, far: null };
  readonly pos: Vec3 = v3();
  readonly vel: Vec3 = v3();
  /** Who hit last; they may not hit again until the other side has. */
  lastHitter: Side | null = null;
  /** Predicted flight from the last hit (or net touch). Read-only for callers. */
  flight: Flight | null = null;
  /** Bumped on every hit or net touch, so callers can tell a new flight from an old one. */
  flightId = 0;
  /** Hits in the current rally. */
  hits = 0;
  /** Longest rally so far. */
  best = 0;
  /** Events since the last `drain()`. */
  events: RallyEvent[] = [];
  /** Set false to let a human control the far player instead of the practice feeder. */
  feederEnabled = true;

  private deadTimer = 0;
  private netTouched = false;
  private readonly rng: Rng;
  private readonly feeder: FeederMemory = createFeederMemory();

  constructor(seed = 1) {
    this.rng = createRng(seed);
    this.resetServe();
  }

  drain(): RallyEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  step(dt: number, near: PlayerInput, farInput?: PlayerInput): void {
    if (this.phase === 'dead') {
      this.deadTimer -= dt;
      if (this.deadTimer <= 0) this.resetServe();
    }

    // Holding left or right while hitting aims down that line.
    this.aimX = near.move.x !== 0 ? near.move.x : null;
    const far = this.feederEnabled ? stepFeeder(this, 'far', this.feeder, this.rng, dt) : farInput;
    this.control('near', near, dt);
    if (far) this.control('far', far, dt);

    this.advanceSwing('near', dt);
    this.advanceSwing('far', dt);
    this.advanceShuttle(dt);
  }

  /** Where the racket column of a side is right now. */
  column(side: Side): { x: number; z: number } {
    const p = this.players[side];
    return racketColumn(p.x, p.z, side);
  }

  private control(side: Side, input: PlayerInput, dt: number): void {
    const p = this.players[side];
    const swing = this.swings[side];
    // Players plant their feet for the contact part of a swing.
    if (!(swing && swing.t < CONTACT_DELAY)) stepPlayer(p, input.move, dt);
    if (swing && !swing.contacted) this.assist(side, swing, dt);

    for (const button of input.presses) {
      if (this.phase === 'serve' && this.server === side) {
        this.serve(side, button);
      } else if (!swing && this.phase !== 'dead') {
        const jump = button === 'power' && this.predictContact().y >= SMASH_MIN_HEIGHT + 0.15;
        this.swings[side] = { button, t: 0, jump, contacted: false };
        this.events.push({ type: 'swing', side, button, jump });
      }
    }
  }

  /** Where the shuttle will be when a swing started now makes contact. */
  private predictContact(after = CONTACT_DELAY): Vec3 {
    if (this.phase !== 'play') return copy3(this.pos);
    return positionAfter(this.pos, this.vel, after);
  }

  /** Nudges a swinging player towards the shuttle so near misses still connect. */
  private assist(side: Side, swing: Swing, dt: number): void {
    if (this.phase !== 'play' || this.lastHitter === side) return;
    const at = this.predictContact(Math.max(0, CONTACT_DELAY - swing.t));
    if (sideOf(at.z) !== side) return;
    const col = this.column(side);
    const dx = at.x - col.x;
    const dz = at.z - col.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-3 || d > ASSIST_RANGE) return;
    const move = Math.min(d, ASSIST_SPEED * dt);
    const p = this.players[side];
    p.x += (dx / d) * move;
    p.z += (dz / d) * move;
    clampToHalf(p);
  }

  private advanceSwing(side: Side, dt: number): void {
    const swing = this.swings[side];
    if (!swing) return;
    swing.t += dt;
    if (!swing.contacted && swing.t >= CONTACT_DELAY) {
      swing.contacted = true;
      this.tryContact(side, swing);
    }
    if (swing.t >= SWING_TIME) this.swings[side] = null;
  }

  private tryContact(side: Side, swing: Swing): void {
    if (this.phase !== 'play' || this.lastHitter === side || sideOf(this.pos.z) !== side) {
      this.events.push({ type: 'whiff', side });
      return;
    }
    const ideal = idealHeight(swing.button, swing.jump, this.pos.z);
    const quality = gradeContact(contactDistance(this.pos, this.column(side), swing.jump, ideal));
    if (!quality) {
      this.events.push({ type: 'whiff', side });
      return;
    }
    const shot = chooseShot(swing.button, this.pos);
    const aim = side === 'near' ? this.aimX : null;
    this.launch(side, shot, quality, aim);
  }

  /** The near player's left/right input this tick, used to aim. */
  aimX: number | null = null;

  private serve(side: Side, button: Button): void {
    this.phase = 'play';
    this.launch(side, button === 'power' ? 'serveHigh' : 'serveShort', 'good', null);
  }

  private launch(side: Side, shot: ShotType, quality: Quality, aimX: number | null): void {
    const plan = planShot(shot, this.pos, side, quality, aimX, this.rng);
    this.vel.x = plan.vel.x;
    this.vel.y = plan.vel.y;
    this.vel.z = plan.vel.z;
    this.lastHitter = side;
    this.netTouched = false;
    this.hits++;
    this.best = Math.max(this.best, this.hits);
    this.refreshFlight();
    this.events.push({ type: 'hit', side, shot, quality, at: copy3(this.pos) });
  }

  private refreshFlight(): void {
    this.flight = simulateFlight(this.pos, this.vel);
    this.flightId++;
  }

  private advanceShuttle(dt: number): void {
    if (this.phase === 'serve') {
      // The server holds the shuttle out in front, at waist height.
      const p = this.players[this.server];
      const col = racketColumn(p.x, p.z, this.server);
      this.pos.x = col.x;
      this.pos.y = 0.95;
      this.pos.z = col.z;
      return;
    }
    if (this.phase === 'dead') return;

    const prev = copy3(this.pos);
    stepFlight(this.pos, this.vel, dt);
    if (!this.netTouched) {
      const c = netCrossing(prev, this.pos);
      if (c && Math.abs(c.x) <= NET_HALF_WIDTH && c.margin < 0) {
        this.netTouched = true;
        bounceOffNet(this.pos, this.vel, prev);
        this.refreshFlight();
        this.events.push({ type: 'net', at: { x: c.x, y: c.y, z: 0 } });
      }
    }
    if (this.pos.y <= 0) this.land();
  }

  private land(): void {
    this.pos.y = 0;
    this.vel.x = this.vel.y = this.vel.z = 0;
    const at = { x: this.pos.x, z: this.pos.z };
    const side = sideOf(at.z);
    const hitter = this.lastHitter ?? this.server;
    let reason: EndReason;
    let winner: Side;
    if (this.netTouched && side === hitter) {
      reason = 'net';
      winner = other(hitter);
    } else if (side !== hitter && isIn(at.x, at.z)) {
      reason = 'in';
      winner = hitter;
    } else {
      reason = side === hitter ? 'net' : 'out';
      winner = other(hitter);
    }
    this.phase = 'dead';
    this.deadTimer = DEAD_TIME;
    this.events.push({ type: 'land', at, reason, side, winner });
  }

  private resetServe(): void {
    this.phase = 'serve';
    this.lastHitter = null;
    this.flight = null;
    this.netTouched = false;
    this.hits = 0;
    this.swings.near = this.swings.far = null;
    this.events.push({ type: 'serveReady', server: this.server });
  }
}

export function other(side: Side): Side {
  return side === 'near' ? 'far' : 'near';
}
