// The online server: a Cloudflare Worker that hands each room socket (/ws/CODE) to that
// code's Durable Object. The object keeps the room (seats, settings, who is who) and runs
// its online play, one match or a whole cup, with the same game code the browsers run
// (src/game, via src/net/runner and src/net/host).
//
// People are known by a random id their browser tab keeps (cid), so a reconnect gets its
// seat back. A dropped person's seat waits RESUME_GRACE_MS; after that the computer takes it.

import { DurableObject } from 'cloudflare:workers';
import type { Cup } from '../game/cup';
import type { Level, SeatId } from '../game/game';
import { applyEdit, createRoom, freeSeat, humans, isRoomCode, seatPerson, type Room, type RoomEdit } from '../game/room';
import { CID_PATTERN, CLOSE_GONE, CLOSE_REPLACED, RESUME_GRACE_MS, TICK_MS, type ClientMessage, type ServerMessage } from '../net/protocol';
import { Runner } from '../net/runner';

interface Env {
  ROOMS: DurableObjectNamespace<RoomHost>;
}

interface Attachment {
  cid: string;
  conn: number;
  code: string;
  /** 'create' opens a new room with this code; 'join' only enters one that exists. */
  mode: 'create' | 'join';
}

/** Kept in storage, so the room outlives the object going to sleep between messages. */
interface Saved {
  room: Room;
  owners: Partial<Record<SeatId, string>>;
  /** The last cup, finished or not (a cup in progress keeps the object awake). */
  cup?: Cup | null;
}

// Numbers on the wire get four decimals, plenty for drawing and replaying.
const compact = (_key: string, value: unknown): unknown =>
  typeof value === 'number' && !Number.isInteger(value) ? Math.round(value * 10000) / 10000 : value;

const isLevel = (v: unknown): v is Level => v === 'easy' || v === 'normal' || v === 'hard';

export class RoomHost extends DurableObject<Env> {
  private room: Room | null = null;
  private owners: Partial<Record<SeatId, string>> = {};
  /** Each cid's newest connection; an older one still open has been replaced. */
  private readonly live = new Map<string, number>();
  /** When each dropped person left, while their seat waits. */
  private readonly gone = new Map<string, number>();
  private nextConn = 1;
  private readonly runner = new Runner((cids, message) => (cids === 'all' ? this.broadcast(message) : this.sendTo(cids, message)));
  private timer: ReturnType<typeof setInterval> | null = null;
  private graceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const saved = ctx.storage.kv.get<Saved>('room');
    if (saved) {
      this.room = saved.room;
      this.owners = saved.owners;
      // A match never sleeps, so a woken room has none running; a finished cup stays to look at.
      this.room.playing = false;
      if (saved.cup) this.runner.cup = saved.cup;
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
    // Everything else needs a seat, held by this very connection.
    const seat = this.seatOf(a.cid);
    if (!seat || this.live.get(a.cid) !== a.conn || !this.room) return;
    if (m.type === 'input') this.runner.input(a.cid, m.inputs);
    else if (m.type === 'edit') this.edit(seat, m.edit);
    else if (m.type === 'start') this.start();
    else if (m.type === 'leave') this.runner.leave(a.cid);
    else if (m.type === 'bye') {
      this.live.delete(a.cid);
      this.gone.set(a.cid, 0); // long gone: the next check frees the seat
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

  /** Someone arrives: back to their seat, into a new room, or into a free seat. */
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

    if (this.seatOf(a.cid)) {
      // Coming back: same seat, the cup's draw, and straight back into a match still running.
      this.broadcastRoom();
      this.runner.rejoin(a.cid, Date.now());
      return;
    }
    const occupied = this.room !== null && humans(this.room).length > 0;
    if (!occupied) {
      if (a.mode !== 'create') return this.refuse(socket, 'missing');
      if (!isRoomCode(a.code)) return this.refuse(socket, 'missing');
      const format = m.format === 'doubles' ? 'doubles' : 'singles';
      const room = createRoom(a.code, format, { name, character }, isLevel(m.level) ? m.level : 'normal');
      if (m.points === 21) room.pointsToWin = 21;
      if (m.bestOf === 3) room.bestOf = 3;
      this.room = room;
      this.owners = { near0: a.cid };
    } else {
      // Someone else's room: a new room cannot use this code.
      if (a.mode === 'create') return this.refuse(socket, 'taken');
      const seat = seatPerson(this.room!, { name, character });
      if (!seat) return this.refuse(socket, 'full');
      this.owners[seat] = a.cid;
    }
    this.save();
    this.broadcastRoom();
    // Someone new sees the cup (a spectator until the next one).
    this.runner.rejoin(a.cid, Date.now());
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

  /** Start pressed: the room's match, or its cup. */
  private start(): void {
    const room = this.room!;
    if (this.runner.playing) return;
    const now = Date.now();
    if (room.mode === 'cup') this.runner.startCup(room, this.owners, now);
    else this.runner.startMatch(room, this.owners, now);
    this.sync();
    this.timer ??= setInterval(() => this.tick(), TICK_MS);
  }

  private tick(): void {
    this.runner.tick(this.room, this.owners, Date.now());
    this.sync();
    if (!this.runner.busy && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Whether the room is playing follows the runner; the room goes out when that changes. */
  private sync(): void {
    const room = this.room;
    if (!room) return;
    const playing = this.runner.playing;
    if (room.playing !== playing || this.runner.roomChanged) {
      const was = room.playing;
      room.playing = playing;
      this.runner.roomChanged = false;
      if (was !== playing) this.broadcastRoom();
      this.save();
    }
  }

  /** A socket closed: if it held a seat, the seat waits a while for its person. */
  private dropped(socket: WebSocket): void {
    const a = attachmentOf(socket);
    if (!a || this.live.get(a.cid) !== a.conn) return;
    this.live.delete(a.cid);
    if (!this.seatOf(a.cid)) return;
    this.gone.set(a.cid, Date.now());
    this.graceTimer ??= setTimeout(() => this.expire(), RESUME_GRACE_MS + 50);
  }

  /** Seats whose people have been gone too long go to the computer. */
  private expire(): void {
    this.graceTimer = null;
    const now = Date.now();
    for (const [cid, at] of this.gone) {
      if (now - at < RESUME_GRACE_MS) continue;
      this.gone.delete(cid);
      const seat = this.seatOf(cid);
      if (!seat || !this.room) continue;
      delete this.owners[seat];
      freeSeat(this.room, seat);
      this.runner.leave(cid);
    }
    if (this.gone.size) this.graceTimer = setTimeout(() => this.expire(), 1000);
    if (this.room && humans(this.room).length === 0) {
      // Nobody left: the room is gone, and its code free again.
      this.runner.stop();
      if (this.timer) clearInterval(this.timer);
      this.timer = null;
      this.room = null;
      this.owners = {};
      this.ctx.storage.kv.delete('room');
      return;
    }
    this.sync();
    this.save();
    this.broadcastRoom();
  }

  private seatOf(cid: string): SeatId | null {
    for (const [seat, owner] of Object.entries(this.owners) as [SeatId, string][]) if (owner === cid) return seat;
    return null;
  }

  private socketOf(cid: string, conn: number): WebSocket | null {
    return this.ctx.getWebSockets().find((s) => attachmentOf(s)?.cid === cid && attachmentOf(s)?.conn === conn) ?? null;
  }

  private save(): void {
    if (this.room) this.ctx.storage.kv.put<Saved>('room', { room: this.room, owners: this.owners, cup: this.runner.cup });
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

  /** A message to everyone seated in the room. */
  private broadcast(message: ServerMessage): void {
    const text = JSON.stringify(message, compact);
    for (const socket of this.ctx.getWebSockets()) {
      const a = attachmentOf(socket);
      if (!a || this.live.get(a.cid) !== a.conn || !this.seatOf(a.cid)) continue;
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
