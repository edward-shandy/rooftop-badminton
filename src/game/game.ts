// The game around the rallies: practice (endless rallies with the practice partner) or a
// match (scoring, serve order, service courts, game and match end). Every seat is played
// by a person (input from outside) or by the computer; offline that is you in near0, online
// any seat may be a person.
// Pure logic: no Three.js imports in src/game. Step it at SIM_DT.

import { Ai, HUMAN_BIAS, type AiLevel } from './ai';
import type { Side } from './court';
import { DEFAULT_MATCH, Match, type MatchConfig, type MatchSnap, type PointResult } from './match';
import { Rally, type EndReason, type PlayerInput, type RallyEvent, type RallySnap } from './rally';

export type Mode = 'practice' | 'match';
export type Level = Exclude<AiLevel, 'practice'>;

/** Singles: one a side. Doubles: two a side. */
export type Format = 'singles' | 'doubles';

/** A place on court: side and slot. near0 is you offline. */
export type SeatId = 'near0' | 'near1' | 'far0' | 'far1';
export const SEAT_IDS: readonly SeatId[] = ['near0', 'near1', 'far0', 'far1'];
export const seatOf = (side: Side, slot: number): SeatId => `${side}${slot ? 1 : 0}` as SeatId;
export const sideOfSeat = (seat: SeatId): Side => (seat.startsWith('near') ? 'near' : 'far');
export const slotOfSeat = (seat: SeatId): number => (seat.endsWith('1') ? 1 : 0);

export interface GameConfig {
  mode: Mode;
  level: Level;
  match: MatchConfig;
  /** Singles when left out. Practice is always singles. */
  format?: Format;
  /** Level of each computer seat; `level` for any not listed. */
  seatLevels?: Partial<Record<SeatId, Level>>;
  /** Seats people play; the computer plays the rest. ['near0'] when left out. */
  humans?: SeatId[];
  /**
   * Online: a person who has not served after this many seconds serves high on their own,
   * so one idle player cannot hold up everyone. Offline there is no limit.
   */
  autoServe?: number;
}

export const DEFAULT_GAME: GameConfig = { mode: 'match', level: 'normal', match: DEFAULT_MATCH };

export type GameEvent =
  | RallyEvent
  | { type: 'point'; winner: Side; reason: EndReason; result: PointResult | null }
  | { type: 'gameStart'; game: number }
  | { type: 'matchOver'; winner: Side };

export type GameState = 'playing' | 'between' | 'over';

/** Inputs by seat. */
export type Inputs = Partial<Record<SeatId, PlayerInput>>;

/** A game's progress as plain data (see `Game.snapshot`). The computer players' minds are left out. */
export interface GameSnap {
  state: GameState;
  timer: number;
  newGame: boolean;
  rally: RallySnap;
  match: MatchSnap | null;
  /** Seconds the current serve has been waiting. */
  serveWait: number;
}

/** Pauses after a point, after a game, and before the result screen, seconds. */
const POINT_PAUSE = 1.6;
const GAME_PAUSE = 2.8;

const IDLE: PlayerInput = { move: { x: 0, forward: 0, run: false }, presses: [] };

export class Game {
  readonly config: GameConfig;
  readonly rally: Rally;
  readonly match: Match | null;
  /** The seats in play: two in singles, four in doubles. */
  readonly seats: SeatId[];
  /** Seats people play. */
  readonly humans = new Set<SeatId>();
  /** The computer player of every other seat. */
  private ais: Partial<Record<SeatId, Ai>> = {};
  private readonly seed: number;
  state: GameState = 'playing';
  private timer = 0;
  private events: GameEvent[] = [];
  private newGame = false;
  /** Seconds the current serve has waited (see `GameConfig.autoServe`). */
  serveWait = 0;

  constructor(config: GameConfig = DEFAULT_GAME, seed = 1) {
    this.config = config;
    this.seed = seed;
    const doubles = config.mode === 'match' && config.format === 'doubles';
    this.rally = new Rally(seed, doubles ? 2 : 1);
    this.seats = doubles ? [...SEAT_IDS] : ['near0', 'far0'];
    for (const seat of config.humans ?? ['near0']) if (this.seats.includes(seat)) this.humans.add(seat);
    this.makeAis();
    this.match = config.mode === 'match' ? new Match(config.match, 'near', doubles) : null;
    this.rally.drain();
    this.startPoint();
    this.events.push({ type: 'gameStart', game: 1 });
  }

  /** The computer player of a seat, if the computer plays it. */
  aiOf(seat: SeatId): Ai | null {
    return this.ais[seat] ?? null;
  }

  /**
   * Hands a seat to a person or to the computer (online: someone joined or left mid-match).
   * The computer players of that team are rebuilt, so they share the shuttle sensibly.
   */
  setHuman(seat: SeatId, human: boolean): void {
    if (!this.seats.includes(seat) || this.humans.has(seat) === human) return;
    if (human) this.humans.add(seat);
    else this.humans.delete(seat);
    this.makeAis(sideOfSeat(seat));
  }

  private makeAis(only?: Side): void {
    const c = this.config;
    const practice = c.mode === 'practice';
    for (const seat of this.seats) {
      const side = sideOfSeat(seat);
      const slot = slotOfSeat(seat);
      if (only && side !== only) continue;
      delete this.ais[seat];
      if (this.humans.has(seat)) continue;
      // Without a level of its own, a partner of a person plays a level up from Easy
      // opponents, so a beginner is carried a little.
      const mate = seatOf(side, 1 - slot);
      const nextToHuman = this.rally.doubles && this.humans.has(mate);
      const fallback = nextToHuman && c.level === 'easy' ? 'normal' : c.level;
      const level: AiLevel = practice ? 'practice' : (c.seatLevels?.[seat] ?? fallback);
      const seed = side === 'far' ? this.seed * 31 + 7 + slot * 101 : slot ? this.seed * 17 + 3 : this.seed * 13 + 5;
      this.ais[seat] = new Ai(side, level, seed, slot, nextToHuman ? HUMAN_BIAS : 0);
    }
  }

  /** Game number, from 1. */
  get gameNumber(): number {
    return this.match ? this.match.history.length + (this.match.over ? 0 : 1) : 1;
  }

  drain(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /**
   * One step. `input` is near0's input (offline), or inputs by seat. A seat with an input
   * uses it, even a computer seat (an online browser feeds every seat what the server
   * last said); a seat without one is played by its computer player, or stands still.
   */
  step(dt: number, input: PlayerInput | Inputs): void {
    if (this.state === 'over') return;
    const inputs: Inputs = 'move' in input ? { near0: input as PlayerInput } : { ...input };
    this.autoServe(inputs, dt);
    const team = (side: Side) =>
      this.seats
        .filter((seat) => sideOfSeat(seat) === side)
        .map((seat) => inputs[seat] ?? this.ais[seat]?.step(this.rally, dt) ?? IDLE);
    this.rally.step(dt, team('near'), team('far'));
    for (const e of this.rally.drain()) {
      this.events.push(e);
      if (e.type === 'land') this.pointOver(e.winner, e.reason);
    }

    if (this.state === 'between') {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.match?.over) {
          this.state = 'over';
          this.events.push({ type: 'matchOver', winner: this.match.winner! });
          return;
        }
        this.state = 'playing';
        if (this.newGame) {
          this.newGame = false;
          this.events.push({ type: 'gameStart', game: this.gameNumber });
        }
        this.startPoint();
      }
    }
  }

  /** Seconds until the server is served for automatically, or null when it will not be. */
  get autoServeIn(): number | null {
    const r = this.rally;
    const limit = this.config.autoServe;
    if (!limit || r.phase !== 'serve' || this.state !== 'playing' || !this.humans.has(seatOf(r.server, r.serverSlot))) return null;
    return Math.max(0, limit - this.serveWait);
  }

  private autoServe(inputs: Inputs, dt: number): void {
    const r = this.rally;
    if (r.phase !== 'serve' || this.state !== 'playing') {
      this.serveWait = 0;
      return;
    }
    this.serveWait += dt;
    const left = this.autoServeIn;
    if (left === null || left > 0) return;
    const seat = seatOf(r.server, r.serverSlot);
    const input = inputs[seat] ?? IDLE;
    inputs[seat] = { ...input, presses: [...input.presses, 'power'] };
  }

  snapshot(): GameSnap {
    return {
      state: this.state,
      timer: this.timer,
      newGame: this.newGame,
      rally: this.rally.snapshot(),
      match: this.match?.snapshot() ?? null,
      serveWait: this.serveWait,
    };
  }

  /** Takes on a snapshot of a game with the same config; pending events are dropped. */
  restore(s: GameSnap): void {
    this.state = s.state;
    this.timer = s.timer;
    this.newGame = s.newGame;
    this.serveWait = s.serveWait ?? 0;
    this.rally.restore(s.rally);
    if (this.match && s.match) this.match.restore(s.match);
    this.events = [];
  }

  private pointOver(winner: Side, reason: EndReason): void {
    const result = this.match ? this.match.point(winner) : null;
    this.events.push({ type: 'point', winner, reason, result });
    this.state = 'between';
    this.timer = result?.gameWinner ? GAME_PAUSE : POINT_PAUSE;
    this.newGame = !!result?.gameWinner && !result.matchWinner;
  }

  private startPoint(): void {
    if (this.match) this.rally.startPoint(this.match.server, this.match.court, this.match.serverSlot, this.match.receiverSlot);
    else this.rally.startPoint('near', null);
  }
}
