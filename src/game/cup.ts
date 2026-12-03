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

import { Game, type Format, type Level } from './game';
import type { MatchConfig } from './match';
import { createRng } from './rng';
import { SIM_DT } from './shuttle';

export const CUP_MIN = 2;
export const CUP_MAX = 16;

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

/**
 * Plays a match between two computer entrants with the game's own simulation, as fast as
 * it runs, and returns the winner and the games. A person in a simulated match (online,
 * after they left) is played by the computer at Normal.
 */
export function simulateMatch(cup: Cup, matchId: string, seed: number): { winner: string; games: [number, number][] } | null {
  const m = matchById(cup, matchId);
  const a = entrantOf(cup, m?.a ?? null);
  const b = entrantOf(cup, m?.b ?? null);
  if (!m || !a || !b) return null;
  const doubles = cup.format === 'doubles';
  const levelOf = (e: Entrant): Level => (e.human ? 'normal' : e.level);
  const game = new Game(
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
  const steps = SIM_LIMIT / SIM_DT;
  for (let i = 0; i < steps && game.state !== 'over'; i++) game.step(SIM_DT, {});
  game.drain();
  const match = game.match!;
  const games = match.history.map((g): [number, number] => [g.near, g.far]);
  // A match that somehow never ended goes to whoever leads.
  const nearWon = match.winner ? match.winner === 'near' : match.games.near + match.score.near >= match.games.far + match.score.far;
  return { winner: nearWon ? a.id : b.id, games };
}

/**
 * Decides the matches of the round being played that have no person in them, so the draw
 * moves on one round at a time. With `all`, goes on round after round as far as the
 * computer alone can (to finish a cup after you are out).
 */
export function simulateComputerMatches(cup: Cup, seed: number, all = false): CupMatch[] {
  const done: CupMatch[] = [];
  let s = seed;
  const round = currentRound(cup);
  for (;;) {
    const m = playable(cup).find((x) => (all || x.round === round) && !entrantOf(cup, x.a)!.human && !entrantOf(cup, x.b)!.human);
    if (!m) return done;
    const result = simulateMatch(cup, m.id, s++)!;
    recordResult(cup, m.id, result.winner, result.games);
    done.push(m);
  }
}
