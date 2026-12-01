// One rally at a time: serve, hits, the shuttle's flight, and how the rally ends.
// Both players are driven from outside (keyboard, practice feeder or AI) through
// PlayerInput; the Game decides when the next point starts.
// Pure logic: no Three.js imports in src/game. Step it at SIM_DT.

import { HALF_LENGTH, isIn, isInServiceCourt, serviceCourtSign, sideOf, type Side } from './court';
import type { Court } from './match';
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
  SIM_DT,
  positionAfter,
  simulateFlight,
  stepFlight,
  v3,
  type Flight,
  type Vec3,
} from './shuttle';

export type Phase = 'serve' | 'play' | 'dead';
/** `fault`: a serve that missed the service court. */
export type EndReason = 'in' | 'out' | 'net' | 'fault';

export type RallyEvent =
  | { type: 'swing'; side: Side; button: Button; jump: boolean }
  | { type: 'hit'; side: Side; shot: ShotType; quality: Quality; at: Vec3 }
  | { type: 'whiff'; side: Side }
  | { type: 'net'; at: Vec3 }
  | { type: 'land'; at: { x: number; z: number }; reason: EndReason; side: Side; winner: Side }
  | { type: 'serveReady'; server: Side };

/** See `Rally.timingGuide`. */
export interface TimingGuide {
  /** Seconds until the best moment to press. */
  in: number;
  /** Where the racket would meet the shuttle. */
  at: Vec3;
  quality: Quality;
  /** The button that meets it best there. */
  button: Button;
}

export interface Swing {
  button: Button;
  t: number;
  jump: boolean;
  contacted: boolean;
}

export interface PlayerInput {
  move: MoveInput;
  presses: Button[];
  /**
   * Aim for a hit this tick: -1..1 left/right from the hitter's own view, or null for no
   * aim. Leave undefined to aim with the left/right movement input (keyboard players).
   */
  aim?: number | null;
}

/** How far the swing assist may pull the player towards the shuttle, metres. */
const ASSIST_RANGE = 1.3;
const ASSIST_SPEED = 2.2;
/** Where players stand for a serve: distance from the centre line and from the net. */
const SERVE_X = 0.85;
const SERVER_DEPTH = 3.0;
const RECEIVER_DEPTH = 3.6;

export class Rally {
  phase: Phase = 'serve';
  server: Side = 'near';
  /** Service court for this point, or null in practice (serve from anywhere, no faults). */
  court: Court | null = null;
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

  private readonly aim: Record<Side, number | null> = { near: null, far: null };
  private netTouched = false;
  private readonly rng: Rng;

  constructor(seed = 1) {
    this.rng = createRng(seed);
    this.startPoint('near', null);
  }

  drain(): RallyEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /**
   * Gets ready for a serve. With a court, both players are placed in their service courts
   * and stay put until the serve; without one (practice) they keep their positions.
   */
  startPoint(server: Side, court: Court | null): void {
    this.phase = 'serve';
    this.server = server;
    this.court = court;
    this.lastHitter = null;
    this.flight = null;
    this.netTouched = false;
    this.hits = 0;
    this.swings.near = this.swings.far = null;
    if (court) {
      const receiver = other(server);
      for (const side of [server, receiver]) {
        const p = this.players[side];
        const depth = side === server ? SERVER_DEPTH : RECEIVER_DEPTH;
        p.x = serviceCourtSign(side, court) * SERVE_X;
        p.z = side === 'near' ? depth : -depth;
      }
    }
    this.events.push({ type: 'serveReady', server });
  }

  step(dt: number, near: PlayerInput, far: PlayerInput): void {
    this.control('near', near, dt);
    this.control('far', far, dt);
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
    // Holding left or right while hitting aims down that line.
    const aim = input.aim === undefined ? input.move.x : input.aim;
    this.aim[side] = aim ? aim : null;

    // Feet stay put while waiting for a match serve and for the contact part of a swing.
    const waiting = this.phase === 'serve' && this.court !== null;
    if (!waiting && !(swing && swing.t < CONTACT_DELAY)) stepPlayer(p, input.move, dt);
    if (swing && !swing.contacted) this.assist(side, swing, dt);

    for (const button of input.presses) {
      if (this.phase === 'serve') {
        if (this.server === side) this.serve(side, button);
      } else if (!this.swings[side] && this.phase !== 'dead') {
        const jump = button === 'power' && this.predictContact().y >= SMASH_MIN_HEIGHT + 0.15;
        this.swings[side] = { button, t: 0, jump, contacted: false };
        this.events.push({ type: 'swing', side, button, jump });
      }
    }
  }

  /**
   * For the timing guide: how many seconds from now a key press would meet the incoming
   * shuttle best, for a player who stays where they are, where that contact would be, and
   * how good it would be. Null when nothing is coming this side's way or it is out of reach.
   */
  timingGuide(side: Side, horizon = 1): TimingGuide | null {
    if (this.phase !== 'play' || this.lastHitter === side) return null;
    const col = this.column(side);
    const pos = copy3(this.pos);
    const vel = copy3(this.vel);
    let best: TimingGuide | null = null;
    let bestDist = Infinity;
    const steps = Math.round((horizon + CONTACT_DELAY) / SIM_DT);
    for (let i = 1; i <= steps && pos.y > 0; i++) {
      stepFlight(pos, vel);
      const t = i * SIM_DT - CONTACT_DELAY;
      if (t < 0 || sideOf(pos.z) !== side) continue;
      // The better of the two buttons at this height (a high shuttle invites a jump smash).
      const jump = pos.y >= SMASH_MIN_HEIGHT + 0.15;
      const power = contactDistance(pos, col, jump, idealHeight('power', jump, pos.z));
      const soft = contactDistance(pos, col, false, idealHeight('soft', false, pos.z));
      const d = Math.min(power, soft);
      if (d < bestDist) {
        bestDist = d;
        best = { in: t, at: copy3(pos), quality: gradeContact(d) ?? 'weak', button: power <= soft ? 'power' : 'soft' };
      }
    }
    return best && gradeContact(bestDist) ? best : null;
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
    this.launch(side, chooseShot(swing.button, this.pos), quality, this.aim[side]);
  }

  private serve(side: Side, button: Button): void {
    this.phase = 'play';
    // Serves always go where they are meant to; the rally is where mistakes happen.
    this.launch(side, button === 'power' ? 'serveHigh' : 'serveShort', 'perfect', null);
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
      const col = this.column(this.server);
      this.pos.x = col.x;
      this.pos.y = 0.95;
      this.pos.z = col.z;
      this.vel.x = this.vel.y = this.vel.z = 0;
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
    // A shuttle that sails far beyond the roof is called out without waiting for it to land.
    if (this.pos.y <= 0 || Math.abs(this.pos.z) > HALF_LENGTH + 6) this.land();
  }

  private land(): void {
    this.pos.y = Math.max(0, this.pos.y);
    this.vel.x = this.vel.y = this.vel.z = 0;
    const at = { x: this.pos.x, z: this.pos.z };
    const side = sideOf(at.z);
    const hitter = this.lastHitter ?? this.server;
    const receiver = other(hitter);
    let reason: EndReason;
    if (side === hitter) {
      reason = 'net'; // it never made it over
    } else if (this.court && this.hits === 1) {
      reason = isInServiceCourt(at.x, at.z, receiver, this.court) ? 'in' : 'fault';
    } else {
      reason = isIn(at.x, at.z) ? 'in' : 'out';
    }
    const winner = reason === 'in' ? hitter : receiver;
    this.phase = 'dead';
    this.events.push({ type: 'land', at, reason, side, winner });
  }
}

export function other(side: Side): Side {
  return side === 'near' ? 'far' : 'near';
}
