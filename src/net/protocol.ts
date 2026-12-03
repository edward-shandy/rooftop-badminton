// What a browser and a room's server say to each other over the room's WebSocket
// (`/ws/CODE?cid=…&mode=create|join`). JSON text messages. Pure: no DOM, no Workers APIs.
//
// The room: the server keeps it and sends it whole after every change.
// A match: the server runs the simulation (src/game) for every seat, people's inputs and
// the computer players, and sends its state about 30 times a second. Each browser runs
// the same simulation a little ahead of the server, its own player straight from the
// keys, and lines up with the server's state whenever one arrives (src/net/predict.ts).

import type { Cup, LiveScore } from '../game/cup';
import type { GameConfig, GameEvent, GameSnap, SeatId } from '../game/game';
import type { Room, RoomEdit } from '../game/room';
import type { Button } from '../game/shots';

/** A browser's input from a tick on: movement (world terms), aim, and the keys pressed then. */
export interface WireInput {
  /** Simulation tick it applies from. */
  t: number;
  /** Movement: x and forward, -1..1, and 1 when running. */
  x: number;
  f: number;
  r?: 1;
  /** Aim from the player's own view, -1..1, or left out for none. */
  a?: number;
  /** Shot keys pressed on this tick. */
  p?: Button[];
}

/** A seat's movement and aim, as the server last had it (for drawing between updates). */
export interface WireMove {
  x: number;
  f: number;
  r?: 1;
  a?: number;
}

export type ClientMessage =
  /** First thing after the socket opens: who you are, and the settings for a new room. */
  | { type: 'hello'; name: string; character: string; format?: 'singles' | 'doubles'; level?: string; points?: number; bestOf?: number }
  | { type: 'edit'; edit: RoomEdit }
  /** Starts a match for everyone in the room. */
  | { type: 'start' }
  | { type: 'input'; inputs: WireInput[] }
  /** Leaves the match (the computer takes your seat until it ends) and goes back to the room. */
  | { type: 'leave' }
  /** Leaves the room for good: the seat goes back to the computer at once. */
  | { type: 'bye' }
  | { type: 'ping'; t: number };

export type ServerMessage =
  | { type: 'room'; room: Room; you: SeatId }
  /** No such room (nobody is in it). */
  | { type: 'missing' }
  | { type: 'full' }
  /** A room with this code already has people in it: pick another code. */
  | { type: 'taken' }
  /** Another tab of yours took over the seat. */
  | { type: 'replaced' }
  /**
   * A match starts (or, for someone coming back, carries on) from this state. `you` is the
   * seat you play in it (in a cup not always your room seat), `cast` who wears what, and
   * `matchId` the cup match it is, if any.
   */
  | {
      type: 'start';
      config: GameConfig;
      seed: number;
      tick: number;
      snap: GameSnap;
      you: SeatId;
      cast: Record<SeatId, string>;
      names: Partial<Record<SeatId, string>>;
      matchId?: string;
    }
  | {
      type: 'state';
      /** Ticks simulated so far; `snap` is the state after them. */
      tick: number;
      snap: GameSnap;
      /** Every seat's latest movement, for drawing ahead of the server. */
      moves: Partial<Record<SeatId, WireMove>>;
      /** What happened since the last state, with the tick each happened on. */
      events: TickEvent[];
      /** The latest input tick the server has had from each person. */
      acks: Partial<Record<SeatId, number>>;
      /** How many inputs from each person arrived after their tick was played (late). */
      late: Partial<Record<SeatId, number>>;
    }
  /** The match is over or was abandoned: back to the room (or the cup's draw). */
  | { type: 'end'; matchId?: string }
  /**
   * The room's cup: the draw, the scores of matches being played, and the seconds until
   * each match with people in it starts. Null when the cup is gone.
   */
  | { type: 'cup'; cup: Cup | null; live: Record<string, LiveScore>; starts: Record<string, number> }
  | { type: 'pong'; t: number };

export interface TickEvent {
  tick: number;
  event: GameEvent;
}

export const CLOSE_REPLACED = 4000;
export const CLOSE_GONE = 4001;
/** Server update interval during a match, ms. */
export const TICK_MS = 33;
/** How long a dropped person's seat waits for them before the computer takes over, ms. */
export const RESUME_GRACE_MS = 10_000;
/** A browser tab's id, kept so a reconnect gets its seat back. */
export const CID_PATTERN = /^[\w-]{8,64}$/;
