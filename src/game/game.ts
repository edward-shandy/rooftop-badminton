// The game around the rallies: practice (endless rallies with the practice partner) or a
// match against the computer (scoring, serve order, service courts, game and match end).
// Pure logic: no Three.js imports in src/game. Step it at SIM_DT.

import { Ai, type AiLevel } from './ai';
import type { Side } from './court';
import { DEFAULT_MATCH, Match, type MatchConfig, type PointResult } from './match';
import { Rally, type EndReason, type PlayerInput, type RallyEvent } from './rally';

export type Mode = 'practice' | 'match';
export type Level = Exclude<AiLevel, 'practice'>;

export interface GameConfig {
  mode: Mode;
  level: Level;
  match: MatchConfig;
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
  readonly ai: Ai;
  state: GameState = 'playing';
  private timer = 0;
  private events: GameEvent[] = [];
  private newGame = false;

  constructor(config: GameConfig = DEFAULT_GAME, seed = 1) {
    this.config = config;
    this.rally = new Rally(seed);
    this.ai = new Ai('far', config.mode === 'practice' ? 'practice' : config.level, seed * 31 + 7);
    this.match = config.mode === 'match' ? new Match(config.match, 'near') : null;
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

    const far = this.ai.step(this.rally, dt);
    this.rally.step(dt, near, far);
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
    if (this.match) this.rally.startPoint(this.match.server, this.match.court);
    else this.rally.startPoint('near', null);
  }
}
