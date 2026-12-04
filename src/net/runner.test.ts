import { describe, expect, it } from 'vitest';
import { champion, createCup, DEFAULT_CUP, entrantOf } from '../game/cup';
import { applyLobbyEdit, createLobby, joinLobby, lobbyEntrants } from '../game/lobby';
import { createRoom, seatPerson } from '../game/room';
import type { ServerMessage } from './protocol';
import { CUP_COUNTDOWN, Runner, type CupMembers, type Owners } from './runner';

type Sent = { to: string[] | 'all'; m: ServerMessage };
type Start = Extract<ServerMessage, { type: 'start' }>;

/** A lobby of people (cid = their id here) made into a cup with its members. */
function cupOf(format: 'singles' | 'doubles', people: string[], pair = false) {
  const lobby = createLobby('ABCD', { ...DEFAULT_CUP, format, entrants: 4, match: { pointsToWin: 11, bestOf: 1 } }, { id: people[0], name: people[0], character: 'cat' });
  for (const p of people.slice(1)) joinLobby(lobby, { id: p, name: p, character: '' });
  if (pair) applyLobbyEdit(lobby, people[1], { kind: 'team', team: lobby.people[0].team });
  const { specs, members } = lobbyEntrants(lobby, 3);
  const cup = createCup(specs, format, lobby.setup.match, 3);
  const byPlace: CupMembers = {};
  for (const [id, list] of Object.entries(members)) byPlace[id] = list.map((cid) => ({ cid, name: cid }));
  return { cup, byPlace };
}

function runner() {
  const sent: Sent[] = [];
  return { sent, r: new Runner((to, m) => sent.push({ to, m })) };
}

/** Runs the clock in server ticks until `done` or a limit. */
function run(r: Runner, clock: { now: number }, done: () => boolean, seconds = 900): void {
  for (let i = 0; i < (seconds * 1000) / 33 && !done(); i++) {
    clock.now += 33;
    r.tick(clock.now);
  }
}

describe('Online cups', () => {
  it('starts matches with people after a countdown, and plays to a champion', () => {
    const { cup, byPlace } = cupOf('singles', ['ann', 'bo']);
    const { sent, r } = runner();
    const clock = { now: 1000 };
    r.startCup(cup, byPlace, clock.now, 5);
    expect(r.playing).toBe(true);
    run(r, clock, () => false, CUP_COUNTDOWN - 1);
    expect(sent.some((s) => s.m.type === 'start')).toBe(false);
    run(r, clock, () => sent.some((s) => s.m.type === 'start'), 3);
    for (const s of sent.filter((x) => x.m.type === 'start')) {
      const m = s.m as Start;
      expect(m.matchId).toMatch(/^r\d+m\d+$/);
      expect(['near0', 'far0']).toContain(m.you);
      expect(Object.values(m.cast).every(Boolean)).toBe(true);
    }
    // Idle players still get through it (serves go by themselves), to a champion.
    run(r, clock, () => champion(cup) !== null);
    expect(champion(cup)).not.toBeNull();
    run(r, clock, () => !r.busy, 10);
    expect(r.playing).toBe(false);
    expect(sent.some((s) => s.m.type === 'end' && s.m.matchId)).toBe(true);
    // The last word everyone had about the cup names its champion.
    const last = sent.filter((s) => s.m.type === 'cup').at(-1)!.m as Extract<ServerMessage, { type: 'cup' }>;
    expect(champion(last.cup!)).not.toBeNull();
  });

  it('starts a match at once when everyone in it is ready', () => {
    const { cup, byPlace } = cupOf('singles', ['ann', 'bo']);
    const { sent, r } = runner();
    const clock = { now: 0 };
    r.startCup(cup, byPlace, clock.now, 5);
    run(r, clock, () => false, 1);
    const ann = Object.values(byPlace).findIndex((l) => l[0]?.cid === 'ann');
    expect(ann).toBeGreaterThanOrEqual(0);
    r.matchReady('ann', clock.now);
    // Saying it again sends nothing more (a client repeating it must not flood everyone).
    const cups = sent.filter((s) => s.m.type === 'cup').length;
    for (let i = 0; i < 5; i++) r.matchReady('ann', clock.now);
    expect(sent.filter((s) => s.m.type === 'cup').length).toBe(cups);
    const cupMsg = sent.filter((s) => s.m.type === 'cup').at(-1)!.m as Extract<ServerMessage, { type: 'cup' }>;
    const counting = Object.entries(cupMsg.ready).find(([, [ready]]) => ready === 1);
    expect(counting?.[1]).toEqual([1, expect.any(Number)]);
    // Ann's rival may be the computer (then her ready alone starts it) or Bo.
    const [, [, of]] = counting!;
    if (of === 2) r.matchReady('bo', clock.now);
    run(r, clock, () => sent.some((s) => s.m.type === 'start' && s.to !== 'all' && s.to.includes('ann')), 1);
    expect(sent.some((s) => s.m.type === 'start' && s.to !== 'all' && s.to.includes('ann'))).toBe(true);
    expect(clock.now).toBeLessThan(CUP_COUNTDOWN * 1000 / 2);
  });

  it('gives a doubles team of two friends the same match, in the two seats of one side', () => {
    const { cup, byPlace } = cupOf('doubles', ['ann', 'cy'], true);
    const { sent, r } = runner();
    const team = cup.entrants.find((e) => byPlace[e.id]?.length === 2)!;
    expect(entrantOf(cup, team.id)!.characters).toHaveLength(2);
    const clock = { now: 0 };
    r.startCup(cup, byPlace, clock.now, 9);
    run(r, clock, () => sent.some((s) => s.m.type === 'start'), CUP_COUNTDOWN + 2);
    const toAnn = sent.find((s) => s.m.type === 'start' && s.to !== 'all' && s.to.includes('ann'))!.m as Start;
    const toCy = sent.find((s) => s.m.type === 'start' && s.to !== 'all' && s.to.includes('cy'))!.m as Start;
    expect(toAnn.matchId).toBe(toCy.matchId);
    expect(toAnn.you[0]).toBe(toCy.you[0]);
    expect(toAnn.you).not.toBe(toCy.you);
    // Both gone for good: the computer plays their places to the end of the cup.
    r.gone('ann');
    r.gone('cy');
    run(r, clock, () => champion(cup) !== null, 120);
    expect(champion(cup)).not.toBeNull();
  });

  it('still runs a room’s single match as before', () => {
    const room = createRoom('ABCD', 'singles', { name: 'Ann', character: 'cat' });
    const owners: Owners = { near0: 'ann' };
    owners[seatPerson(room, { name: 'Bo', character: 'ace' })!] = 'bo';
    const { sent, r } = runner();
    r.startMatch(room, owners, 0);
    const starts = sent.filter((s) => s.m.type === 'start').map((s) => s.m as Start);
    expect(starts.map((m) => m.you).sort()).toEqual(['far0', 'near0']);
    expect(starts[0].matchId).toBeUndefined();
    r.leave('ann');
    r.leave('bo');
    const clock = { now: 0 };
    run(r, clock, () => !r.busy, 60);
    expect(r.playing).toBe(false);
    expect(sent.some((s) => s.m.type === 'end' && s.to === 'all')).toBe(true);
  });
});
