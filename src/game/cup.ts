// A cup: a knockout draw in the BWF style, for any number of entrants from 2 to 16.
//
// The draw is the next power of two up from the entrants (3 entrants play in a draw of 4,
// 11 in a draw of 16); the empty lines are byes, given to the strongest entrants first.
// Seeds sit where BWF (and tennis) draws put them: seed 1 on the top line, seed 2 on the
// bottom line, seeds 3–4 drawn by lot into the other quarters, seeds 5–8 into the other
// eighths, each on the edge of its section that keeps the seeds apart until they should
// meet (1 and 2 only in the final, 1–4 not before the semi-finals). Everyone else is
// drawn at random into the lines left.
//
// Matches between computer entrants are decided by `simulateMatch`, which plays the real
// game (the same simulation, no drawing) as fast as it runs.
// Pure logic: no Three.js or DOM, so a server can run cups too. Plain JSON, so a cup can
// be saved and sent as it is.

import { Game, type Format, type Level, type SeatId } from './game';
import type { MatchConfig } from './match';
import { createRng } from './rng';
import { PEOPLE, type Room } from './room';
import { SIM_DT } from './shuttle';

export const CUP_MIN = 2;
export const CUP_MAX = 16;
/** Doubles needs two characters a team and nobody twice: 12 teams fit the 27 characters. */
export const CUP_MAX_DOUBLES = 12;
/** Your entrant's id in a cup you play on your own. */
export const YOU = 'you';

/** How strong the computer entrants are: a spread (some Hard, some Easy) or all one level. */
export type CupRivals = 'mixed' | Level;

export interface CupSetup {
  format: Format;
  entrants: number;
  match: MatchConfig;
  rivals: CupRivals;
}

export const DEFAULT_CUP: CupSetup = { format: 'singles', entrants: 8, match: { pointsToWin: 21, bestOf: 1 }, rivals: 'mixed' };

/** The most entrants a format allows. */
export const cupMax = (format: Format) => (format === 'doubles' ? CUP_MAX_DOUBLES : CUP_MAX);

/**
 * `count` computer entrants in characters not in `taken`, `per` characters each, named
 * after them. With `rivals` 'mixed' the strongest third is Hard, the middle Normal and the
 * rest Easy.
 */
function computerEntrants(count: number, per: number, taken: string[], rivals: CupRivals, rng: () => number): EntrantSpec[] {
  const pool = PEOPLE.map((p) => p.id).filter((id) => !taken.includes(id));
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const list: EntrantSpec[] = [];
  for (let i = 0; i < count; i++) {
    const level: Level = rivals !== 'mixed' ? rivals : i < Math.ceil(count / 3) ? 'hard' : i < Math.ceil((count * 2) / 3) ? 'normal' : 'easy';
    // Out of fresh characters (only in the largest doubles cups): reuse from the start.
    const characters = pool.length >= per ? pool.splice(0, per) : PEOPLE.slice(i * per, i * per + per).map((p) => p.id);
    list.push({ id: `cpu${i}`, name: namesOf(characters), characters, human: false, level });
  }
  return list;
}

const namesOf = (ids: string[]) => ids.map((id) => PEOPLE.find((p) => p.id === id)?.name ?? id).join(' & ');

/**
 * The entrants of a cup you play against the computer: you (with a computer partner in
 * doubles), and computer entrants in characters nobody else wears.
 */
export function soloEntrants(setup: CupSetup, you: { name: string; character: string }, seed: number): EntrantSpec[] {
  const rng = createRng(seed ^ 0x5eed);
  const n = Math.max(CUP_MIN, Math.min(cupMax(setup.format), setup.entrants));
  const per = setup.format === 'doubles' ? 2 : 1;
  const others = computerEntrants(n - 1, per, [you.character], setup.rivals, rng);
  // In doubles your partner is a character none of them wears.
  const partnerLevel: Level = setup.rivals === 'hard' ? 'hard' : 'normal';
  if (per === 1) return [{ id: YOU, name: you.name || 'You', characters: [you.character], human: true, level: partnerLevel }, ...others];
  const extra = computerEntrants(1, 1, [you.character, ...others.flatMap((e) => e.characters)], 'normal', rng)[0];
  return [{ id: YOU, name: you.name || 'You', characters: [you.character, extra.characters[0]], human: true, level: partnerLevel }, ...others];
}

/** A room seat in a cup: whose entrant it is (people only). */
export const entrantOfSeat = (format: Format, seat: SeatId): string => (format === 'doubles' ? `team:${seat.startsWith('near') ? 'near' : 'far'}` : `seat:${seat}`);

/**
 * The entrants of an online cup from a room: every person (singles), or every side with a
 * person in it as a team (doubles, the other seat of the side played by the computer at
 * its level), then computer entrants up to the room's number in characters nobody wears.
 */
export function roomEntrants(room: Room, seed: number): EntrantSpec[] {
  const rng = createRng(seed ^ 0xc0ffee);
  const cup = room.cup!;
  const people: EntrantSpec[] = [];
  if (room.format === 'doubles') {
    for (const side of ['near', 'far'] as const) {
      const seats = room.seats.filter((s) => s.side === side).sort((a, b) => a.slot - b.slot);
      const persons = seats.filter((s) => s.human);
      if (!persons.length) continue;
      const partner = seats.find((s) => !s.human);
      people.push({
        id: `team:${side}`,
        name: seats.map((s) => (s.human ? s.name || 'Player' : s.name)).join(' & '),
        characters: seats.map((s) => s.character),
        human: true,
        level: partner?.level ?? 'normal',
      });
    }
  } else {
    for (const s of room.seats.filter((x) => x.human)) {
      people.push({ id: `seat:${s.id}`, name: s.name || 'Player', characters: [s.character], human: true, level: 'normal' });
    }
  }
  const per = room.format === 'doubles' ? 2 : 1;
  const n = Math.max(CUP_MIN, people.length, Math.min(cupMax(room.format), cup.entrants));
  const taken = room.seats.map((s) => s.character).filter(Boolean);
  return [...people, ...computerEntrants(n - people.length, per, taken, cup.rivals, rng)];
}

export interface Entrant {
  id: string;
  /** Shown on the draw: a person's name, or the characters' names for the computer. */
  name: string;
  /** One character in singles, two in doubles. */
  characters: string[];
  /** Set for a person; the computer plays everyone else, at `level`. */
  human: boolean;
  level: Level;
  /** Seed number from 1, or null for an unseeded entrant. */
  seed: number | null;
}

export interface CupMatch {
  id: string;
  /** Round from 0 (the first), and the match's place in the round from the top. */
  round: number;
  index: number;
  /** Entrant ids, top and bottom of the pairing; null while not known yet (or a bye). */
  a: string | null;
  b: string | null;
  /** The entrant who went through, once decided. */
  winner: string | null;
  /** Won on a bye: no match was played. */
  bye: boolean;
  /** Finished games, each as [a's points, b's points]. */
  games: [number, number][];
}

/** A match being played, its score so far: finished games and the game in progress. */
export type LiveScore = { games: [number, number][]; current: [number, number] | null };

export interface Cup {
  format: Format;
  match: MatchConfig;
  /** Lines in the draw: 2, 4, 8 or 16. */
  size: number;
  entrants: Entrant[];
  /** The entrant id on each line of the draw (top to bottom), or null for a bye. */
  lines: (string | null)[];
  /** Every match, round by round. */
  rounds: CupMatch[][];
}

/** How strong an entrant is taken to be when seeding: people count as Normal unless asked. */
const STRENGTH: Record<Level, number> = { easy: 1, normal: 2, hard: 3 };

export interface EntrantSpec {
  id: string;
  name: string;
  characters: string[];
  human: boolean;
  level: Level;
  /** Seeding strength; the level's when left out. Higher is seeded first. */
  strength?: number;
}

/** The draw size for a number of entrants: the next power of two, at least 2. */
export function drawSize(entrants: number): number {
  let size = 2;
  while (size < entrants) size *= 2;
  return size;
}

/** How many seeds a draw has: 2 up to a draw of 8, then a quarter of the lines. */
export function seedCount(size: number, entrants: number): number {
  return Math.min(entrants, size <= 8 ? 2 : size / 4);
}

/**
 * The lines seeds go on, by seed group: [[seed 1], [seed 2], [3, 4 lines], [5–8 lines], …].
 * Seeds 1 and 2 get the top and bottom lines; each later group takes, in every section of
 * its size that holds no seed yet, the edge line that keeps it away from the seeds above
 * (top half: the top line for seeds 3–4, the bottom line for 5–8; the bottom half mirrors).
 * Lines are 0-based.
 */
export function seedLines(size: number): number[][] {
  const groups: number[][] = [[0], [size - 1]];
  let sections = 4;
  let level = 1;
  while (sections <= size) {
    const span = size / sections;
    const taken = new Set(groups.flat());
    const group: number[] = [];
    for (let s = 0; s < sections; s++) {
      const first = s * span;
      const last = first + span - 1;
      let free = true;
      for (let l = first; l <= last; l++) if (taken.has(l)) free = false;
      if (!free) continue;
      const topHalf = first < size / 2;
      // Odd levels (seeds 3–4, 9–16) sit on the outer edge, even levels mirror it.
      const top = level % 2 === 1 ? topHalf : !topHalf;
      group.push(top ? first : last);
    }
    groups.push(group);
    sections *= 2;
    level++;
  }
  return groups;
}

/** The line a line meets in the first round. */
const partner = (line: number) => line ^ 1;

const ROUND_NAMES = ['Final', 'Semi-final', 'Quarter-final', 'Round of 16'];

/** The round's name, counted back from the final. */
export function roundName(cup: Cup, round: number): string {
  return ROUND_NAMES[cup.rounds.length - 1 - round] ?? `Round ${round + 1}`;
}

/**
 * Makes the draw. Entrants are seeded by strength (ties broken by lot), byes go to the
 * strongest first, and everything left to chance is drawn with `seed`.
 */
export function createCup(specs: EntrantSpec[], format: Format, match: MatchConfig, seed: number): Cup {
  if (specs.length < CUP_MIN || specs.length > CUP_MAX) throw new Error(`a cup needs ${CUP_MIN}–${CUP_MAX} entrants`);
  const rng = createRng(seed);
  const shuffle = <T>(items: T[]): T[] => {
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const size = drawSize(specs.length);
  // Strongest first; the shuffle first makes ties fall by lot.
  const ranked = shuffle(specs).sort((x, y) => (y.strength ?? STRENGTH[y.level]) - (x.strength ?? STRENGTH[x.level]));
  const seeds = seedCount(size, specs.length);
  const entrants: Entrant[] = ranked.map((s, i) => ({
    id: s.id,
    name: s.name,
    characters: [...s.characters],
    human: s.human,
    level: s.level,
    seed: i < seeds ? i + 1 : null,
  }));

  const lines: (string | null | undefined)[] = new Array(size).fill(undefined);
  // Seeds: 1 and 2 fixed, each later group drawn by lot into its group's lines.
  const groups = seedLines(size);
  let next = 0;
  const seedLineOf: number[] = [];
  for (const group of groups) {
    for (const line of shuffle(group)) {
      if (next < seeds) lines[line] = entrants[next++].id;
      seedLineOf.push(line);
    }
  }
  // Byes: opposite the seed lines in seed order (seeds first, then the lines further
  // seeds would have had), so they go to the strongest and spread over the draw.
  let byes = size - specs.length;
  for (const line of seedLineOf) {
    if (byes === 0) break;
    if (lines[line] === null || lines[partner(line)] !== undefined) continue;
    lines[partner(line)] = null;
    byes--;
  }
  // The strongest unseeded entrants get the lines facing byes, the rest are drawn into
  // what is left.
  const rest = entrants.slice(seeds);
  const facingBye = seedLineOf.filter((l) => lines[l] === undefined && lines[partner(l)] === null);
  for (const line of facingBye) lines[line] = rest.shift()!.id;
  const open = shuffle(lines.map((v, i) => (v === undefined ? i : -1)).filter((i) => i >= 0));
  for (const e of shuffle(rest)) lines[open.shift()!] = e.id;

  const cup: Cup = { format, match: { ...match }, size, entrants, lines: lines as (string | null)[], rounds: [] };
  for (let r = 0, count = size / 2; count >= 1; r++, count /= 2) {
    cup.rounds.push(Array.from({ length: count }, (_, index) => ({ id: `r${r}m${index}`, round: r, index, a: null, b: null, winner: null, bye: false, games: [] })));
  }
  cup.rounds[0].forEach((m, i) => {
    m.a = cup.lines[2 * i];
    m.b = cup.lines[2 * i + 1];
  });
  settleByes(cup);
  return cup;
}

/** Sends an entrant facing a bye straight through. */
function settleByes(cup: Cup): void {
  for (const m of cup.rounds[0]) {
    if (m.winner || (m.a && m.b)) continue;
    const through = m.a ?? m.b;
    if (!through) continue;
    m.bye = true;
    m.winner = through;
    advance(cup, m);
  }
}

/** Puts a match's winner into their place in the next round. */
function advance(cup: Cup, m: CupMatch): void {
  const next = cup.rounds[m.round + 1]?.[m.index >> 1];
  if (!next) return;
  if (m.index % 2 === 0) next.a = m.winner;
  else next.b = m.winner;
}

export function entrantOf(cup: Cup, id: string | null): Entrant | null {
  return cup.entrants.find((e) => e.id === id) ?? null;
}

export function matchById(cup: Cup, id: string): CupMatch | null {
  return cup.rounds.flat().find((m) => m.id === id) ?? null;
}

/** Matches ready to be played: both entrants known, no winner yet. */
export function playable(cup: Cup): CupMatch[] {
  return cup.rounds.flat().filter((m) => m.a && m.b && !m.winner);
}

/** The round being played: the first with a match still to decide (null once won). */
export function currentRound(cup: Cup): number | null {
  const r = cup.rounds.findIndex((round) => round.some((m) => !m.winner));
  return r < 0 ? null : r;
}

/**
 * Records a result. `winner` must be one of the two entrants and `games` the finished
 * games as [a's points, b's points]. Returns false (and changes nothing) otherwise.
 */
export function recordResult(cup: Cup, matchId: string, winner: string, games: [number, number][] = []): boolean {
  const m = matchById(cup, matchId);
  if (!m || m.winner || !m.a || !m.b || (winner !== m.a && winner !== m.b)) return false;
  m.winner = winner;
  m.games = games.map(([a, b]) => [a, b]);
  advance(cup, m);
  return true;
}

/** The cup's winner, once the final is decided. */
export function champion(cup: Cup): Entrant | null {
  return entrantOf(cup, cup.rounds[cup.rounds.length - 1][0].winner);
}

/** The match an entrant has to play next, if they are still in. */
export function nextMatchOf(cup: Cup, id: string): CupMatch | null {
  return playable(cup).find((m) => m.a === id || m.b === id) ?? null;
}

/** Whether an entrant has been knocked out. */
export function isOut(cup: Cup, id: string): boolean {
  return cup.rounds.flat().some((m) => m.winner && m.winner !== id && (m.a === id || m.b === id));
}

/** Most simulated seconds a match may take (a safety stop; real ones end long before). */
const SIM_LIMIT = 60 * 60;
const SIM_STEPS = SIM_LIMIT / SIM_DT;

/**
 * A match between two computer entrants, played with the game's own simulation (no
 * drawing) a slice at a time, so a page can show its score running live without
 * stalling. A person in a simulated match (online, after they left) is played by the
 * computer at Normal.
 */
export class MatchSim {
  readonly matchId: string;
  private readonly game: Game;
  private readonly a: string;
  private readonly b: string;
  private steps = 0;

  constructor(cup: Cup, matchId: string, seed: number) {
    const m = matchById(cup, matchId);
    const a = entrantOf(cup, m?.a ?? null);
    const b = entrantOf(cup, m?.b ?? null);
    if (!m || !a || !b) throw new Error(`match ${matchId} cannot be played`);
    this.matchId = matchId;
    this.a = a.id;
    this.b = b.id;
    const doubles = cup.format === 'doubles';
    const levelOf = (e: Entrant): Level => (e.human ? 'normal' : e.level);
    this.game = new Game(
      {
        mode: 'match',
        level: levelOf(b),
        match: cup.match,
        format: cup.format,
        humans: [],
        seatLevels: doubles
          ? { near0: levelOf(a), near1: levelOf(a), far0: levelOf(b), far1: levelOf(b) }
          : { near0: levelOf(a), far0: levelOf(b) },
      },
      seed,
    );
  }

  get done(): boolean {
    return this.game.state === 'over' || this.steps >= SIM_STEPS;
  }

  /** Plays on for up to `ms` milliseconds of real time (or to the end without a limit). */
  run(ms = Infinity): void {
    const until = performance.now() + ms;
    while (!this.done) {
      for (let i = 0; i < 240 && !this.done; i++) {
        this.game.step(SIM_DT, {});
        this.steps++;
      }
      this.game.drain();
      if (performance.now() >= until) return;
    }
  }

  /** Finished games and the game in progress, as [a's points, b's points]. */
  get score(): { games: [number, number][]; current: [number, number] | null } {
    const m = this.game.match!;
    const games = m.history.map((g): [number, number] => [g.near, g.far]);
    return { games, current: m.over ? null : [m.score.near, m.score.far] };
  }

  /** The result, once done. A match that somehow never ended goes to whoever leads. */
  get result(): { winner: string; games: [number, number][] } | null {
    if (!this.done) return null;
    const m = this.game.match!;
    const nearWon = m.winner ? m.winner === 'near' : m.games.near * 100 + m.score.near >= m.games.far * 100 + m.score.far;
    return { winner: nearWon ? this.a : this.b, games: this.score.games };
  }
}

/** Plays a computer match to the end at once and returns the result. */
export function simulateMatch(cup: Cup, matchId: string, seed: number): { winner: string; games: [number, number][] } | null {
  if (!matchById(cup, matchId)) return null;
  const sim = new MatchSim(cup, matchId, seed);
  sim.run();
  return sim.result;
}

/** Whether a match is between computer entrants only. */
export function computerOnly(cup: Cup, m: CupMatch): boolean {
  return !entrantOf(cup, m.a)?.human && !entrantOf(cup, m.b)?.human;
}

/** The computer-only matches to play now: those of the round being played (or every one ready, with `all`). */
export function computerMatchesDue(cup: Cup, all = false): CupMatch[] {
  const round = currentRound(cup);
  return playable(cup).filter((m) => (all || m.round === round) && computerOnly(cup, m));
}

/**
 * The computer matches to play next for someone following the cup as `you`: this round's,
 * or every round's when `watching` to the end. Once you are out, the round you went out
 * in still finishes, then nothing more until you choose to watch.
 */
export function matchesToSimulate(cup: Cup, you: string, watching: boolean): CupMatch[] {
  const lost = cup.rounds.flat().find((m) => m.winner && m.winner !== you && (m.a === you || m.b === you));
  return computerMatchesDue(cup, watching).filter((m) => watching || !lost || m.round <= lost.round);
}

/**
 * Decides the matches of the round being played that have no person in them, so the draw
 * moves on one round at a time. With `all`, goes on round after round as far as the
 * computer alone can (to finish a cup after you are out).
 */
export function simulateComputerMatches(cup: Cup, seed: number, all = false): CupMatch[] {
  const done: CupMatch[] = [];
  let s = seed;
  for (;;) {
    const m = computerMatchesDue(cup, all)[0];
    if (!m) return done;
    const result = simulateMatch(cup, m.id, s++)!;
    recordResult(cup, m.id, result.winner, result.games);
    done.push(m);
  }
}
