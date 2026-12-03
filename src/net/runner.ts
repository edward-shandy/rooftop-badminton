// Runs a room's online play on the server: one match for the room, or a whole cup with
// several matches at once. Matches with people in them run in real time (src/net/host);
// computer-only cup matches are simulated a slice at a time; a match with people in it
// starts on its own after a short countdown once both sides are known, so one idle
// person never holds a cup up. People are known by their tab id (cid); `send` delivers.
// Pure: no Workers APIs, so it can be tested with a made-up clock.

import {
  champion,
  createCup,
  entrantOf,
  MatchSim,
  playable,
  recordResult,
  roomEntrants,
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
  private seed = 1;
  private liveAt = 0;
  /** Set when something changed that the room (playing or not) should show. */
  roomChanged = false;

  constructor(private readonly send: (cids: string[] | 'all', message: ServerMessage) => void) {}

  /** Something to run: the object must keep ticking. */
  get busy(): boolean {
    return this.running.size > 0 || this.sims.length > 0 || this.startsAt.size > 0 || (this.cup !== null && !champion(this.cup) && playable(this.cup).length > 0);
  }

  /** Whether a match or a cup is on (the room waits). */
  get playing(): boolean {
    return this.running.size > 0 || (this.cup !== null && !champion(this.cup));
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

  /** A cup for the room: its people in the draw, the computer filling the rest. */
  startCup(room: Room, owners: Owners, now: number, seed = (now & 0x7fffffff) | 1): void {
    if (this.playing || !room.cup) return;
    this.seed = seed;
    this.cup = createCup(roomEntrants(room, seed), room.format, room.cup.match, seed);
    this.sims = [];
    this.startsAt.clear();
    this.roomChanged = true;
    this.update(room, owners, now);
    this.broadcastCup(now);
  }

  /** Inputs from a person, for the match they are in. */
  input(cid: string, inputs: unknown): void {
    for (const r of this.running.values()) {
      const seat = r.players.get(cid);
      if (seat) r.host.input(seat, inputs);
    }
  }

  /** A person quit their match (or is gone for good): the computer plays on for them. */
  leave(cid: string): void {
    for (const r of this.running.values()) {
      const seat = r.players.get(cid);
      if (!seat) continue;
      r.players.delete(cid);
      r.host.setHuman(seat, false);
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
  }

  /** One server tick: matches move on, results go into the draw, new matches start. */
  tick(room: Room | null, owners: Owners, now: number): void {
    for (const r of [...this.running.values()]) this.stepRunning(r, now);
    if (this.cup && room) this.update(room, owners, now);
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
        if (this.cup) this.recordCup(r);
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
  private update(room: Room, owners: Owners, now: number): void {
    const cup = this.cup!;
    let changed = false;
    // Computer matches, a slice per tick between them.
    for (const m of playable(cup)) {
      if (this.running.has(m.id) || this.sims.some((s) => s.matchId === m.id) || this.startsAt.has(m.id)) continue;
      if (this.peopleIn(cup, m, owners).length) this.startsAt.set(m.id, now + CUP_COUNTDOWN * 1000);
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
      const m = cup.rounds.flat().find((x) => x.id === id)!;
      this.beginCupMatch(room, owners, m, now);
      changed = true;
    }
    if (changed) {
      this.roomChanged = true;
      this.broadcastCup(now);
    }
  }

  /**
   * The people of an entrant and the seat each plays when the entrant is on `side`: a
   * singles entrant is one room seat, a doubles team the two seats of a room side.
   */
  private seatsOf(e: Entrant, side: 'near' | 'far', owners: Owners): [string, SeatId][] {
    const out: [string, SeatId][] = [];
    if (e.id.startsWith('seat:')) {
      const cid = owners[e.id.slice(5) as SeatId];
      if (cid) out.push([cid, seatOf(side, 0)]);
    } else if (e.id.startsWith('team:')) {
      const roomSide = e.id.slice(5) as 'near' | 'far';
      for (const slot of [0, 1]) {
        const cid = owners[seatOf(roomSide, slot)];
        if (cid) out.push([cid, seatOf(side, slot)]);
      }
    }
    return out;
  }

  private peopleIn(cup: Cup, m: CupMatch, owners: Owners): string[] {
    const a = entrantOf(cup, m.a)!;
    const b = entrantOf(cup, m.b)!;
    return [...this.seatsOf(a, 'near', owners), ...this.seatsOf(b, 'far', owners)].map(([cid]) => cid);
  }

  private beginCupMatch(room: Room, owners: Owners, m: CupMatch, now: number): void {
    const cup = this.cup!;
    const a = entrantOf(cup, m.a)!;
    const b = entrantOf(cup, m.b)!;
    const players = new Map<string, SeatId>([...this.seatsOf(a, 'near', owners), ...this.seatsOf(b, 'far', owners)]);
    const cast = {} as Record<SeatId, string>;
    const names: Partial<Record<SeatId, string>> = {};
    const nameOf = (id: string) => PEOPLE.find((p) => p.id === id)?.name ?? id;
    for (const seat of SEAT_IDS) {
      const e = sideOfSeat(seat) === 'near' ? a : b;
      const slot = slotOfSeat(seat);
      const character = e.characters[slot] ?? e.characters[0];
      cast[seat] = character;
      // A person's own name; the computer's is its character's.
      const roomSeat = e.id.startsWith('seat:') ? (e.id.slice(5) as SeatId) : e.id.startsWith('team:') ? seatOf(e.id.slice(5) as 'near' | 'far', slot) : null;
      const s = roomSeat ? room.seats.find((x) => x.id === roomSeat) : null;
      names[seat] = s?.human && (e.id.startsWith('team:') || slot === 0) ? s.name : nameOf(character);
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
    for (const [id, at] of this.startsAt) starts[id] = Math.max(0, Math.ceil((at - now) / 1000));
    return { type: 'cup', cup: this.cup, live, starts };
  }

  private broadcastCup(now: number): void {
    this.liveAt = now;
    this.send('all', this.cupMessage(now));
  }
}
