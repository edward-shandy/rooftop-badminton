// One rally at a time: serve, hits, the shuttle's flight, and how the rally ends.
// Singles has one player a side, doubles a team of two; a team may not hit twice in a row,
// whichever of its players swings. Every player is driven from outside (keyboard, practice
// feeder or AI) through PlayerInput; the Game decides when the next point starts.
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

/** `slot` says which player of the team (0 or 1); always 0 in singles. */
export type RallyEvent =
  | { type: 'swing'; side: Side; slot: number; button: Button; jump: boolean }
  | { type: 'hit'; side: Side; slot: number; shot: ShotType; quality: Quality; at: Vec3 }
  | { type: 'whiff'; side: Side; slot: number }
  | { type: 'net'; at: Vec3 }
  | { type: 'land'; at: { x: number; z: number }; reason: EndReason; side: Side; winner: Side }
  | { type: 'serveReady'; server: Side; slot: number };

/** See `Rally.timingGuide`. */
export interface TimingGuide {
  /** Seconds until the best moment to press. */
  in: number;
  /** Where the racket would meet the shuttle. */
  at: Vec3;
  quality: Quality;
  /** The button that meets it best there (either still hits; this one is a little cleaner). */
  button: Button;
  /** High enough there for a jump smash, which the smash button would play. */
  smash: boolean;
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

/**
 * Everything a rally is, as plain data: what an online server sends so a browser can carry
 * on from exactly where the server is (see `Rally.snapshot` and `Rally.restore`).
 */
export interface RallySnap {
  phase: Phase;
  server: Side;
  serverSlot: number;
  receiverSlot: number;
  court: Court | null;
  /** [x, z] of every player, by side and slot. */
  teams: Record<Side, [number, number][]>;
  pos: [number, number, number];
  vel: [number, number, number];
  lastHitter: Side | null;
  lastHitterSlot: number;
  lastShot: ShotType | null;
  flight: Flight | null;
  flightId: number;
  hits: number;
  best: number;
  swings: Record<Side, (Swing | null)[]>;
  aims: Record<Side, (number | null)[]>;
  netTouched: boolean;
  rng: number;
}

/** One player's input, or one per player of the team (missing ones stand still). */
export type TeamInput = PlayerInput | PlayerInput[];

const IDLE: PlayerInput = { move: { x: 0, forward: 0, run: false }, presses: [] };

/** How far the swing assist may pull the player towards the shuttle, metres. */
const ASSIST_RANGE = 1.3;
const ASSIST_SPEED = 2.2;
/** Where players stand for a serve: distance from the centre line and from the net. */
const SERVE_X = 0.85;
const SERVER_DEPTH = 3.0;
const RECEIVER_DEPTH = 3.6;
/** Doubles serves and returns happen nearer the net; partners wait further back. */
const SERVER_DEPTH_DOUBLES = 2.45;
const RECEIVER_DEPTH_DOUBLES = 2.75;
const SERVER_PARTNER = { x: 0.9, depth: 4.5 };
const RECEIVER_PARTNER = { x: 1.3, depth: 4.3 };
/** Teammates never stand closer than this; they would be swinging into each other. */
const TEAMMATE_GAP = 0.75;

export class Rally {
  phase: Phase = 'serve';
  server: Side = 'near';
  /** Which player of the serving team serves, and which of the other team receives. */
  serverSlot = 0;
  receiverSlot = 0;
  /** Service court for this point, or null in practice (serve from anywhere, no faults). */
  court: Court | null = null;
  /** Players per side: 1 for singles, 2 for doubles. */
  readonly size: 1 | 2;
  /** Every player, by side and slot. */
  readonly teams: Record<Side, PlayerState[]>;
  /** The first player of each side: the only one in singles, and the human (near) in doubles. */
  readonly players: Record<Side, PlayerState>;
  readonly pos: Vec3 = v3();
  readonly vel: Vec3 = v3();
  /** Which side hit last; that team may not hit again until the other side has. */
  lastHitter: Side | null = null;
  /** Which player of `lastHitter` it was, and the shot they played. */
  lastHitterSlot = 0;
  lastShot: ShotType | null = null;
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

  private readonly swingOf: Record<Side, (Swing | null)[]>;
  private readonly aims: Record<Side, (number | null)[]>;
  private netTouched = false;
  private readonly rng: Rng;

  constructor(seed = 1, size: 1 | 2 = 1) {
    this.size = size;
    const team = (side: Side) => Array.from({ length: size }, (_, slot) => createPlayer(side, slot, size));
    this.teams = { near: team('near'), far: team('far') };
    this.players = { near: this.teams.near[0], far: this.teams.far[0] };
    this.swingOf = { near: new Array<Swing | null>(size).fill(null), far: new Array<Swing | null>(size).fill(null) };
    this.aims = { near: new Array<number | null>(size).fill(null), far: new Array<number | null>(size).fill(null) };
    this.rng = createRng(seed);
    this.startPoint('near', null);
  }

  get doubles(): boolean {
    return this.size === 2;
  }

  /** The swing in progress of one player, or null. */
  swing(side: Side, slot = 0): Swing | null {
    return this.swingOf[side][slot] ?? null;
  }

  /** Swings of each side's first player (see `players`). */
  get swings(): Record<Side, Swing | null> {
    return { near: this.swingOf.near[0], far: this.swingOf.far[0] };
  }

  drain(): RallyEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /**
   * Gets ready for a serve. With a court, the server and receiver are placed in their
   * (diagonal) service courts, doubles partners in the other half further back, and nobody
   * moves until the serve; without one (practice) they keep their positions.
   */
  startPoint(server: Side, court: Court | null, serverSlot = 0, receiverSlot = 0): void {
    this.phase = 'serve';
    this.server = server;
    this.serverSlot = Math.min(serverSlot, this.size - 1);
    this.receiverSlot = Math.min(receiverSlot, this.size - 1);
    this.court = court;
    this.lastHitter = null;
    this.lastShot = null;
    this.flight = null;
    this.netTouched = false;
    this.hits = 0;
    for (const side of ['near', 'far'] as const) this.swingOf[side].fill(null);
    if (court) {
      const receiver = other(server);
      for (const side of [server, receiver]) {
        const serving = side === server;
        const slot = serving ? this.serverSlot : this.receiverSlot;
        const sign = serviceCourtSign(side, court);
        const s = side === 'near' ? 1 : -1;
        const depth = this.doubles ? (serving ? SERVER_DEPTH_DOUBLES : RECEIVER_DEPTH_DOUBLES) : serving ? SERVER_DEPTH : RECEIVER_DEPTH;
        place(this.teams[side][slot], sign * SERVE_X, s * depth);
        if (this.doubles) {
          const spot = serving ? SERVER_PARTNER : RECEIVER_PARTNER;
          place(this.teams[side][1 - slot], -sign * spot.x, s * spot.depth);
        }
      }
    }
    this.events.push({ type: 'serveReady', server, slot: this.serverSlot });
  }

  step(dt: number, near: TeamInput, far: TeamInput): void {
    const inputs = { near: Array.isArray(near) ? near : [near], far: Array.isArray(far) ? far : [far] };
    for (const side of ['near', 'far'] as const) {
      for (let slot = 0; slot < this.size; slot++) this.control(side, slot, inputs[side][slot] ?? IDLE, dt);
    }
    if (this.doubles) for (const side of ['near', 'far'] as const) this.keepApart(side);
    for (const side of ['near', 'far'] as const) {
      for (let slot = 0; slot < this.size; slot++) this.advanceSwing(side, slot, dt);
    }
    this.advanceShuttle(dt);
  }

  snapshot(): RallySnap {
    const sides = <T>(f: (side: Side) => T): Record<Side, T> => ({ near: f('near'), far: f('far') });
    const f = this.flight;
    return {
      phase: this.phase,
      server: this.server,
      serverSlot: this.serverSlot,
      receiverSlot: this.receiverSlot,
      court: this.court,
      teams: sides((side) => this.teams[side].map((p): [number, number] => [p.x, p.z])),
      pos: [this.pos.x, this.pos.y, this.pos.z],
      vel: [this.vel.x, this.vel.y, this.vel.z],
      lastHitter: this.lastHitter,
      lastHitterSlot: this.lastHitterSlot,
      lastShot: this.lastShot,
      flight: f && { ...f, landing: { ...f.landing }, crossing: f.crossing && { ...f.crossing } },
      flightId: this.flightId,
      hits: this.hits,
      best: this.best,
      swings: sides((side) => this.swingOf[side].map((w) => w && { ...w })),
      aims: sides((side) => [...this.aims[side]]),
      netTouched: this.netTouched,
      rng: this.rng.state,
    };
  }

  /** Takes on a snapshot (of a rally the same size); pending events are dropped. */
  restore(s: RallySnap): void {
    this.phase = s.phase;
    this.server = s.server;
    this.serverSlot = s.serverSlot;
    this.receiverSlot = s.receiverSlot;
    this.court = s.court;
    for (const side of ['near', 'far'] as const) {
      this.teams[side].forEach((p, slot) => {
        const at = s.teams[side][slot];
        if (at) [p.x, p.z] = at;
      });
      for (let slot = 0; slot < this.size; slot++) {
        const w = s.swings[side][slot];
        this.swingOf[side][slot] = w ? { ...w } : null;
        this.aims[side][slot] = s.aims[side][slot] ?? null;
      }
    }
    [this.pos.x, this.pos.y, this.pos.z] = s.pos;
    [this.vel.x, this.vel.y, this.vel.z] = s.vel;
    this.lastHitter = s.lastHitter;
    this.lastHitterSlot = s.lastHitterSlot;
    this.lastShot = s.lastShot;
    const f = s.flight;
    this.flight = f && { ...f, landing: { ...f.landing }, crossing: f.crossing && { ...f.crossing } };
    this.flightId = s.flightId;
    this.hits = s.hits;
    this.best = s.best;
    this.netTouched = s.netTouched;
    this.rng.state = s.rng;
    this.events = [];
  }

  /** Where the racket column of a player is right now. */
  column(side: Side, slot = 0): { x: number; z: number } {
    const p = this.teams[side][slot];
    return racketColumn(p.x, p.z, side);
  }

  private control(side: Side, slot: number, input: PlayerInput, dt: number): void {
    const p = this.teams[side][slot];
    const swing = this.swingOf[side][slot];
    // Holding left or right while hitting aims down that line.
    const aim = input.aim === undefined ? input.move.x : input.aim;
    this.aims[side][slot] = aim ? aim : null;

    // Feet stay put while waiting for a match serve and for the contact part of a swing.
    const waiting = this.phase === 'serve' && this.court !== null;
    if (!waiting && !(swing && swing.t < CONTACT_DELAY)) stepPlayer(p, input.move, dt);
    if (swing && !swing.contacted) this.assist(side, slot, swing, dt);

    for (const button of input.presses) {
      if (this.phase === 'serve') {
        if (this.server === side && this.serverSlot === slot) this.serve(side, slot, button);
      } else if (!this.swingOf[side][slot] && this.phase !== 'dead') {
        const jump = button === 'power' && this.predictContact().y >= SMASH_MIN_HEIGHT + 0.15;
        this.swingOf[side][slot] = { button, t: 0, jump, contacted: false };
        this.events.push({ type: 'swing', side, slot, button, jump });
      }
    }
  }

  /** Pushes two teammates apart if they crowd each other. */
  private keepApart(side: Side): void {
    const [a, b] = this.teams[side];
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    let d = Math.hypot(dx, dz);
    if (d >= TEAMMATE_GAP) return;
    if (d < 1e-4) {
      dx = 1;
      dz = 0;
      d = 1;
    }
    const push = (TEAMMATE_GAP - d) / 2;
    a.x -= (dx / d) * push;
    a.z -= (dz / d) * push;
    b.x += (dx / d) * push;
    b.z += (dz / d) * push;
    clampToHalf(a);
    clampToHalf(b);
  }

  /**
   * For the timing guide: how many seconds from now a key press would meet the incoming
   * shuttle best, for a player who stays where they are, where that contact would be, and
   * how good it would be. Null when nothing is coming this side's way or it is out of reach.
   */
  timingGuide(side: Side, horizon = 1, slot = 0): TimingGuide | null {
    if (this.phase !== 'play' || this.lastHitter === side) return null;
    const col = this.column(side, slot);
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
        best = { in: t, at: copy3(pos), quality: gradeContact(d) ?? 'weak', button: power <= soft ? 'power' : 'soft', smash: jump };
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
  private assist(side: Side, slot: number, swing: Swing, dt: number): void {
    if (this.phase !== 'play' || this.lastHitter === side) return;
    const at = this.predictContact(Math.max(0, CONTACT_DELAY - swing.t));
    if (sideOf(at.z) !== side) return;
    const col = this.column(side, slot);
    const dx = at.x - col.x;
    const dz = at.z - col.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-3 || d > ASSIST_RANGE) return;
    const move = Math.min(d, ASSIST_SPEED * dt);
    const p = this.teams[side][slot];
    p.x += (dx / d) * move;
    p.z += (dz / d) * move;
    clampToHalf(p);
  }

  private advanceSwing(side: Side, slot: number, dt: number): void {
    const swing = this.swingOf[side][slot];
    if (!swing) return;
    swing.t += dt;
    if (!swing.contacted && swing.t >= CONTACT_DELAY) {
      swing.contacted = true;
      this.tryContact(side, slot, swing);
    }
    if (swing.t >= SWING_TIME) this.swingOf[side][slot] = null;
  }

  private tryContact(side: Side, slot: number, swing: Swing): void {
    if (this.phase !== 'play' || this.lastHitter === side || sideOf(this.pos.z) !== side) {
      this.events.push({ type: 'whiff', side, slot });
      return;
    }
    const ideal = idealHeight(swing.button, swing.jump, this.pos.z);
    const quality = gradeContact(contactDistance(this.pos, this.column(side, slot), swing.jump, ideal));
    if (!quality) {
      this.events.push({ type: 'whiff', side, slot });
      return;
    }
    this.launch(side, slot, chooseShot(swing.button, this.pos), quality, this.aims[side][slot]);
  }

  private serve(side: Side, slot: number, button: Button): void {
    this.phase = 'play';
    // Serves always go where they are meant to; the rally is where mistakes happen.
    this.launch(side, slot, button === 'power' ? 'serveHigh' : 'serveShort', 'perfect', null);
  }

  private launch(side: Side, slot: number, shot: ShotType, quality: Quality, aimX: number | null): void {
    const plan = planShot(shot, this.pos, side, quality, aimX, this.rng, this.doubles);
    this.vel.x = plan.vel.x;
    this.vel.y = plan.vel.y;
    this.vel.z = plan.vel.z;
    this.lastHitter = side;
    this.lastHitterSlot = slot;
    this.lastShot = shot;
    this.netTouched = false;
    this.hits++;
    this.best = Math.max(this.best, this.hits);
    this.refreshFlight();
    this.events.push({ type: 'hit', side, slot, shot, quality, at: copy3(this.pos) });
  }

  private refreshFlight(): void {
    this.flight = simulateFlight(this.pos, this.vel);
    this.flightId++;
  }

  private advanceShuttle(dt: number): void {
    if (this.phase === 'serve') {
      // The server holds the shuttle out in front, at waist height.
      const col = this.column(this.server, this.serverSlot);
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
      reason = isInServiceCourt(at.x, at.z, receiver, this.court, this.doubles) ? 'in' : 'fault';
    } else {
      reason = isIn(at.x, at.z, this.doubles ? 'doubles' : 'singles') ? 'in' : 'out';
    }
    const winner = reason === 'in' ? hitter : receiver;
    this.phase = 'dead';
    this.events.push({ type: 'land', at, reason, side, winner });
  }
}

export function other(side: Side): Side {
  return side === 'near' ? 'far' : 'near';
}

function place(p: PlayerState, x: number, z: number): void {
  p.x = x;
  p.z = z;
}
