import { describe, expect, it } from 'vitest';
import {
  champion,
  createCup,
  currentRound,
  drawSize,
  entrantOf,
  isOut,
  nextMatchOf,
  playable,
  recordResult,
  roundName,
  seedLines,
  simulateComputerMatches,
  simulateMatch,
  matchesToSimulate,
  MatchSim,
  soloEntrants,
  YOU,
  type Cup,
  type EntrantSpec,
} from './cup';
import type { Level } from './game';

const QUICK = { pointsToWin: 11 as const, bestOf: 1 as const };
const LEVELS: Level[] = ['hard', 'normal', 'easy'];

/** n entrants: you first, then the computer, strongest first (e0 strongest). */
function specs(n: number, you = true): EntrantSpec[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `e${i}`,
    name: `E${i}`,
    characters: ['ace'],
    human: you && i === n - 1,
    level: LEVELS[Math.min(2, Math.floor((i * 3) / n))],
    strength: 100 - i,
  }));
}

const lineOf = (cup: Cup, seed: number) => cup.lines.indexOf(cup.entrants.find((e) => e.seed === seed)!.id);

/** Plays the cup out with the first entrant always winning, checking it stays sound. */
function playOut(cup: Cup): void {
  for (let guard = 0; guard < 64 && playable(cup).length; guard++) {
    const m = playable(cup)[0];
    expect(recordResult(cup, m.id, m.a!, [[21, 15]])).toBe(true);
  }
}

describe('Cup draws', () => {
  it('fit any number of entrants from 2 to 16, with byes for the empty lines', () => {
    for (let n = 2; n <= 16; n++) {
      const cup = createCup(specs(n), 'singles', QUICK, n);
      expect(cup.size).toBe(drawSize(n));
      expect(cup.lines.filter((l) => l === null)).toHaveLength(cup.size - n);
      expect(new Set(cup.lines.filter(Boolean)).size).toBe(n);
      // Never a bye against a bye.
      for (const m of cup.rounds[0]) expect(m.a ?? m.b).not.toBeNull();
      playOut(cup);
      expect(champion(cup)).not.toBeNull();
    }
  });

  it('with three entrants: the top seed has a bye to the final, the other two play the semi', () => {
    const cup = createCup(specs(3), 'singles', QUICK, 1);
    expect(cup.size).toBe(4);
    expect(cup.rounds.map((_, r) => roundName(cup, r))).toEqual(['Semi-final', 'Final']);
    const top = cup.entrants.find((e) => e.seed === 1)!;
    expect(cup.rounds[0].find((m) => m.bye)!.winner).toBe(top.id);
    expect(playable(cup)).toHaveLength(1);
    expect(cup.rounds[1][0].a ?? cup.rounds[1][0].b).toBe(top.id);
  });

  it('puts the seeds where BWF draws do', () => {
    expect(seedLines(16).slice(0, 4)).toEqual([[0], [15], [4, 11], [3, 7, 8, 12]]);
    expect(seedLines(8)).toEqual([[0], [7], [2, 5], [1, 3, 4, 6]]);
    for (let seed = 0; seed < 20; seed++) {
      const cup = createCup(specs(16), 'singles', QUICK, seed);
      expect(lineOf(cup, 1)).toBe(0);
      expect(lineOf(cup, 2)).toBe(15);
      expect([lineOf(cup, 3), lineOf(cup, 4)].sort((a, b) => a - b)).toEqual([4, 11]);
      expect(cup.entrants.filter((e) => e.seed !== null)).toHaveLength(4);
    }
  });

  it('keeps seeds 1 and 2 apart until the final, and seeds 1–4 until the semis', () => {
    const cup = createCup(specs(16, false), 'singles', QUICK, 7);
    const strongest = (a: string, b: string) => (entrantOf(cup, a)!.seed ?? 99) <= (entrantOf(cup, b)!.seed ?? 99) ? a : b;
    while (playable(cup).length) {
      const m = playable(cup)[0];
      const seeds = [entrantOf(cup, m.a)!.seed, entrantOf(cup, m.b)!.seed].filter((x): x is number => x !== null).sort();
      if (seeds.length === 2 && seeds[1] <= 2) expect(roundName(cup, m.round)).toBe('Final');
      if (seeds.length === 2 && seeds[1] <= 4) expect(['Semi-final', 'Final']).toContain(roundName(cup, m.round));
      recordResult(cup, m.id, strongest(m.a!, m.b!));
    }
    expect(champion(cup)!.seed).toBe(1);
  });

  it('gives byes to the strongest entrants first', () => {
    // 13 in a draw of 16: three byes, for seeds 1, 2 and the strongest of 3–4.
    const cup = createCup(specs(13), 'singles', QUICK, 3);
    const byes = cup.rounds[0].filter((m) => m.bye).map((m) => entrantOf(cup, m.winner)!);
    expect(byes).toHaveLength(3);
    expect(byes.map((e) => e.seed).sort()).toEqual([1, 2, 3]);
    // 5 in a draw of 8: seeds 1 and 2, then the strongest unseeded entrant.
    const five = createCup(specs(5), 'singles', QUICK, 3);
    const through = five.rounds[0].filter((m) => m.bye).map((m) => entrantOf(five, m.winner)!.id).sort();
    expect(through).toEqual(['e0', 'e1', 'e2']);
  });

  it('draws the same with the same seed, and differently with another', () => {
    const a = createCup(specs(12), 'singles', QUICK, 42);
    const b = createCup(specs(12), 'singles', QUICK, 42);
    const c = createCup(specs(12), 'singles', QUICK, 43);
    expect(a.lines).toEqual(b.lines);
    expect(a.lines).not.toEqual(c.lines);
  });

  it('refuses too few or too many entrants', () => {
    expect(() => createCup(specs(1), 'singles', QUICK, 1)).toThrow();
    expect(() => createCup(specs(17), 'singles', QUICK, 1)).toThrow();
  });
});

describe('Cup results', () => {
  it('only takes a result from one of the two entrants of a match still to play', () => {
    const cup = createCup(specs(4), 'singles', QUICK, 1);
    const m = playable(cup)[0];
    expect(recordResult(cup, m.id, 'nobody')).toBe(false);
    expect(recordResult(cup, 'r9m9', m.a!)).toBe(false);
    expect(recordResult(cup, m.id, m.b!, [[19, 21]])).toBe(true);
    expect(recordResult(cup, m.id, m.a!)).toBe(false);
    expect(isOut(cup, m.a!)).toBe(true);
    expect(nextMatchOf(cup, m.a!)).toBeNull();
  });

  it('survives being saved and loaded as JSON', () => {
    const cup = createCup(specs(6), 'doubles', QUICK, 5);
    const copy = JSON.parse(JSON.stringify(cup)) as Cup;
    playOut(copy);
    expect(champion(copy)).not.toBeNull();
  });
});

describe('Simulated matches', () => {
  it('play the real game: a Hard player beats an Easy one far more often than not', () => {
    const cup = createCup(
      [
        { id: 'h', name: 'H', characters: ['ace'], human: false, level: 'hard' },
        { id: 'e', name: 'E', characters: ['mira'], human: false, level: 'easy' },
      ],
      'singles',
      QUICK,
      1,
    );
    let hard = 0;
    for (let s = 1; s <= 6; s++) {
      const r = simulateMatch(cup, 'r0m0', s)!;
      expect(r.games).toHaveLength(1);
      const [a, b] = r.games[0];
      expect(Math.max(a, b)).toBeGreaterThanOrEqual(11);
      if (r.winner === 'h') hard++;
    }
    expect(hard).toBeGreaterThanOrEqual(5);
  });

  it('move the draw on one round at a time, and stop where a person has to play', () => {
    const cup = createCup(specs(8), 'singles', QUICK, 2);
    const you = cup.entrants.find((e) => e.human)!;
    const done = simulateComputerMatches(cup, 1);
    expect(done).toHaveLength(3); // the other quarter-finals
    expect(currentRound(cup)).toBe(0);
    const mine = nextMatchOf(cup, you.id)!;
    const rival = mine.a === you.id ? mine.b! : mine.a!;
    recordResult(cup, mine.id, rival);
    // Out: the rest can be finished by the computer alone.
    simulateComputerMatches(cup, 9, true);
    expect(champion(cup)).not.toBeNull();
  });
});

describe('Following a cup as a player', () => {
  it('finishes the round you went out in, then waits until you choose to watch', () => {
    const specs = soloEntrants({ format: 'singles', entrants: 8, match: QUICK, rivals: 'mixed' }, { name: 'Me', character: 'cat' }, 4);
    const cup = createCup(specs, 'singles', QUICK, 4);
    const play = (watching: boolean) => {
      for (let guard = 0; guard < 20; guard++) {
        const due = matchesToSimulate(cup, YOU, watching);
        if (!due.length) return;
        for (const m of due) {
          const sim = new MatchSim(cup, m.id, guard * 10 + m.index);
          sim.run();
          recordResult(cup, m.id, sim.result!.winner, sim.result!.games);
        }
      }
    };
    play(false);
    expect(currentRound(cup)).toBe(0); // only your quarter-final is left
    const mine = nextMatchOf(cup, YOU)!;
    recordResult(cup, mine.id, mine.a === YOU ? mine.b! : mine.a!);
    play(false);
    expect(champion(cup)).toBeNull();
    expect(currentRound(cup)).toBe(1); // paused before the semi-finals
    play(true);
    expect(champion(cup)).not.toBeNull();
  });

  it('builds entrants in characters nobody else wears, with you first', () => {
    for (const format of ['singles', 'doubles'] as const) {
      const n = format === 'doubles' ? 12 : 16;
      const list = soloEntrants({ format, entrants: n, match: QUICK, rivals: 'mixed' }, { name: 'Me', character: 'cat' }, 9);
      expect(list).toHaveLength(n);
      expect(list[0]).toMatchObject({ id: YOU, human: true });
      const all = list.flatMap((e) => e.characters);
      expect(new Set(all).size).toBe(all.length);
      expect(list.filter((e) => e.level === 'hard').length).toBeGreaterThan(0);
      expect(list.filter((e) => e.level === 'easy').length).toBeGreaterThan(0);
    }
  });

  it('counts a sliced simulation up to the same result as one run straight through', () => {
    const cup = createCup(specs(2, false), 'singles', QUICK, 3);
    const sliced = new MatchSim(cup, 'r0m0', 77);
    let slices = 0;
    while (!sliced.done) {
      sliced.run(1);
      slices++;
      expect(sliced.score.current ?? sliced.score.games.at(-1)).toBeTruthy();
    }
    expect(slices).toBeGreaterThan(1);
    expect(sliced.result).toEqual(simulateMatch(cup, 'r0m0', 77));
  });
});
