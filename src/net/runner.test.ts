import { describe, expect, it } from 'vitest';
import { champion, entrantOf } from '../game/cup';
import { applyEdit, createRoom, seatPerson, type Room } from '../game/room';
import type { ServerMessage } from './protocol';
import { CUP_COUNTDOWN, Runner, type Owners } from './runner';

type Sent = { to: string[] | 'all'; m: ServerMessage };

function setup(format: 'singles' | 'doubles', people: string[]) {
  const room = createRoom('ABCD', format, { name: people[0], character: 'cat' });
  applyEdit(room, 'near0', { kind: 'mode', mode: 'cup' });
  applyEdit(room, 'near0', { kind: 'cupEntrants', entrants: 4 });
  applyEdit(room, 'near0', { kind: 'cupLength', pointsToWin: 11, bestOf: 1 });
  const owners: Owners = { near0: people[0] };
  for (const name of people.slice(1)) owners[seatPerson(room, { name, character: 'ace' })!] = name;
  const sent: Sent[] = [];
  const runner = new Runner((to, m) => sent.push({ to, m }));
  return { room, owners, sent, runner };
}

/** Runs the clock in server ticks until `done` or a limit. */
function run(r: Runner, room: Room, owners: Owners, clock: { now: number }, done: () => boolean, seconds = 900): void {
  for (let i = 0; i < (seconds * 1000) / 33 && !done(); i++) {
    clock.now += 33;
    r.tick(room, owners, clock.now);
  }
}

describe('Online cups', () => {
  it('puts everyone in the room in the draw, starts their matches after a countdown, and plays to a champion', () => {
    const { room, owners, sent, runner } = setup('singles', ['ann', 'bo']);
    expect(room.seats).toHaveLength(4); // a singles cup room has four places
    const clock = { now: 1000 };
    runner.startCup(room, owners, clock.now, 5);
    const cup = runner.cup!;
    expect(cup.entrants).toHaveLength(4);
    expect(cup.entrants.filter((e) => e.human).map((e) => e.id).sort()).toEqual(['seat:far0', 'seat:near0']);
    expect(runner.playing).toBe(true);
    // Nobody starts before the countdown.
    run(runner, room, owners, clock, () => false, CUP_COUNTDOWN - 1);
    expect(sent.some((s) => s.m.type === 'start')).toBe(false);
    run(runner, room, owners, clock, () => sent.some((s) => s.m.type === 'start'), 3);
    const starts = sent.filter((s) => s.m.type === 'start');
    expect(starts.length).toBeGreaterThan(0);
    for (const s of starts) {
      const m = s.m as Extract<ServerMessage, { type: 'start' }>;
      expect(m.matchId).toMatch(/^r\d+m\d+$/);
      expect(['near0', 'far0']).toContain(m.you);
      expect(m.config.autoServe).toBeGreaterThan(0);
      expect(Object.values(m.cast).every(Boolean)).toBe(true);
    }
    // Idle players still get through it (serves go by themselves), to a champion.
    run(runner, room, owners, clock, () => champion(cup) !== null);
    expect(champion(cup)).not.toBeNull();
    run(runner, room, owners, clock, () => !runner.busy, 10);
    expect(runner.playing).toBe(false);
    expect(sent.some((s) => s.m.type === 'end' && s.m.matchId)).toBe(true);
    expect(sent.some((s) => s.m.type === 'cup' && s.to === 'all')).toBe(true);
  });

  it('makes a doubles team of two people on the same side, and lets one leave mid-match', () => {
    const { room, owners, sent, runner } = setup('doubles', ['ann']);
    // A friend sits next to Ann.
    owners.near1 = 'cy';
    Object.assign(room.seats.find((s) => s.id === 'near1')!, { human: true, name: 'Cy', character: 'mira' });
    const clock = { now: 0 };
    runner.startCup(room, owners, clock.now, 9);
    const cup = runner.cup!;
    const team = entrantOf(cup, 'team:near')!;
    expect(team.characters).toEqual(['cat', 'mira']);
    expect(cup.entrants.filter((e) => e.human)).toHaveLength(1);
    run(runner, room, owners, clock, () => sent.some((s) => s.m.type === 'start'), CUP_COUNTDOWN + 2);
    const toAnn = sent.find((s) => s.m.type === 'start' && s.to !== 'all' && s.to.includes('ann'))!.m as Extract<ServerMessage, { type: 'start' }>;
    const toCy = sent.find((s) => s.m.type === 'start' && s.to !== 'all' && s.to.includes('cy'))!.m as Extract<ServerMessage, { type: 'start' }>;
    expect(toAnn.matchId).toBe(toCy.matchId);
    // Same team, the two seats of one side.
    expect(toAnn.you[0]).toBe(toCy.you[0]);
    expect(toAnn.you).not.toBe(toCy.you);
    // Both leave: the computer finishes their match quickly.
    runner.leave('ann');
    runner.leave('cy');
    run(runner, room, owners, clock, () => champion(cup) !== null, 120);
    expect(champion(cup)).not.toBeNull();
  });

  it('still runs a room’s single match as before', () => {
    const room = createRoom('ABCD', 'singles', { name: 'Ann', character: 'cat' });
    const owners: Owners = { near0: 'ann' };
    owners[seatPerson(room, { name: 'Bo', character: 'ace' })!] = 'bo';
    const sent: Sent[] = [];
    const runner = new Runner((to, m) => sent.push({ to, m }));
    runner.startMatch(room, owners, 0);
    const starts = sent.filter((s) => s.m.type === 'start').map((s) => s.m as Extract<ServerMessage, { type: 'start' }>);
    expect(starts.map((m) => m.you).sort()).toEqual(['far0', 'near0']);
    expect(starts[0].matchId).toBeUndefined();
    runner.leave('ann');
    runner.leave('bo');
    const clock = { now: 0 };
    run(runner, room, owners, clock, () => !runner.busy, 60);
    expect(runner.playing).toBe(false);
    expect(sent.some((s) => s.m.type === 'end' && s.to === 'all')).toBe(true);
  });
});
