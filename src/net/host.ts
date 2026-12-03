// The server side of an online match: runs the game, feeding each seat a person's inputs
// (applied on the tick the person's browser simulated them) or its computer player, and
// packs the state the browsers need. Pure: the Durable Object (src/server) calls it.

import { Game, SEAT_IDS, type GameConfig, type Inputs, type SeatId } from '../game/game';
import type { PlayerInput } from '../game/rally';
import type { Button } from '../game/shots';
import { SIM_DT } from '../game/shuttle';
import type { ServerMessage, TickEvent, WireInput, WireMove } from './protocol';

const IDLE: PlayerInput = { move: { x: 0, forward: 0, run: false }, presses: [] };
/** Inputs further ahead than this (2 s) are nonsense and dropped. */
const MAX_AHEAD = 240;
const MAX_QUEUE = 240;

const axis = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
const isButton = (b: unknown): b is Button => b === 'power' || b === 'soft';

/** A wire input as a player input (presses left out). */
export function fromWire(w: WireInput | WireMove): PlayerInput {
  return { move: { x: w.x, forward: w.f, run: w.r === 1 }, presses: [], aim: w.a === undefined ? null : w.a };
}

/** A player input as a wire move: three decimals, defaults left out. */
export function toWire(input: PlayerInput): WireMove {
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const w: WireMove = { x: round(input.move.x), f: round(input.move.forward) };
  if (input.move.run) w.r = 1;
  const aim = input.aim === undefined ? input.move.x : input.aim;
  if (aim) w.a = round(aim);
  return w;
}

export class MatchHost {
  readonly game: Game;
  /** Ticks simulated so far. */
  tick = 0;
  private readonly queues: Partial<Record<SeatId, WireInput[]>> = {};
  /** Each person's movement, held until their next input. */
  private readonly held: Partial<Record<SeatId, PlayerInput>> = {};
  /** What every seat did on the last tick. */
  private last: Inputs = {};
  private events: TickEvent[] = [];
  private readonly acks: Partial<Record<SeatId, number>> = {};
  private readonly late: Partial<Record<SeatId, number>> = {};

  constructor(
    readonly config: GameConfig,
    readonly seed: number,
  ) {
    this.game = new Game(config, seed);
    for (const e of this.game.drain()) this.events.push({ tick: 0, event: e });
  }

  get over(): boolean {
    return this.game.state === 'over';
  }

  /** Inputs from the person in `seat` (checked: they come off the network). */
  input(seat: SeatId, list: unknown): void {
    if (!this.game.humans.has(seat) || !Array.isArray(list)) return;
    const queue = (this.queues[seat] ??= []);
    for (const raw of list.slice(0, 64) as Partial<WireInput>[]) {
      const t = raw?.t;
      if (typeof t !== 'number' || !Number.isInteger(t) || t < 0 || t > this.tick + MAX_AHEAD) continue;
      const w: WireInput = { t, x: axis(raw.x), f: axis(raw.f) };
      if (raw.r === 1) w.r = 1;
      if (raw.a !== undefined) w.a = axis(raw.a);
      if (Array.isArray(raw.p)) w.p = raw.p.filter(isButton).slice(0, 2);
      queue.push(w);
      if (t < this.tick) this.late[seat] = (this.late[seat] ?? 0) + 1;
      this.acks[seat] = Math.max(this.acks[seat] ?? -1, t);
    }
    queue.sort((a, b) => a.t - b.t);
    if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
  }

  /** A person took or left a seat mid-match. */
  setHuman(seat: SeatId, human: boolean): void {
    this.game.setHuman(seat, human);
    delete this.queues[seat];
    delete this.held[seat];
    delete this.acks[seat];
  }

  /** One simulation step. */
  step(): void {
    const g = this.game;
    const inputs: Inputs = {};
    for (const seat of g.seats) {
      if (!g.humans.has(seat)) {
        inputs[seat] = g.aiOf(seat)?.step(g.rally, SIM_DT) ?? IDLE;
        continue;
      }
      // Everything due by this tick: the latest movement wins, presses add up (a late
      // press still counts, a tick or two later than it was meant).
      const queue = this.queues[seat] ?? [];
      let held = this.held[seat] ?? IDLE;
      const presses: Button[] = [];
      while (queue.length && queue[0].t <= this.tick) {
        const w = queue.shift()!;
        held = fromWire(w);
        if (w.p) presses.push(...w.p);
      }
      this.held[seat] = held;
      inputs[seat] = { ...held, presses };
    }
    this.last = inputs;
    g.step(SIM_DT, inputs);
    for (const e of g.drain()) this.events.push({ tick: this.tick, event: e });
    this.tick++;
  }

  /** Steps until `tick` is reached. */
  stepTo(tick: number): void {
    while (this.tick < tick && !this.over) this.step();
  }

  /** The state for the browsers, with what happened since the last one. */
  state(): Extract<ServerMessage, { type: 'state' }> {
    const moves: Partial<Record<SeatId, WireMove>> = {};
    for (const seat of SEAT_IDS) {
      const input = this.last[seat];
      if (input) moves[seat] = toWire(input);
    }
    const events = this.events;
    this.events = [];
    return { type: 'state', tick: this.tick, snap: this.game.snapshot(), moves, events, acks: { ...this.acks }, late: { ...this.late } };
  }

  /** What a browser joining (or coming back) needs to start drawing the match (the server adds who is who). */
  start(): Pick<Extract<ServerMessage, { type: 'start' }>, 'type' | 'config' | 'seed' | 'tick' | 'snap'> {
    return { type: 'start', config: { ...this.config, humans: [...this.game.humans] }, seed: this.seed, tick: this.tick, snap: this.game.snapshot() };
  }

  /** The score so far, for a draw. */
  get score(): { games: [number, number][]; current: [number, number] | null } {
    const m = this.game.match;
    if (!m) return { games: [], current: null };
    return { games: m.history.map((g): [number, number] => [g.near, g.far]), current: m.over ? null : [m.score.near, m.score.far] };
  }
}
