// The browser's connection to a room's server (src/server): opens the room socket, says
// hello, keeps the round-trip time, reconnects after a drop (the server keeps the seat for
// a while), and hands the server's messages to the game.

import type { SeatId } from '../game/game';
import type { Lobby } from '../game/lobby';
import type { Room } from '../game/room';
import { RESUME_GRACE_MS, type ClientMessage, type ServerMessage } from './protocol';

type Hello = Extract<ClientMessage, { type: 'hello' }>;
export type Refusal = 'missing' | 'full' | 'taken' | 'unreachable' | 'replaced' | 'lost';

const CID_KEY = 'rooftop-badminton:cid';
/** The room this tab is in, so a reload goes straight back to it. */
const ROOM_KEY = 'rooftop-badminton:room';
const PING_EVERY = 1000;

/**
 * `?lag=200` adds about that much round trip (with a fifth of it as jitter) to every
 * message, to try online play on a slow network from a fast one.
 */
const LAG = Math.max(0, Math.min(1000, Number(new URLSearchParams(location.search).get('lag')) || 0));

/** Delivers callbacks after half the simulated lag each way, never out of order. */
function delayer(): (fn: () => void) => void {
  let last = 0;
  return (fn) => {
    if (!LAG) return fn();
    const at = Math.max(last, performance.now() + LAG / 2 + (Math.random() - 0.5) * LAG * 0.2);
    last = at;
    setTimeout(fn, at - performance.now());
  };
}

/** This tab's id: the same across reloads of the tab, different in another tab. */
function remember(code: string | null): void {
  try {
    if (code) sessionStorage.setItem(ROOM_KEY, code);
    else sessionStorage.removeItem(ROOM_KEY);
  } catch {
    // no storage: a reload just lands on the home screen
  }
}

/** The room this tab was in before a reload, if any. */
export function roomBeforeReload(): string | null {
  try {
    return sessionStorage.getItem(ROOM_KEY);
  } catch {
    return null;
  }
}

function tabId(): string {
  try {
    let id = sessionStorage.getItem(CID_KEY);
    if (!id) sessionStorage.setItem(CID_KEY, (id = crypto.randomUUID()));
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

export class Online {
  private socket: WebSocket | null = null;
  private code = '';
  private hello: Hello | null = null;
  /** Set once the server has seated us; a drop after that reconnects. */
  private seated = false;
  private droppedAt = 0;
  private status: 'connecting' | 'open' = 'connecting';
  private retry: ReturnType<typeof setTimeout> | null = null;
  private pinger: ReturnType<typeof setInterval> | null = null;
  private readonly cid = tabId();
  private readonly outgoing = delayer();
  private readonly incoming = delayer();
  /** Round-trip time to the server, ms (smoothed). */
  rtt = 0;
  room: Room | null = null;
  you: SeatId | null = null;
  /** A cup lobby instead of a room, and which person in it you are. */
  lobby: Lobby | null = null;
  lobbyYou: string | null = null;

  onRoom: (room: Room, you: SeatId) => void = () => {};
  onLobby: (lobby: Lobby, you: string) => void = () => {};
  /** The server turned us away, or the connection is gone for good. */
  onRefused: (why: Refusal) => void = () => {};
  onMessage: (m: ServerMessage) => void = () => {};
  /** Connection state changed: 'connecting' while (re)connecting, 'open' once seated. */
  onStatus: (status: 'connecting' | 'open') => void = () => {};

  /** True while in a room on the server (also while reconnecting to it). */
  get active(): boolean {
    return this.hello !== null;
  }

  get connected(): boolean {
    return this.seated && this.socket?.readyState === WebSocket.OPEN;
  }

  /** Opens (`create`) or enters (`join`) the room with this code. */
  connect(code: string, mode: 'create' | 'join', hello: Omit<Hello, 'type'>): void {
    this.leave();
    this.code = code;
    this.hello = { type: 'hello', ...hello };
    this.open(mode);
  }

  /** Leaves the room for good (the seat is freed after the grace period). */
  leave(): void {
    remember(null);
    this.hello = null;
    this.seated = false;
    this.room = null;
    this.you = null;
    this.lobby = null;
    this.lobbyYou = null;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
    const s = this.socket;
    this.socket = null;
    this.status = 'connecting';
    if (s) {
      if (s.readyState === WebSocket.OPEN) s.send(JSON.stringify({ type: 'bye' } satisfies ClientMessage));
      s.onclose = s.onmessage = s.onerror = null;
      s.close(1000, 'left');
    }
  }

  send(message: ClientMessage): void {
    const socket = this.socket;
    if (socket?.readyState !== WebSocket.OPEN) return;
    const text = JSON.stringify(message);
    this.outgoing(() => {
      if (socket.readyState === WebSocket.OPEN) socket.send(text);
    });
  }

  private open(mode: 'create' | 'join'): void {
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${scheme}://${location.host}/ws/${this.code}?cid=${encodeURIComponent(this.cid)}&mode=${mode}`);
    this.socket = socket;
    this.setStatus('connecting');
    socket.onopen = () => {
      socket.send(JSON.stringify(this.hello));
      this.ping();
      this.pinger ??= setInterval(() => this.ping(), PING_EVERY);
    };
    socket.onmessage = (e) => this.incoming(() => this.socket === socket && this.receive(e));
    // The close waits behind messages still on their (simulated) way.
    socket.onclose = () => this.incoming(() => this.closed(socket));
  }

  private receive(e: MessageEvent): void {
    let m: ServerMessage;
    try {
      m = JSON.parse(e.data as string) as ServerMessage;
    } catch {
      return;
    }
    if (m.type === 'pong') {
      const sample = performance.now() - m.t;
      this.rtt = this.rtt ? this.rtt * 0.8 + sample * 0.2 : sample;
    } else if (m.type === 'lobby') {
      this.seated = true;
      this.droppedAt = 0;
      remember(m.lobby.code);
      this.lobby = m.lobby;
      this.lobbyYou = m.you;
      this.setStatus('open');
      this.onLobby(m.lobby, m.you);
    } else if (m.type === 'room') {
      this.seated = true;
      this.droppedAt = 0;
      remember(m.room.code);
      this.room = m.room;
      this.you = m.you;
      this.setStatus('open');
      this.onRoom(m.room, m.you);
    } else if (m.type === 'missing' || m.type === 'full' || m.type === 'taken' || m.type === 'replaced') {
      this.giveUp(m.type);
    } else this.onMessage(m);
  }

  private closed(socket: WebSocket): void {
    if (this.socket !== socket) return;
    this.socket = null;
    if (!this.hello) return;
    if (!this.seated) return this.giveUp('unreachable');
    // Dropped: try again until the server would have given the seat away.
    this.droppedAt ||= performance.now();
    if (performance.now() - this.droppedAt > RESUME_GRACE_MS) return this.giveUp('lost');
    this.setStatus('connecting');
    this.retry = setTimeout(() => this.open('join'), 800);
  }

  private setStatus(status: 'connecting' | 'open'): void {
    if (status === this.status) return;
    this.status = status;
    this.onStatus(status);
  }

  private ping(): void {
    this.send({ type: 'ping', t: performance.now() });
  }

  private giveUp(why: Refusal): void {
    this.leave();
    this.onRefused(why);
  }
}
