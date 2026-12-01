import { describe, expect, it } from 'vitest';
import { Ai } from './ai';
import { Game, type GameConfig } from './game';
import { SIM_DT } from './shuttle';

const DOUBLES: GameConfig = { mode: 'match', level: 'hard', match: { pointsToWin: 11, bestOf: 1 }, format: 'doubles', humans: [] };

/** Runs a game with every seat played by the computer, recording each step's inputs. */
function run(config: GameConfig, steps: number) {
  const g = new Game(config, 42);
  const log = [];
  for (let i = 0; i < steps; i++) {
    const inputs = Object.fromEntries(g.seats.map((seat) => [seat, g.aiOf(seat)!.step(g.rally, SIM_DT)]));
    log.push(inputs);
    g.step(SIM_DT, inputs);
  }
  return { g, log };
}

describe('Game snapshots', () => {
  it('a restored game carries on exactly like the original', () => {
    const { g, log } = run(DOUBLES, 900);
    const snap = JSON.parse(JSON.stringify(g.snapshot()));
    const copy = new Game(DOUBLES, 1);
    copy.restore(snap);
    expect(copy.snapshot()).toEqual(g.snapshot());
    // Feed both the same inputs for a few more seconds: they stay identical.
    const more = run(DOUBLES, 1500).log.slice(900);
    for (const inputs of more) {
      g.step(SIM_DT, inputs);
      copy.step(SIM_DT, inputs);
    }
    expect(copy.snapshot()).toEqual(g.snapshot());
    expect(log.length).toBe(900);
  });

  it('plays points through to a score', () => {
    const { g } = run(DOUBLES, 120 * 40);
    const { near, far } = g.match!.score;
    expect(near + far + g.match!.history.length).toBeGreaterThan(0);
  });
});

describe('Seats people play', () => {
  it('has no computer player for a person, and one for everyone else', () => {
    const g = new Game({ ...DOUBLES, humans: ['near0', 'far1'] }, 3);
    expect(g.aiOf('near0')).toBeNull();
    expect(g.aiOf('far1')).toBeNull();
    expect(g.aiOf('near1')?.lean).toBeGreaterThan(0); // leaves close calls to the person
    expect(g.aiOf('far0')?.lean).toBeGreaterThan(0);
  });

  it('hands a seat to the computer when its person leaves', () => {
    const g = new Game({ ...DOUBLES, humans: ['near0', 'near1'] }, 3);
    expect(g.aiOf('near1')).toBeNull();
    g.setHuman('near1', false);
    expect(g.aiOf('near1')).toBeInstanceOf(Ai);
    expect(g.aiOf('near1')!.lean).toBeGreaterThan(0);
    g.setHuman('near0', false);
    expect(g.aiOf('near0')!.lean).toBe(0);
    expect(g.aiOf('near1')!.lean).toBe(0);
  });

  it('defaults to you in near0, as offline', () => {
    const g = new Game({ ...DOUBLES, humans: undefined }, 3);
    expect([...g.humans]).toEqual(['near0']);
  });
});

describe('Online serving', () => {
  it('serves for a person who has not served in time, and only online', () => {
    const idle = { move: { x: 0, forward: 0, run: false }, presses: [] };
    const online = new Game({ mode: 'match', level: 'normal', match: { pointsToWin: 11, bestOf: 1 }, autoServe: 2 }, 4);
    const offline = new Game({ mode: 'match', level: 'normal', match: { pointsToWin: 11, bestOf: 1 } }, 4);
    expect(online.autoServeIn).toBe(2);
    expect(offline.autoServeIn).toBeNull();
    for (let i = 0; i < 2.5 / SIM_DT; i++) {
      online.step(SIM_DT, idle);
      offline.step(SIM_DT, idle);
    }
    expect(online.rally.phase).toBe('play');
    expect(offline.rally.phase).toBe('serve');
  });
});
