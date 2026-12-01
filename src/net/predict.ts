// The browser side of an online match. The browser runs the same game as the server a few
// ticks ahead of it, so your own player answers the keys at once and the shuttle flies
// smoothly. Every seat but yours plays what the server last said it was doing. When the
// server's state for a tick arrives, the game goes back to it and replays your inputs
// since then; anything that moved because of that is eased into place over a few frames
// instead of jumping. Pure: no DOM.

import { Game, type GameConfig, type GameEvent, type GameSnap, type Inputs, type SeatId } from '../game/game';
import type { Side } from '../game/court';
import type { PlayerInput } from '../game/rally';
import { SIM_DT } from '../game/shuttle';
import { fromWire } from './host';
import type { ServerMessage } from './protocol';

type StateMessage = Extract<ServerMessage, { type: 'state' }>;

/** How fast a correction eases out (seconds to about a third). */
const EASE = 0.08;
/** Bigger corrections than these are a new situation (a new point, a serve) and snap. */
const SNAP_PLAYER = 1.6;
const SNAP_SHUTTLE = 4;

const NO_PRESSES: PlayerInput['presses'] = [];

export class Predictor {
  readonly game: Game;
  /** Ticks simulated: the game's state is the one after this many. */
  tick: number;
  /** Your inputs by tick, kept until the server has caught up with them. */
  private readonly history = new Map<number, PlayerInput>();
  /** What every other seat was last doing, by the server. */
  private others: Inputs = {};
  /** Drawing offsets still easing out after a correction. */
  private readonly offsets = new Map<string, { x: number; y: number; z: number }>();
  /** For checking how well prediction holds up: replays, ticks replayed, and correction sizes in metres. */
  readonly stats = { states: 0, replayed: 0, maxReplay: 0, mine: 0, maxMine: 0, shuttle: 0, maxShuttle: 0 };

  constructor(
    config: GameConfig,
    seed: number,
    readonly me: SeatId,
    tick: number,
    snap: GameSnap,
  ) {
    // Every seat is fed from outside here (yours from the keys, the rest from the server),
    // so the browser runs no computer players of its own.
    this.game = new Game({ ...config, humans: ['near0', 'near1', 'far0', 'far1'] }, seed);
    this.game.restore(snap);
    this.tick = tick;
  }

  /** One step with your input; returns what happened (for your own hits, at once). */
  advance(input: PlayerInput): GameEvent[] {
    this.history.set(this.tick, input);
    this.game.step(SIM_DT, this.inputs(input));
    this.tick++;
    return this.game.drain();
  }

  /** Takes in the server's state and replays your inputs on top of it. */
  receive(m: StateMessage): void {
    this.others = {};
    for (const [seat, w] of Object.entries(m.moves) as [SeatId, NonNullable<StateMessage['moves'][SeatId]>][]) {
      if (seat !== this.me) this.others[seat] = { ...fromWire(w), presses: NO_PRESSES };
    }
    for (const t of this.history.keys()) if (t < m.tick - 1) this.history.delete(t);
    if (m.tick >= this.tick) {
      // We were behind the server (just joined, or a long stall): take its state as it is.
      this.game.restore(m.snap);
      this.tick = m.tick;
      this.offsets.clear();
      return;
    }
    this.stats.states++;
    const replay = this.tick - m.tick;
    this.stats.replayed += replay;
    this.stats.maxReplay = Math.max(this.stats.maxReplay, replay);
    const before = this.drawn();
    this.game.restore(m.snap);
    // Presses the server has not had yet will land on its next tick: replay them there.
    const acked = m.acks[this.me] ?? -1;
    const late: PlayerInput['presses'] = [];
    for (const [t, input] of this.history) if (t < m.tick && t > acked) late.push(...input.presses);
    for (let t = m.tick; t < this.tick; t++) {
      const mine = this.history.get(t) ?? this.history.get(t - 1);
      const input = mine ? { ...mine, presses: t === m.tick ? [...late, ...mine.presses] : mine.presses } : undefined;
      this.game.step(SIM_DT, this.inputs(input));
    }
    this.game.drain(); // already shown, or the server will tell
    const after = this.drawn();
    for (const [key, a] of before) {
      const b = after.get(key);
      if (!b) {
        this.offsets.delete(key);
        continue;
      }
      const d = { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
      const size = Math.hypot(d.x, d.y, d.z);
      if (key === 'shuttle' && size > 0.05) {
        this.stats.shuttle++;
        this.stats.maxShuttle = Math.max(this.stats.maxShuttle, size);
      } else if (key === this.me && size > 0.05) {
        this.stats.mine++;
        this.stats.maxMine = Math.max(this.stats.maxMine, size);
      }
      const limit = key === 'shuttle' ? SNAP_SHUTTLE : SNAP_PLAYER;
      const o = this.offsets.get(key) ?? { x: 0, y: 0, z: 0 };
      const next = { x: o.x + d.x, y: o.y + d.y, z: o.z + d.z };
      if (Math.hypot(next.x, next.y, next.z) > limit) this.offsets.delete(key);
      else this.offsets.set(key, next);
    }
  }

  /** Eases the corrections out; call once per frame. */
  ease(dt: number): void {
    const k = Math.exp(-dt / EASE);
    for (const [key, o] of this.offsets) {
      o.x *= k;
      o.y *= k;
      o.z *= k;
      if (Math.hypot(o.x, o.y, o.z) < 1e-3) this.offsets.delete(key);
    }
  }

  /** Where to draw a player: the game's position plus what is left of a correction. */
  player(side: Side, slot: number): { x: number; z: number } {
    const p = this.game.rally.teams[side][slot];
    const o = this.offsets.get(`${side}${slot}`);
    return o ? { x: p.x + o.x, z: p.z + o.z } : { x: p.x, z: p.z };
  }

  /** Where to draw the shuttle. */
  shuttle(): { x: number; y: number; z: number } {
    const p = this.game.rally.pos;
    const o = this.offsets.get('shuttle');
    return o ? { x: p.x + o.x, y: Math.max(0, p.y + o.y), z: p.z + o.z } : { x: p.x, y: p.y, z: p.z };
  }

  private inputs(mine: PlayerInput | undefined): Inputs {
    return mine ? { ...this.others, [this.me]: mine } : { ...this.others };
  }

  private drawn(): Map<string, { x: number; y: number; z: number }> {
    const r = this.game.rally;
    const out = new Map<string, { x: number; y: number; z: number }>();
    for (const side of ['near', 'far'] as const) r.teams[side].forEach((p, slot) => out.set(`${side}${slot}`, { x: p.x, y: 0, z: p.z }));
    if (r.phase === 'play') out.set('shuttle', { ...r.pos });
    return out;
  }
}
