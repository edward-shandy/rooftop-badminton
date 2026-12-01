// The game around the rallies: practice (endless rallies with the practice partner) or a
// match against the computer (scoring, serve order, service courts, game and match end).
// Pure logic: no Three.js imports in src/game. Step it at SIM_DT.

import { Ai, HUMAN_BIAS, type AiLevel } from './ai';
import type { Side } from './court';
import { DEFAULT_MATCH, Match, type MatchConfig, type PointResult } from './match';
import { Rally, type EndReason, type PlayerInput, type RallyEvent } from './rally';

export type Mode = 'practice' | 'match';
export type Level = Exclude<AiLevel, 'practice'>;

/** Singles: one a side. Doubles: you and a computer partner against two computer players. */
export type Format = 'singles' | 'doubles';

export interface GameConfig {
  mode: Mode;
  level: Level;
  match: MatchConfig;
  /** Singles when left out. Practice is always singles. */
  format?: Format;
  /** Level of each computer seat (near1, far0, far1); `level` for any not listed. */
  seatLevels?: Partial<Record<'near1' | 'far0' | 'far1', Level>>;
}

export const DEFAULT_GAME: GameConfig = { mode: 'match', level: 'normal', match: DEFAULT_MATCH };

export type GameEvent =
  | RallyEvent
  | { type: 'point'; winner: Side; reason: EndReason; result: PointResult | null }
  | { type: 'gameStart'; game: number }
  | { type: 'matchOver'; winner: Side };

export type GameState = 'playing' | 'between' | 'over';

/** Pauses after a point, after a game, and before the result screen, seconds. */
const POINT_PAUSE = 1.6;
const GAME_PAUSE = 2.8;

export class Game {
  readonly config: GameConfig;
  readonly rally: Rally;
  readonly match: Match | null;
  /** The computer player opposite (the first of the far team). */
  readonly ai: Ai;
  /** Every computer player of the far team, and the near player's partner in doubles. */
  readonly farAis: Ai[];
  readonly partner: Ai | null;
  state: GameState = 'playing';
  private timer = 0;
  private events: GameEvent[] = [];
  private newGame = false;

  constructor(config: GameConfig = DEFAULT_GAME, seed = 1) {
    this.config = config;
    const doubles = config.mode === 'match' && config.format === 'doubles';
    this.rally = new Rally(seed, doubles ? 2 : 1);
    const practice = config.mode === 'practice';
    const levelOf = (seat: 'near1' | 'far0' | 'far1'): AiLevel => (practice ? 'practice' : (config.seatLevels?.[seat] ?? config.level));
    this.farAis = doubles
      ? [0, 1].map((slot) => new Ai('far', levelOf(slot ? 'far1' : 'far0'), seed * 31 + 7 + slot * 101, slot))
      : [new Ai('far', levelOf('far0'), seed * 31 + 7)];
    this.ai = this.farAis[0];
    // Without a level of its own, the partner plays a level up from Easy opponents so a
    // beginner is carried a little.
    const partnerLevel = config.seatLevels?.near1 ?? (config.level === 'easy' ? 'normal' : config.level);
    this.partner = doubles ? new Ai('near', partnerLevel, seed * 17 + 3, 1, HUMAN_BIAS) : null;
    this.match = config.mode === 'match' ? new Match(config.match, 'near', doubles) : null;
    this.rally.drain();
    this.startPoint();
    this.events.push({ type: 'gameStart', game: 1 });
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

  step(dt: number, near: PlayerInput): void {
    if (this.state === 'over') return;

    const far = this.farAis.map((ai) => ai.step(this.rally, dt));
    const nearTeam = this.partner ? [near, this.partner.step(this.rally, dt)] : near;
    this.rally.step(dt, nearTeam, far);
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
