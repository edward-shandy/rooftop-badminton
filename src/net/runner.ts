// Runs a room's online play on the server: one match for the room, or a whole cup with
// several matches at once. Matches with people in them run in real time (src/net/host);
// computer-only cup matches are simulated a slice at a time; a match with people in it
// starts on its own after a short countdown once both sides are known, so one idle
// person never holds a cup up. People are known by their tab id (cid); `send` delivers.
// Pure: no Workers APIs, so it can be tested with a made-up clock.

import {
  champion,
  entrantOf,
  MatchSim,
  playable,
  recordResult,
  type Cup,
  type CupMatch,
  type Entrant,
  type LiveScore,
} from '../game/cup';
import { SEAT_IDS, seatOf, sideOfSeat, slotOfSeat, type GameConfig, type SeatId } from '../game/game';
import { PEOPLE, gameConfig, type Room } from '../game/room';
import { SIM_DT } from '../game/shuttle';
import { MatchHost } from './host';
import type { ServerMessage } from './protocol';

/** Online, a person who has not served after this many seconds serves on their own. */
export const AUTO_SERVE = 8;
/** Seconds between a cup match with people in it being ready and it starting. */
export const CUP_COUNTDOWN = 8;
/** How long a finished match's result shows before its players go back, ms. */
export const END_DELAY_MS = 1500;
/** Most simulation steps a real-time match may catch up in one tick. */
const MAX_CATCH_UP = 30;
/** Milliseconds of computer-only cup matches simulated per tick. */
const SIM_BUDGET_MS = 6;
/** How often the draw's live scores go out, ms. */
const LIVE_EVERY_MS = 500;

/** Who sits where in the room: cid by room seat. */
export type Owners = Partial<Record<SeatId, string>>;

/** The people of each cup entrant, by place (slot); null for a place the computer plays. */
export type CupMembers = Record<string, ({ cid: string; name: string } | null)[]>;

export interface Running {
  /** The cup match id, or 'match' for the room's one match. */
  id: string;
  host: MatchHost;
  t0: number;
  /** The people in it and the seat each plays in this match. */
  players: Map<string, SeatId>;
  cast: Record<SeatId, string>;
  names: Partial<Record<SeatId, string>>;
  /** When it ended, once over. */
  endedAt: number | null;
}

export class Runner {
  readonly running = new Map<string, Running>();
  cup: Cup | null = null;
  private sims: MatchSim[] = [];
  private readonly startsAt = new Map<string, number>();
  /** Who is ready for each match counting down. */
  private readonly readyFor = new Map<string, Set<string>>();
  /** Who plays each place of each cup entrant with people in it. */
  private members: CupMembers = {};
  /** A cup was started here (a finished one put back to look at was not). */
  private cupOn = false;
  private seed = 1;
  private liveAt = 0;
  /** Set when something changed that the room (playing or not) should show. */
  roomChanged = false;

  constructor(private readonly send: (cids: string[] | 'all', message: ServerMessage) => void) {}

  /** Something to run: the object must keep ticking. */
  get busy(): boolean {
    return this.running.size > 0 || this.sims.length > 0 || this.startsAt.size > 0 || (this.cupOn && this.cup !== null && !champion(this.cup) && playable(this.cup).length > 0);
  }

  /** Whether a match or a cup is on (the room waits). Only a cup started here counts. */
  get playing(): boolean {
    return this.running.size > 0 || (this.cupOn && this.cup !== null && !champion(this.cup));
  }

  /** The room's one match, everyone seated playing. */
  startMatch(room: Room, owners: Owners, now: number): void {
    if (this.playing) return;
    this.cup = null;
    const config: GameConfig = { ...gameConfig(room), autoServe: AUTO_SERVE };
    const players = new Map<string, SeatId>();
    for (const s of room.seats) if (s.human && owners[s.id]) players.set(owners[s.id]!, s.id);
    config.humans = [...players.values()];
    const cast = { near0: '', near1: '', far0: '', far1: '' } as Record<SeatId, string>;
    const names: Partial<Record<SeatId, string>> = {};
    for (const s of room.seats) {
      cast[s.id] = s.character;
      names[s.id] = s.name;
    }
    this.begin('match', config, players, cast, names, now);
  }

  /**
   * A cup, its draw already made; `members` says who plays each place of each entrant with
   * people in it (null for a place the computer plays).
   */
  startCup(cup: Cup, members: CupMembers, now: number, seed = (now & 0x7fffffff) | 1): void {
    if (this.playing) return;
    this.seed = seed;
    this.cup = cup;
    this.cupOn = true;
    this.members = members;
    this.sims = [];
    this.startsAt.clear();
    this.readyFor.clear();
    this.roomChanged = true;
    this.update(now);
    this.broadcastCup(now);
  }

  /**
   * A person is ready for their next cup match: once everyone in it is, it starts without
   * waiting for the rest of the countdown.
   */
  matchReady(cid: string, now: number): void {
    const cup = this.cup;
    if (!cup) return;
    for (const id of this.startsAt.keys()) {
      const m = cup.rounds.flat().find((x) => x.id === id)!;
      const people = this.peopleIn(cup, m);
      if (!people.includes(cid)) continue;
      const ready = this.readyFor.get(id) ?? new Set<string>();
      // Saying it again changes nothing (and must not set off a message to everyone each time).
      if (ready.has(cid)) continue;
      ready.add(cid);
      this.readyFor.set(id, ready);
      if (people.every((p) => ready.has(p))) this.startsAt.set(id, now);
      this.broadcastCup(now);
    }
  }

  /** Inputs from a person, for the match they are in. */
  input(cid: string, inputs: unknown): void {
    for (const r of this.running.values()) {
      const seat = r.players.get(cid);
      if (seat) r.host.input(seat, inputs);
    }
  }

  /** A person quit their match: the computer plays on for them in it. */
  leave(cid: string): void {
    for (const r of this.running.values()) {
      const seat = r.players.get(cid);
      if (!seat) continue;
      r.players.delete(cid);
      r.host.setHuman(seat, false);
    }
  }

  /** A person is gone for good: the computer plays their place for the rest of the cup too. */
  gone(cid: string): void {
    this.leave(cid);
    for (const list of Object.values(this.members)) {
      list.forEach((m, i) => {
        if (m?.cid === cid) list[i] = null;
      });
    }
  }

  /** What someone coming back needs: the cup's draw, and their match if one is on. */
  rejoin(cid: string, now: number): void {
    if (this.cup) this.send([cid], this.cupMessage(now));
    for (const r of this.running.values()) {
      const seat = r.players.get(cid);
      if (seat && r.endedAt === null) this.send([cid], this.startMessage(r, seat));
    }
  }

  /** Ends everything (the room is gone). */
  stop(): void {
    this.running.clear();
    this.sims = [];
    this.startsAt.clear();
    this.cup = null;
    this.cupOn = false;
    this.members = {};
  }

  /** One server tick: matches move on, results go into the draw, new matches start. */
  tick(now: number): void {
    for (const r of [...this.running.values()]) this.stepRunning(r, now);
    if (this.cup) this.update(now);
    if (this.cup && now - this.liveAt >= LIVE_EVERY_MS && (this.running.size || this.sims.length || this.startsAt.size)) this.broadcastCup(now);
  }

  private stepRunning(r: Running, now: number): void {
    const h = r.host;
    if (r.endedAt === null) {
      if (r.players.size === 0) {
        // Nobody left in it: the computer finishes it at full speed.
        h.stepTo(h.tick + 2000);
      } else {
        const due = Math.floor((now - r.t0) / (SIM_DT * 1000));
        h.stepTo(Math.min(due, h.tick + MAX_CATCH_UP));
        // A long stall is not caught up: the match just carries on later.
        if (due > h.tick + MAX_CATCH_UP) r.t0 = now - h.tick * SIM_DT * 1000;
        this.send([...r.players.keys()], h.state());
      }
      if (h.over) {
        r.endedAt = now;
        if (this.cup) {
          this.recordCup(r);
          // Everyone sees the result at once (the final's too, with no other match left to carry it).
          this.broadcastCup(now);
        }
      }
      return;
    }
    if (now - r.endedAt < END_DELAY_MS && r.players.size) return;
    this.running.delete(r.id);
    this.send(r.id === 'match' ? 'all' : [...r.players.keys()], r.id === 'match' ? { type: 'end' } : { type: 'end', matchId: r.id });
    this.roomChanged = true;
  }

  /** A finished cup match's result into the draw. */
  private recordCup(r: Running): void {
    const cup = this.cup!;
    const m = cup.rounds.flat().find((x) => x.id === r.id);
    const match = r.host.game.match;
    if (!m || !match?.winner) return;
    const games = match.history.map((g): [number, number] => [g.near, g.far]);
    recordResult(cup, m.id, match.winner === 'near' ? m.a! : m.b!, games);
    this.roomChanged = true;
  }

  /** Starts what is due in the cup: simulations, countdowns, and matches whose countdown ran out. */
  private update(now: number): void {
    const cup = this.cup!;
    let changed = false;
    // Computer matches, a slice per tick between them.
    for (const m of playable(cup)) {
      if (this.running.has(m.id) || this.sims.some((s) => s.matchId === m.id) || this.startsAt.has(m.id)) continue;
      if (this.peopleIn(cup, m).length) this.startsAt.set(m.id, now + CUP_COUNTDOWN * 1000);
      else this.sims.push(new MatchSim(cup, m.id, this.seed++));
      changed = true;
    }
    if (this.sims.length) {
      const each = SIM_BUDGET_MS / this.sims.length;
      for (const sim of this.sims) sim.run(each);
      for (const sim of this.sims.filter((s) => s.done)) {
        const result = sim.result!;
        recordResult(cup, sim.matchId, result.winner, result.games);
        changed = true;
      }
      this.sims = this.sims.filter((s) => !s.done);
    }
    for (const [id, at] of this.startsAt) {
      if (now < at) continue;
      this.startsAt.delete(id);
      this.readyFor.delete(id);
      const m = cup.rounds.flat().find((x) => x.id === id)!;
      this.beginCupMatch(m, now);
      changed = true;
    }
    if (changed) {
      this.roomChanged = true;
      this.broadcastCup(now);
    }
  }

  /** The people of an entrant and the seat each plays when the entrant is on `side`. */
  private seatsOf(e: Entrant, side: 'near' | 'far'): [string, SeatId][] {
    const out: [string, SeatId][] = [];
    (this.members[e.id] ?? []).forEach((m, slot) => {
      if (m) out.push([m.cid, seatOf(side, slot)]);
    });
    return out;
  }

  private peopleIn(cup: Cup, m: CupMatch): string[] {
    const a = entrantOf(cup, m.a)!;
    const b = entrantOf(cup, m.b)!;
    return [...this.seatsOf(a, 'near'), ...this.seatsOf(b, 'far')].map(([cid]) => cid);
  }

  private beginCupMatch(m: CupMatch, now: number): void {
    const cup = this.cup!;
    const a = entrantOf(cup, m.a)!;
    const b = entrantOf(cup, m.b)!;
    const players = new Map<string, SeatId>([...this.seatsOf(a, 'near'), ...this.seatsOf(b, 'far')]);
    const cast = {} as Record<SeatId, string>;
    const names: Partial<Record<SeatId, string>> = {};
    const nameOf = (id: string) => PEOPLE.find((p) => p.id === id)?.name ?? id;
    for (const seat of SEAT_IDS) {
      const e = sideOfSeat(seat) === 'near' ? a : b;
      const slot = slotOfSeat(seat);
      const character = e.characters[slot] ?? e.characters[0];
      cast[seat] = character;
      // A person's own name; the computer's is its character's.
      names[seat] = this.members[e.id]?.[slot]?.name || nameOf(character);
    }
    const config: GameConfig = {
      mode: 'match',
      level: b.level,
      match: cup.match,
      format: cup.format,
      seatLevels: { near0: a.level, near1: a.level, far0: b.level, far1: b.level },
      humans: [...players.values()],
      autoServe: AUTO_SERVE,
    };
    this.begin(m.id, config, players, cast, names, now);
  }

  private begin(id: string, config: GameConfig, players: Map<string, SeatId>, cast: Record<SeatId, string>, names: Partial<Record<SeatId, string>>, now: number): void {
    const host = new MatchHost(config, (this.seed++ * 7919) & 0xffff || 1);
    const r: Running = { id, host, t0: now, players, cast, names, endedAt: null };
    this.running.set(id, r);
    for (const [cid, seat] of players) this.send([cid], this.startMessage(r, seat));
    this.roomChanged = true;
  }

  private startMessage(r: Running, seat: SeatId): Extract<ServerMessage, { type: 'start' }> {
    return { ...r.host.start(), you: seat, cast: r.cast, names: r.names, ...(r.id === 'match' ? {} : { matchId: r.id }) };
  }

  private cupMessage(now: number): Extract<ServerMessage, { type: 'cup' }> {
    const live: Record<string, LiveScore> = {};
    for (const r of this.running.values()) if (r.id !== 'match' && r.endedAt === null) live[r.id] = r.host.score;
    for (const sim of this.sims) live[sim.matchId] = sim.score;
    const starts: Record<string, number> = {};
    const ready: Record<string, [number, number]> = {};
    for (const [id, at] of this.startsAt) {
      starts[id] = Math.max(0, Math.ceil((at - now) / 1000));
      const m = this.cup!.rounds.flat().find((x) => x.id === id)!;
      ready[id] = [this.readyFor.get(id)?.size ?? 0, this.peopleIn(this.cup!, m).length];
    }
    return { type: 'cup', cup: this.cup, live, starts, ready };
  }

  private broadcastCup(now: number): void {
    this.liveAt = now;
    this.send('all', this.cupMessage(now));
  }
}
