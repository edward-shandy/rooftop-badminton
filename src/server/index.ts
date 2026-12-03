// The online server: a Cloudflare Worker that hands each socket (/ws/CODE) to that code's
// Durable Object. A code is either a room (seats and settings for one match at a time) or a
// cup lobby (friends gathering for a cup, then the cup itself). The object keeps it and runs
// the play with the same game code the browsers run (src/game, via src/net/runner and
// src/net/host).
//
// People are known by a random id their browser tab keeps (cid), so a reconnect gets its
// place back. A dropped person's place waits RESUME_GRACE_MS; after that it is given up
// (the computer plays on for them). In a lobby, people are shown to each other by a short
// id of their own, never by their cid.

import { DurableObject } from 'cloudflare:workers';
import { champion, createCup, cupMax, CUP_MIN, DEFAULT_CUP, type Cup, type CupSetup } from '../game/cup';
import type { Level, SeatId } from '../game/game';
import { applyLobbyEdit, canStart, createLobby, joinLobby, leaveLobby, lobbyEntrants, type Lobby, type LobbyEdit } from '../game/lobby';
import { applyEdit, createRoom, freeSeat, humans, isRoomCode, seatPerson, type Room, type RoomEdit } from '../game/room';
import { CID_PATTERN, CLOSE_GONE, CLOSE_REPLACED, RESUME_GRACE_MS, TICK_MS, type ClientMessage, type ServerMessage } from '../net/protocol';
import { Runner, type CupMembers } from '../net/runner';

interface Env {
  ROOMS: DurableObjectNamespace<RoomHost>;
}

interface Attachment {
  cid: string;
  conn: number;
  code: string;
  /** 'create' opens a new room or lobby with this code; 'join' only enters one that exists. */
  mode: 'create' | 'join';
}

/** Kept in storage, so it outlives the object going to sleep between messages. */
interface Saved {
  room?: Room | null;
  owners?: Partial<Record<SeatId, string>>;
  lobby?: Lobby | null;
  /** Lobby: each person's id by cid. */
  pids?: Record<string, string>;
  /** The last cup, finished or not (a cup in progress keeps the object awake). */
  cup?: Cup | null;
}

// Numbers on the wire get four decimals, plenty for drawing and replaying.
const compact = (_key: string, value: unknown): unknown =>
  typeof value === 'number' && !Number.isInteger(value) ? Math.round(value * 10000) / 10000 : value;

const isLevel = (v: unknown): v is Level => v === 'easy' || v === 'normal' || v === 'hard';

/** A cup setup from the network, checked. */
function cleanSetup(s: Partial<CupSetup> | undefined): CupSetup {
  const format = s?.format === 'doubles' ? 'doubles' : 'singles';
  return {
    format,
    entrants: Math.max(CUP_MIN, Math.min(cupMax(format), Math.round(Number(s?.entrants) || DEFAULT_CUP.entrants))),
    match: { pointsToWin: s?.match?.pointsToWin === 11 ? 11 : 21, bestOf: s?.match?.bestOf === 3 ? 3 : 1 },
    rivals: s?.rivals === 'easy' || s?.rivals === 'normal' || s?.rivals === 'hard' ? s.rivals : 'mixed',
  };
}

export class RoomHost extends DurableObject<Env> {
  private room: Room | null = null;
  private owners: Partial<Record<SeatId, string>> = {};
  private lobby: Lobby | null = null;
  private pids: Record<string, string> = {};
  /** Each cid's newest connection; an older one still open has been replaced. */
  private readonly live = new Map<string, number>();
  /** When each dropped person left, while their place waits. */
  private readonly gone = new Map<string, number>();
  private nextConn = 1;
  private readonly runner = new Runner((cids, message) => (cids === 'all' ? this.broadcast(message) : this.sendTo(cids, message)));
  private timer: ReturnType<typeof setInterval> | null = null;
  private graceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const saved = ctx.storage.kv.get<Saved>('room');
    if (saved) {
      this.room = saved.room ?? null;
      this.owners = saved.owners ?? {};
      this.lobby = saved.lobby ?? null;
      this.pids = saved.pids ?? {};
      // Play never sleeps, so a woken object has none running; a finished cup stays to look at.
      if (this.room) this.room.playing = false;
      if (this.lobby) this.lobby.state = 'open';
      // Only a finished cup is kept (to look at): one cut off part way cannot carry on.
      if (saved.cup && champion(saved.cup)) this.runner.cup = saved.cup;
    }
    for (const socket of ctx.getWebSockets()) {
      const a = attachmentOf(socket);
      if (!a) continue;
      this.live.set(a.cid, Math.max(this.live.get(a.cid) ?? 0, a.conn));
      this.nextConn = Math.max(this.nextConn, a.conn + 1);
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const url = new URL(request.url);
    const params = url.searchParams;
    const code = url.pathname.slice(4).toUpperCase();
    const asked = params.get('cid') ?? '';
    const cid = CID_PATTERN.test(asked) ? asked : crypto.randomUUID();
    const mode = params.get('mode') === 'create' ? 'create' : 'join';
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ cid, conn: this.nextConn++, code, mode } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): void {
    const a = attachmentOf(socket);
    if (!a || typeof raw !== 'string' || raw.length > 8192) return;
    let m: ClientMessage;
    try {
      m = JSON.parse(raw) as ClientMessage;
    } catch {
      return;
    }
    if (m?.type === 'ping') {
      if (typeof m.t === 'number') send(socket, { type: 'pong', t: m.t });
      return;
    }
    if (m?.type === 'hello') {
      this.hello(socket, a, m);
      return;
    }
    // Everything else needs a place, held by this very connection.
    if (!this.isMember(a.cid) || this.live.get(a.cid) !== a.conn) return;
    if (m.type === 'input') this.runner.input(a.cid, m.inputs);
    else if (m.type === 'leave') this.runner.leave(a.cid);
    else if (m.type === 'matchReady') this.runner.matchReady(a.cid, Date.now());
    else if (m.type === 'start') this.start(a.cid);
    else if (m.type === 'edit' && this.room) this.edit(this.seatOf(a.cid)!, m.edit);
    else if (m.type === 'lobbyEdit' && this.lobby) this.lobbyEdit(this.pids[a.cid], m.edit);
    else if (m.type === 'bye') {
      this.live.delete(a.cid);
      this.gone.set(a.cid, 0); // long gone: the next check gives the place up
      this.expire();
      socket.close(1000, 'bye');
    }
  }

  webSocketClose(socket: WebSocket): void {
    this.dropped(socket);
  }

  webSocketError(socket: WebSocket): void {
    this.dropped(socket);
  }

  /** Someone arrives: back to their place, into a new room or lobby, or into a free place. */
  private hello(socket: WebSocket, a: Attachment, m: Extract<ClientMessage, { type: 'hello' }>): void {
    const name = typeof m.name === 'string' ? m.name.slice(0, 64) : '';
    const character = typeof m.character === 'string' ? m.character : '';
    // An older tab of the same person gives way.
    const before = this.live.get(a.cid);
    if (before !== undefined && before !== a.conn) {
      const stale = this.socketOf(a.cid, before);
      if (stale) {
        send(stale, { type: 'replaced' });
        stale.close(CLOSE_REPLACED, 'Replaced by a newer connection');
      }
    }
    this.live.set(a.cid, a.conn);
    this.gone.delete(a.cid);

    if (this.isMember(a.cid)) {
      // Coming back: same place, the cup's draw, and straight back into a match still running.
      this.broadcastAll();
      this.runner.rejoin(a.cid, Date.now());
      return;
    }
    const occupied = (this.room !== null && humans(this.room).length > 0) || (this.lobby !== null && this.lobby.people.length > 0);
    if (!occupied) {
      if (a.mode !== 'create' || !isRoomCode(a.code)) return this.refuse(socket, 'missing');
      this.runner.stop();
      if (m.cup) {
        // A cup lobby, with you as its host.
        const pid = this.newPid();
        this.room = null;
        this.owners = {};
        this.lobby = createLobby(a.code, cleanSetup(m.cup), { id: pid, name, character });
        this.pids = { [a.cid]: pid };
      } else {
        const format = m.format === 'doubles' ? 'doubles' : 'singles';
        const room = createRoom(a.code, format, { name, character }, isLevel(m.level) ? m.level : 'normal');
        if (m.points === 21) room.pointsToWin = 21;
        if (m.bestOf === 3) room.bestOf = 3;
        this.room = room;
        this.owners = { near0: a.cid };
        this.lobby = null;
        this.pids = {};
      }
    } else {
      // Someone else's: a new one cannot use this code.
      if (a.mode === 'create') return this.refuse(socket, 'taken');
      if (this.lobby) {
        const pid = this.newPid();
        if (!joinLobby(this.lobby, { id: pid, name, character })) return this.refuse(socket, 'full');
        this.pids[a.cid] = pid;
      } else {
        const seat = seatPerson(this.room!, { name, character });
        if (!seat) return this.refuse(socket, 'full');
        this.owners[seat] = a.cid;
      }
    }
    this.save();
    this.broadcastAll();
    // Someone new sees the cup on (a spectator until the next one).
    this.runner.rejoin(a.cid, Date.now());
  }

  private newPid(): string {
    const used = new Set(Object.values(this.pids));
    for (let i = 1; ; i++) if (!used.has(`p${i}`)) return `p${i}`;
  }

  private refuse(socket: WebSocket, type: 'missing' | 'full' | 'taken'): void {
    const a = attachmentOf(socket);
    if (a && this.live.get(a.cid) === a.conn) this.live.delete(a.cid);
    send(socket, { type });
    socket.close(CLOSE_GONE, type);
  }

  private edit(seat: SeatId, edit: RoomEdit): void {
    const room = this.room!;
    if (room.playing) return; // settings wait for the match to end
    const cid = this.owners[seat]!;
    // People never share a character, so that tells who is who after a format switch
    // moved anyone; the person editing goes wherever the edit put them.
    const byCharacter = new Map<string, string>();
    for (const [id, owner] of Object.entries(this.owners) as [SeatId, string][]) {
      const c = room.seats.find((s) => s.id === id)?.character;
      if (c) byCharacter.set(c, owner);
    }
    const now = applyEdit(room, seat, edit);
    const next: Partial<Record<SeatId, string>> = { [now]: cid };
    for (const s of room.seats) {
      const owner = byCharacter.get(s.character);
      if (s.human && s.id !== now && owner && owner !== cid) next[s.id] = owner;
    }
    this.owners = next;
    this.save();
    this.broadcastRoom();
  }

  private lobbyEdit(pid: string, edit: LobbyEdit): void {
    if (!applyLobbyEdit(this.lobby!, pid, edit)) return;
    this.save();
    this.broadcastLobby();
  }

  /** Start pressed: the room's match, or (the host) the lobby's cup. */
  private start(cid: string): void {
    if (this.runner.playing) return;
    const now = Date.now();
    if (this.lobby) {
      const lobby = this.lobby;
      if (!canStart(lobby, this.pids[cid])) return;
      // The draw is made now, by lot.
      const seed = (now & 0x7fffffff) | 1;
      const { specs, members } = lobbyEntrants(lobby, seed);
      const cup = createCup(specs, lobby.setup.format, lobby.setup.match, seed);
      const cidOf = Object.fromEntries(Object.entries(this.pids).map(([c, p]) => [p, c]));
      const byPlace: CupMembers = {};
      for (const [entrant, people] of Object.entries(members)) {
        byPlace[entrant] = people.map((pid) => ({ cid: cidOf[pid], name: lobby.people.find((p) => p.id === pid)?.name || 'Player' }));
      }
      lobby.state = 'playing';
      for (const p of lobby.people) p.ready = false;
      this.runner.startCup(cup, byPlace, now, seed);
      // Everyone off to the draw.
      this.broadcastLobby();
      this.save();
    } else if (this.room) this.runner.startMatch(this.room, this.owners, now);
    this.sync();
    this.timer ??= setInterval(() => this.tick(), TICK_MS);
  }

  private tick(): void {
    this.runner.tick(Date.now());
    this.sync();
    if (!this.runner.busy && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Whether the room or lobby is playing follows the runner; it goes out when that changes. */
  private sync(): void {
    const playing = this.runner.playing;
    let changed = this.runner.roomChanged;
    this.runner.roomChanged = false;
    if (this.room && this.room.playing !== playing) {
      this.room.playing = playing;
      this.broadcastRoom();
      changed = true;
    }
    if (this.lobby && (this.lobby.state === 'playing') !== playing) {
      // The cup is over: back to gathering for the next one (the draw stays to look at).
      this.lobby.state = playing ? 'playing' : 'open';
      this.broadcastLobby();
      changed = true;
    }
    if (changed) this.save();
  }

  /** A socket closed: if it held a place, the place waits a while for its person. */
  private dropped(socket: WebSocket): void {
    const a = attachmentOf(socket);
    if (!a || this.live.get(a.cid) !== a.conn) return;
    this.live.delete(a.cid);
    if (!this.isMember(a.cid)) return;
    this.gone.set(a.cid, Date.now());
    this.graceTimer ??= setTimeout(() => this.expire(), RESUME_GRACE_MS + 50);
  }

  /** Places whose people have been gone too long are given up. */
  private expire(): void {
    this.graceTimer = null;
    const now = Date.now();
    for (const [cid, at] of this.gone) {
      if (now - at < RESUME_GRACE_MS) continue;
      this.gone.delete(cid);
      this.runner.gone(cid);
      if (this.room) {
        const seat = this.seatOf(cid);
        if (!seat) continue;
        delete this.owners[seat];
        freeSeat(this.room, seat);
      } else if (this.lobby && this.pids[cid]) {
        const pid = this.pids[cid];
        delete this.pids[cid];
        if (!leaveLobby(this.lobby, pid)) this.lobby.people = [];
      }
    }
    if (this.gone.size) this.graceTimer = setTimeout(() => this.expire(), 1000);
    const empty = (this.room && humans(this.room).length === 0) || (this.lobby && this.lobby.people.length === 0);
    if (empty) {
      // Nobody left: it is gone, and its code free again.
      this.runner.stop();
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.room = null;
      this.lobby = null;
      this.owners = {};
      this.pids = {};
      this.ctx.storage.kv.delete('room');
      return;
    }
    this.sync();
    this.save();
    this.broadcastAll();
  }

  private seatOf(cid: string): SeatId | null {
    for (const [seat, owner] of Object.entries(this.owners) as [SeatId, string][]) if (owner === cid) return seat;
    return null;
  }

  /** Whether a cid has a place here (a room seat, or a place in the lobby). */
  private isMember(cid: string): boolean {
    return this.room ? this.seatOf(cid) !== null : this.lobby ? cid in this.pids : false;
  }

  private socketOf(cid: string, conn: number): WebSocket | null {
    return this.ctx.getWebSockets().find((s) => attachmentOf(s)?.cid === cid && attachmentOf(s)?.conn === conn) ?? null;
  }

  private save(): void {
    if (this.room || this.lobby) this.ctx.storage.kv.put<Saved>('room', { room: this.room, owners: this.owners, lobby: this.lobby, pids: this.pids, cup: this.runner.cup });
  }

  private broadcastAll(): void {
    this.broadcastRoom();
    this.broadcastLobby();
  }

  /** The room to everyone in it, each told which seat is theirs. */
  private broadcastRoom(): void {
    const room = this.room;
    if (!room) return;
    for (const socket of this.ctx.getWebSockets()) {
      const a = attachmentOf(socket);
      const seat = a && this.live.get(a.cid) === a.conn ? this.seatOf(a.cid) : null;
      if (seat) send(socket, { type: 'room', room, you: seat });
    }
  }

  /** The lobby to everyone in it, each told which person they are. */
  private broadcastLobby(): void {
    const lobby = this.lobby;
    if (!lobby) return;
    for (const socket of this.ctx.getWebSockets()) {
      const a = attachmentOf(socket);
      const pid = a && this.live.get(a.cid) === a.conn ? this.pids[a.cid] : undefined;
      if (pid) send(socket, { type: 'lobby', lobby, you: pid });
    }
  }

  /** A message to some people, by cid. */
  private sendTo(cids: string[], message: ServerMessage): void {
    const text = JSON.stringify(message, compact);
    for (const socket of this.ctx.getWebSockets()) {
      const a = attachmentOf(socket);
      if (!a || this.live.get(a.cid) !== a.conn || !cids.includes(a.cid)) continue;
      try {
        socket.send(text);
      } catch {
        // gone mid-send: its close event cleans up
      }
    }
  }

  /** A message to everyone here. */
  private broadcast(message: ServerMessage): void {
    const text = JSON.stringify(message, compact);
    for (const socket of this.ctx.getWebSockets()) {
      const a = attachmentOf(socket);
      if (!a || this.live.get(a.cid) !== a.conn || !this.isMember(a.cid)) continue;
      try {
        socket.send(text);
      } catch {
        // gone mid-send: its close event cleans up
      }
    }
  }
}

function attachmentOf(socket: WebSocket): Attachment | null {
  const v = socket.deserializeAttachment() as Partial<Attachment> | null;
  return typeof v?.cid === 'string' && typeof v.conn === 'number' ? (v as Attachment) : null;
}

function send(socket: WebSocket, message: ServerMessage): void {
  try {
    socket.send(JSON.stringify(message, compact));
  } catch {
    // already closed
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const code = pathname.startsWith('/ws/') ? pathname.slice(4).toUpperCase() : '';
    if (!isRoomCode(code)) return new Response('Not found', { status: 404 });
    // Only the game's sockets go on to the room. A plain visit to the address gets a plain
    // answer here (the edge turned the room's 426 into an error page).
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('This address is for the game’s room connection.', { status: 400 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  },
} satisfies ExportedHandler<Env>;
