// Match scoring: rally-point games, deuce, a points cap, best of 1 or 3, who serves and
// from which court, and in doubles which of the two players serves and receives.
// Pure logic: no Three.js imports in src/game.

import type { Side } from './court';

export interface MatchConfig {
  /** Points needed to win a game: 11 (default) or 21. */
  pointsToWin: 11 | 21;
  /** Games in the match: best of 1 or best of 3. */
  bestOf: 1 | 3;
}

export const DEFAULT_MATCH: MatchConfig = { pointsToWin: 11, bestOf: 1 };

/** The service court: right when the server's score is even, left when it is odd. */
export type Court = 'right' | 'left';

export interface PointResult {
  winner: Side;
  /** Set when this point finished a game. */
  gameWinner: Side | null;
  /** Set when this point finished the match. */
  matchWinner: Side | null;
}

/** A match's progress as plain data (see `Match.snapshot`). */
export interface MatchSnap {
  score: Record<Side, number>;
  games: Record<Side, number>;
  history: Record<Side, number>[];
  server: Side;
  winner: Side | null;
  rightCourt: Record<Side, 0 | 1>;
}

export class Match {
  readonly config: MatchConfig;
  /** Points in the current game. */
  score: Record<Side, number> = { near: 0, far: 0 };
  /** Games won. */
  games: Record<Side, number> = { near: 0, far: 0 };
  /** Finished games' scores, oldest first. */
  history: Record<Side, number>[] = [];
  server: Side;
  winner: Side | null = null;
  /**
   * Doubles: which player (slot 0 or 1) of each team stands in its right service court.
   * Both start there with slot 0; a team swaps only when it wins a point on its own serve.
   */
  rightCourt: Record<Side, 0 | 1> = { near: 0, far: 0 };

  constructor(
    config: MatchConfig = DEFAULT_MATCH,
    firstServer: Side = 'near',
    readonly doubles = false,
  ) {
    this.config = config;
    this.server = firstServer;
  }

  snapshot(): MatchSnap {
    return {
      score: { ...this.score },
      games: { ...this.games },
      history: this.history.map((g) => ({ ...g })),
      server: this.server,
      winner: this.winner,
      rightCourt: { ...this.rightCourt },
    };
  }

  restore(s: MatchSnap): void {
    this.score = { ...s.score };
    this.games = { ...s.games };
    this.history = s.history.map((g) => ({ ...g }));
    this.server = s.server;
    this.winner = s.winner;
    this.rightCourt = { ...s.rightCourt };
  }

  /**
   * The same match seen from the other team: near and far swapped. The far team's players
   * online see themselves as the near team, so the scoreboard and calls read the right way.
   */
  mirrored(): Match {
    const m = new Match(this.config, this.server, this.doubles);
    const swap = <T>(r: Record<Side, T>): Record<Side, T> => ({ near: r.far, far: r.near });
    m.restore({
      score: swap(this.score),
      games: swap(this.games),
      history: this.history.map(swap),
      server: this.server === 'near' ? 'far' : 'near',
      winner: this.winner && (this.winner === 'near' ? 'far' : 'near'),
      rightCourt: swap(this.rightCourt),
    });
    return m;
  }

  /** The player in a team's right or left service court. Always 0 in singles. */
  slotIn(side: Side, court: Court): 0 | 1 {
    if (!this.doubles) return 0;
    const right = this.rightCourt[side];
    return court === 'right' ? right : ((1 - right) as 0 | 1);
  }

  /** Who serves: the serving team's player in the court its score calls for. */
  get serverSlot(): 0 | 1 {
    return this.slotIn(this.server, this.court);
  }

  /** Who receives: the other team's player diagonally opposite, in the same-named court. */
  get receiverSlot(): 0 | 1 {
    return this.slotIn(this.server === 'near' ? 'far' : 'near', this.court);
  }

  /** The cap: at 11 points a game ends at 15, at 21 points it ends at 30, whatever the lead. */
  get cap(): number {
    return this.config.pointsToWin === 11 ? 15 : 30;
  }

  get gamesToWin(): number {
    return Math.ceil(this.config.bestOf / 2);
  }

  get over(): boolean {
    return this.winner !== null;
  }

  /** Which court the server serves from (and the receiver receives in). */
  get court(): Court {
    return this.score[this.server] % 2 === 0 ? 'right' : 'left';
  }

  /** Both players one point from the game but level, e.g. 10–10 at 11 points. */
  get deuce(): boolean {
    const { near, far } = this.score;
    return near === far && near >= this.config.pointsToWin - 1;
  }

  /** The side that wins the game with its next point, if any. */
  get gamePoint(): Side | null {
    for (const side of ['near', 'far'] as const) {
      const other = side === 'near' ? 'far' : 'near';
      const s = this.score[side] + 1;
      if (this.wins(s, this.score[other])) return side;
    }
    return null;
  }

  private wins(mine: number, theirs: number): boolean {
    const target = this.config.pointsToWin;
    return mine >= this.cap || (mine >= target && mine - theirs >= 2);
  }

  /** Records a rally won by `winner`. Rally-point scoring: the winner also serves next. */
  point(winner: Side): PointResult {
    if (this.over) throw new Error('match is over');
    const loser = winner === 'near' ? 'far' : 'near';
    // Doubles: a point won on your own serve sends the server across to the other court
    // (partners swap); the receiving side never changes courts when it wins the serve back.
    if (this.doubles && winner === this.server) this.rightCourt[winner] = (1 - this.rightCourt[winner]) as 0 | 1;
    this.score[winner]++;
    this.server = winner;
    const result: PointResult = { winner, gameWinner: null, matchWinner: null };
    if (this.wins(this.score[winner], this.score[loser])) {
      result.gameWinner = winner;
      this.games[winner]++;
      this.history.push({ ...this.score });
      if (this.games[winner] >= this.gamesToWin) {
        this.winner = winner;
        result.matchWinner = winner;
      } else {
        this.score = { near: 0, far: 0 };
        this.rightCourt = { near: 0, far: 0 };
        // The winner of a game serves first in the next one.
        this.server = winner;
      }
    }
    return result;
  }
}
