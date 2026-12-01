// A room: who sits in which seat, the match settings, and the code friends will use to
// join (online play comes later; for now a room lives in one browser). Singles has two
// seats, doubles four: near0 and near1 are your team, far0 and far1 the other. An empty
// seat is played by the computer at the level set on it.
// Pure logic: no Three.js or DOM, so the online server can run the same rules.

import characters from '../../shared/characters.json';
import type { Side } from './court';
import type { Format, GameConfig, Level } from './game';

export type SeatId = 'near0' | 'near1' | 'far0' | 'far1';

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
}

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
  const room: Room = { code, format, pointsToWin: 11, bestOf: 1, seats: [] };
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
export function setFormat(room: Room, format: Format): void {
  if (room.format === format) return;
  const old = room.seats;
  room.format = format;
  room.seats = SEATS[format].map((id) => {
    const before = old.find((s) => s.id === id);
    return before ? { ...before } : seat(id, old.find((s) => !s.human)?.level ?? 'normal');
  });
  for (const person of old.filter((s) => s.human && !SEATS[format].includes(s.id))) {
    const free = room.seats.find((s) => s.side === person.side && !s.human) ?? room.seats.find((s) => !s.human);
    if (free) Object.assign(free, { human: true, name: person.name, character: person.character });
  }
  fillComputerSeats(room);
}

export function setLevel(room: Room, id: SeatId, level: Level): void {
  const s = room.seats.find((x) => x.id === id);
  if (s && !s.human) s.level = level;
}

/** Picks a character for a seat; a computer seat wearing it gives it up. */
export function setCharacter(room: Room, id: SeatId, character: string): void {
  const s = room.seats.find((x) => x.id === id);
  if (!s || !isPerson(character)) return;
  s.character = character;
  for (const other of room.seats) {
    if (other !== s && !other.human && other.character === character) other.character = '';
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

/** The match this room plays. */
export function gameConfig(room: Room): GameConfig {
  const levels: Partial<Record<SeatId, Level>> = {};
  for (const s of room.seats) if (!s.human) levels[s.id] = s.level;
  const opponent = room.seats.find((s) => s.side === 'far' && !s.human);
  return {
    mode: 'match',
    level: opponent?.level ?? 'normal',
    match: { pointsToWin: room.pointsToWin, bestOf: room.bestOf },
    format: room.format,
    seatLevels: levels,
  };
}
