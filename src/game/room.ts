// A room: who sits in which seat, the match settings, and the code friends use to join.
// Singles has two seats, doubles four: near0 and near1 are one team, far0 and far1 the
// other. A seat nobody sits in is played by the computer at the level set on it.
// Offline the room lives in one browser; online the server keeps it (src/server).
// Pure logic: no Three.js or DOM, so the online server runs the same rules.

import characters from '../../shared/characters.json';
import type { Side } from './court';
import type { CupRivals } from './cup';
import type { Format, GameConfig, Level, SeatId } from './game';
import type { MatchConfig } from './match';

export type { SeatId };

export interface Seat {
  id: SeatId;
  side: Side;
  slot: number;
  /** A person plays this seat; otherwise the computer does, at `level`. */
  human: boolean;
  name: string;
  character: string;
  level: Level;
}

export interface Room {
  code: string;
  format: Format;
  pointsToWin: 11 | 21;
  bestOf: 1 | 3;
  seats: Seat[];
  /** Online: a match (or a cup) is being played right now; the room waits until it ends. */
  playing?: boolean;
  /** One match, or a cup with everyone in the room in the draw. 'match' when left out. */
  mode?: RoomMode;
  /** The cup's settings, for mode 'cup'. */
  cup?: RoomCup;
}

export type RoomMode = 'match' | 'cup';

export interface RoomCup {
  /** Entrants in the draw; the computer fills the places people do not. */
  entrants: number;
  match: MatchConfig;
  rivals: CupRivals;
}

export const DEFAULT_ROOM_CUP: RoomCup = { entrants: 8, match: { pointsToWin: 21, bestOf: 1 }, rivals: 'mixed' };

export interface Person {
  id: string;
  name: string;
}

/** Everyone a seat can be played as, in picker order. */
export const PEOPLE: Person[] = characters.people.map(({ id, name }) => ({ id, name }));
export const isPerson = (id: unknown): id is string => PEOPLE.some((p) => p.id === id);

/** Letters and digits that cannot be mistaken for each other (no O/0, I/1/L). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 4;

/** A well-formed room code: exactly CODE_LENGTH characters from CODE_ALPHABET. */
export function isRoomCode(code: string): boolean {
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c));
}

/**
 * Reads a room code out of whatever was typed or pasted: an invite link (its `room=`
 * part), or text with spaces, dashes and lower case. `dropped` lists characters that can
 * never be in a code (look-alikes such as O, 0, I, 1, L), so the player can be told.
 */
export function readCode(text: string): { code: string; dropped: string[] } {
  const link = /[?&]room=([^&#\s]*)/i.exec(text);
  const raw = (link ? decodeURIComponent(link[1]) : text).toUpperCase();
  const dropped: string[] = [];
  let code = '';
  for (const c of raw) {
    if (CODE_ALPHABET.includes(c)) code += c;
    else if (/[A-Z0-9]/.test(c)) dropped.push(c); // a letter or digit codes never use
  }
  return { code: code.slice(0, CODE_LENGTH), dropped: [...new Set(dropped)] };
}

export function newCode(random: () => number = Math.random): string {
  return Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)]).join('');
}

/** Names are short and plain: letters, digits, spaces and a few marks, at most 12. */
export const NAME_MAX = 12;
export function cleanName(name: string): string {
  return name
    .replace(/[^\p{L}\p{N} ._'-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX)
    .trimEnd();
}

const SEATS: Record<Format, SeatId[]> = {
  singles: ['near0', 'far0'],
  doubles: ['near0', 'near1', 'far0', 'far1'],
};

/**
 * The seats a room has: two for a singles match, four for doubles, and four for a singles
 * cup too (four people, each in the draw on their own).
 */
function seatsFor(format: Format, mode: RoomMode | undefined): SeatId[] {
  return mode === 'cup' ? SEATS.doubles : SEATS[format];
}

/** Who the computer seats are, when nobody has picked: first one still free. */
const AI_PREFERENCE: Record<SeatId, string[]> = {
  near0: ['ace'],
  near1: ['cat', 'lena', 'max'],
  far0: ['knight', 'mira', 'kofi'],
  far1: ['bear', 'theo', 'nia'],
};

/** The computer's name for a seat: its character's name. */
const personName = (id: string) => PEOPLE.find((p) => p.id === id)?.name ?? 'CPU';

export interface Player {
  name: string;
  character: string;
}

/** A new room with you in seat near0 and the computer everywhere else. */
export function createRoom(code: string, format: Format, you: Player, level: Level = 'normal'): Room {
  const room: Room = { code, format, pointsToWin: 11, bestOf: 1, seats: [], mode: 'match' };
  room.seats = SEATS[format].map((id) => seat(id, level));
  const mine = room.seats[0];
  mine.human = true;
  mine.name = cleanName(you.name);
  mine.character = isPerson(you.character) ? you.character : 'ace';
  fillComputerSeats(room);
  return room;
}

function seat(id: SeatId, level: Level): Seat {
  return { id, side: id.startsWith('near') ? 'near' : 'far', slot: Number(id[id.length - 1]), human: false, name: '', character: '', level };
}

/**
 * Switches between singles and doubles. People keep their seats where those exist (a
 * person in a doubles-only seat moves to the first free seat on their side); computer
 * seats keep their level.
 */
export function setFormat(room: Room, format: Format): boolean {
  if (room.format === format) return true;
  return relayout(room, format, room.mode);
}

/** Switches between one match and a cup; a singles match room has seats for two only. */
export function setMode(room: Room, mode: RoomMode): boolean {
  if ((room.mode ?? 'match') === mode) return true;
  if (mode === 'cup') room.cup ??= { ...DEFAULT_ROOM_CUP, match: { ...DEFAULT_ROOM_CUP.match } };
  return relayout(room, room.format, mode);
}

function relayout(room: Room, format: Format, mode: RoomMode | undefined): boolean {
  const ids = seatsFor(format, mode);
  // Not everyone would have a seat.
  if (ids.length < humans(room).length) return false;
  const old = room.seats;
  room.format = format;
  room.mode = mode;
  if (room.cup && format === 'doubles') room.cup.entrants = Math.min(room.cup.entrants, 12);
  room.seats = ids.map((id) => {
    const before = old.find((s) => s.id === id);
    return before ? { ...before } : seat(id, old.find((s) => !s.human)?.level ?? 'normal');
  });
  for (const person of old.filter((s) => s.human && !ids.includes(s.id))) {
    const free = room.seats.find((s) => s.side === person.side && !s.human) ?? room.seats.find((s) => !s.human);
    if (free) Object.assign(free, { human: true, name: person.name, character: person.character });
  }
  fillComputerSeats(room);
  return true;
}

/** The seats people sit in. */
export function humans(room: Room): Seat[] {
  return room.seats.filter((s) => s.human);
}

/**
 * Seats someone who joins: on the team with fewer people (the other team first when
 * even), or null when every seat is taken. A character another person wears is swapped
 * for a free one.
 */
export function seatPerson(room: Room, person: Player): SeatId | null {
  const count = (side: Side) => room.seats.filter((s) => s.side === side && s.human).length;
  const order = room.seats.filter((s) => !s.human).sort((a, b) => count(a.side) - count(b.side) || (a.side === b.side ? 0 : a.side === 'far' ? -1 : 1) || a.slot - b.slot);
  const free = order[0];
  if (!free) return null;
  free.human = true;
  free.name = cleanName(person.name);
  free.character = '';
  pickCharacter(room, free, person.character);
  return free.id;
}

/** Someone left: their seat goes back to the computer. */
export function freeSeat(room: Room, id: SeatId): void {
  const s = room.seats.find((x) => x.id === id);
  if (!s || !s.human) return;
  s.human = false;
  s.character = '';
  fillComputerSeats(room);
}

/** A person moves to a seat the computer plays; returns the seat they end up in. */
export function moveSeat(room: Room, from: SeatId, to: SeatId): SeatId {
  const a = room.seats.find((x) => x.id === from);
  const b = room.seats.find((x) => x.id === to);
  if (!a || !b || !a.human || b.human) return from;
  const level = b.level;
  Object.assign(b, { human: true, name: a.name, character: a.character });
  Object.assign(a, { human: false, character: '', level });
  fillComputerSeats(room);
  return to;
}

export function setLevel(room: Room, id: SeatId, level: Level): void {
  const s = room.seats.find((x) => x.id === id);
  if (s && !s.human) s.level = level;
}

/**
 * Picks a character for a seat; a computer seat wearing it gives it up. One another person
 * already wears cannot be picked.
 */
export function setCharacter(room: Room, id: SeatId, character: string): void {
  const s = room.seats.find((x) => x.id === id);
  if (!s || !isPerson(character)) return;
  if (room.seats.some((o) => o !== s && o.human && o.character === character)) return;
  s.character = character;
  for (const other of room.seats) {
    if (other !== s && !other.human && other.character === character) other.character = '';
  }
  fillComputerSeats(room);
}

/** A newcomer's character: their pick if no other person wears it, else the first free one. */
function pickCharacter(room: Room, s: Seat, wanted: string): void {
  const worn = new Set(room.seats.filter((o) => o !== s && o.human).map((o) => o.character));
  s.character = isPerson(wanted) && !worn.has(wanted) ? wanted : (PEOPLE.find((p) => !worn.has(p.id))?.id ?? PEOPLE[0].id);
  for (const other of room.seats) {
    if (other !== s && !other.human && other.character === s.character) other.character = '';
  }
  fillComputerSeats(room);
}

export function setName(room: Room, id: SeatId, name: string): void {
  const s = room.seats.find((x) => x.id === id);
  if (s && s.human) s.name = cleanName(name);
}

/** Gives every computer seat a character nobody else wears, and names it after them. */
function fillComputerSeats(room: Room): void {
  const taken = () => new Set(room.seats.map((s) => s.character).filter(Boolean));
  for (const s of room.seats) {
    if (s.human) continue;
    const used = taken();
    used.delete(s.character);
    if (!s.character || used.has(s.character)) {
      const free = [...AI_PREFERENCE[s.id], ...PEOPLE.map((p) => p.id)].find((c) => !used.has(c));
      s.character = free ?? PEOPLE[0].id;
    }
    s.name = personName(s.character);
  }
}

/** A change someone in the room asks for. */
export type RoomEdit =
  | { kind: 'format'; format: Format }
  | { kind: 'level'; seat: SeatId; level: Level }
  | { kind: 'points'; points: 11 | 21 }
  | { kind: 'bestOf'; bestOf: 1 | 3 }
  | { kind: 'name'; name: string }
  | { kind: 'character'; character: string }
  /** Move to a seat the computer plays. */
  | { kind: 'seat'; seat: SeatId }
  | { kind: 'mode'; mode: RoomMode }
  | { kind: 'cupEntrants'; entrants: number }
  | { kind: 'cupLength'; pointsToWin: 11 | 21; bestOf: 1 | 3 }
  | { kind: 'cupRivals'; rivals: CupRivals };

const LEVELS: readonly Level[] = ['easy', 'normal', 'hard'];
const SEAT_NAMES: readonly string[] = ['near0', 'near1', 'far0', 'far1'];

/**
 * Applies an edit from the person in seat `by` (checked: an edit from the network can be
 * anything). Returns the seat that person is in afterwards.
 */
export function applyEdit(room: Room, by: SeatId, edit: RoomEdit): SeatId {
  const e = edit as Partial<Record<string, unknown>>;
  switch (edit?.kind) {
    case 'format':
      if (e.format === 'singles' || e.format === 'doubles') {
        // A person in a doubles-only seat moves; people never share a character, so that
        // tells where they went.
        const wears = room.seats.find((s) => s.id === by)?.character;
        setFormat(room, e.format);
        return room.seats.find((s) => s.human && s.character === wears)?.id ?? by;
      }
      return by;
    case 'level':
      if (SEAT_NAMES.includes(e.seat as string) && LEVELS.includes(e.level as Level)) setLevel(room, e.seat as SeatId, e.level as Level);
      return by;
    case 'points':
      if (e.points === 11 || e.points === 21) room.pointsToWin = e.points;
      return by;
    case 'bestOf':
      if (e.bestOf === 1 || e.bestOf === 3) room.bestOf = e.bestOf;
      return by;
    case 'name':
      if (typeof e.name === 'string') setName(room, by, e.name.slice(0, 64));
      return by;
    case 'character':
      if (typeof e.character === 'string') setCharacter(room, by, e.character);
      return by;
    case 'seat':
      return SEAT_NAMES.includes(e.seat as string) ? moveSeat(room, by, e.seat as SeatId) : by;
    case 'mode':
      if (e.mode === 'match' || e.mode === 'cup') {
        const wears = room.seats.find((s) => s.id === by)?.character;
        setMode(room, e.mode);
        return room.seats.find((s) => s.human && s.character === wears)?.id ?? by;
      }
      return by;
    case 'cupEntrants':
      if (room.cup && typeof e.entrants === 'number' && Number.isInteger(e.entrants)) {
        room.cup.entrants = Math.max(2, Math.min(room.format === 'doubles' ? 12 : 16, e.entrants));
      }
      return by;
    case 'cupLength':
      if (room.cup && (e.pointsToWin === 11 || e.pointsToWin === 21) && (e.bestOf === 1 || e.bestOf === 3)) {
        room.cup.match = { pointsToWin: e.pointsToWin, bestOf: e.bestOf };
      }
      return by;
    case 'cupRivals':
      if (room.cup && (e.rivals === 'mixed' || LEVELS.includes(e.rivals as Level))) room.cup.rivals = e.rivals as CupRivals;
      return by;
    default:
      return by;
  }
}

/** The match this room plays. */
export function gameConfig(room: Room): GameConfig {
  const levels: Partial<Record<SeatId, Level>> = {};
  for (const s of room.seats) if (!s.human) levels[s.id] = s.level;
  const opponent = room.seats.find((s) => s.side === 'far' && !s.human) ?? room.seats.find((s) => !s.human);
  return {
    mode: 'match',
    level: opponent?.level ?? 'normal',
    match: { pointsToWin: room.pointsToWin, bestOf: room.bestOf },
    format: room.format,
    seatLevels: levels,
    humans: humans(room).map((s) => s.id),
  };
}
