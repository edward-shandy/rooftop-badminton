import { describe, expect, it } from 'vitest';
import { cleanName, CODE_ALPHABET, createRoom, gameConfig, isRoomCode, newCode, PEOPLE, readCode, setCharacter, setFormat, setLevel } from './room';

const you = { name: 'Edo', character: 'ace' };

describe('room', () => {
  it('makes short codes without look-alike characters', () => {
    const code = newCode();
    expect(code).toMatch(/^[A-Z0-9]{4}$/);
    for (const c of code) expect(CODE_ALPHABET).toContain(c);
    expect(CODE_ALPHABET).not.toMatch(/[O0I1L]/);
  });

  it('seats you at near0 and the computer everywhere else, each as someone different', () => {
    const room = createRoom('ABCD', 'doubles', you);
    expect(room.seats.map((s) => s.id)).toEqual(['near0', 'near1', 'far0', 'far1']);
    expect(room.seats.map((s) => s.human)).toEqual([true, false, false, false]);
    expect(new Set(room.seats.map((s) => s.character)).size).toBe(4);
    expect(room.seats[2].name).toBe(PEOPLE.find((p) => p.id === room.seats[2].character)!.name);
  });

  it('frees a character a computer seat was wearing when you pick it', () => {
    const room = createRoom('ABCD', 'singles', you);
    const cpu = room.seats[1].character;
    setCharacter(room, 'near0', cpu);
    expect(room.seats[0].character).toBe(cpu);
    expect(room.seats[1].character).not.toBe(cpu);
    expect(room.seats[1].character).not.toBe('');
  });

  it('switches format keeping people and computer levels', () => {
    const room = createRoom('ABCD', 'singles', you);
    setLevel(room, 'far0', 'hard');
    setFormat(room, 'doubles');
    expect(room.seats).toHaveLength(4);
    expect(room.seats[0]).toMatchObject({ human: true, name: 'Edo', character: 'ace' });
    expect(room.seats.find((s) => s.id === 'far0')!.level).toBe('hard');
    setFormat(room, 'singles');
    expect(room.seats.map((s) => s.id)).toEqual(['near0', 'far0']);
  });

  it('turns into a game config with each computer seat at its own level', () => {
    const room = createRoom('ABCD', 'doubles', you);
    setLevel(room, 'far1', 'easy');
    room.pointsToWin = 21;
    const c = gameConfig(room);
    expect(c).toMatchObject({ mode: 'match', format: 'doubles', match: { pointsToWin: 21, bestOf: 1 } });
    expect(c.seatLevels).toEqual({ near1: 'normal', far0: 'normal', far1: 'easy' });
  });

  it('reads codes out of typing, pasting and invite links', () => {
    expect(readCode('kq7m')).toEqual({ code: 'KQ7M', dropped: [] });
    expect(readCode(' k-q 7m ')).toEqual({ code: 'KQ7M', dropped: [] });
    expect(readCode('https://rooftop.example/?room=kq7m&x=1').code).toBe('KQ7M');
    expect(readCode('ABCDEFG').code).toBe('ABCD');
    // Look-alikes are never in a code, and are reported so the player can be told.
    expect(readCode('O0I1L')).toEqual({ code: '', dropped: ['O', '0', 'I', '1', 'L'] });
    expect(readCode('<script>').code).toBe('SCRP'); // never more than letters from the alphabet
  });

  it('accepts only whole codes from the alphabet', () => {
    expect(isRoomCode('KQ7M')).toBe(true);
    expect(isRoomCode('KQ7')).toBe(false);
    expect(isRoomCode('KQ7MM')).toBe(false);
    expect(isRoomCode('KO7M')).toBe(false);
    expect(isRoomCode('kq7m')).toBe(false);
    expect(isRoomCode(newCode())).toBe(true);
  });

  it('cleans names', () => {
    expect(cleanName('  Ed   <b>o</b>  the great one!! ')).toBe('Ed bob the g');
    expect(cleanName('Ñandú_99')).toBe('Ñandú_99');
    expect(cleanName('a\u0000b{c}')).toBe('abc');
  });
});

describe('Rooms with several people', () => {
  it('seats newcomers on the emptier team and says when it is full', async () => {
    const { createRoom, seatPerson, humans } = await import('./room');
    const room = createRoom('ABCD', 'doubles', { name: 'Ann', character: 'ace' });
    expect(seatPerson(room, { name: 'Bo', character: 'mira' })).toBe('far0');
    expect(seatPerson(room, { name: 'Cy', character: 'theo' })).toBe('far1');
    expect(seatPerson(room, { name: 'Di', character: 'ace' })).toBe('near1');
    expect(humans(room)).toHaveLength(4);
    // Ace was taken by Ann, so Di wears another character.
    expect(room.seats.find((s) => s.id === 'near1')!.character).not.toBe('ace');
    expect(seatPerson(room, { name: 'Ed', character: 'ivy' })).toBeNull();
  });

  it('gives a seat back to the computer and lets people move', async () => {
    const { createRoom, seatPerson, freeSeat, moveSeat, gameConfig } = await import('./room');
    const room = createRoom('ABCD', 'doubles', { name: 'Ann', character: 'ace' });
    seatPerson(room, { name: 'Bo', character: 'mira' });
    expect(gameConfig(room).humans).toEqual(['near0', 'far0']);
    expect(moveSeat(room, 'far0', 'near1')).toBe('near1');
    expect(gameConfig(room).humans).toEqual(['near0', 'near1']);
    expect(moveSeat(room, 'near1', 'near0')).toBe('near1'); // taken
    freeSeat(room, 'near1');
    const seat = room.seats.find((s) => s.id === 'near1')!;
    expect(seat.human).toBe(false);
    expect(seat.name).not.toBe('Bo');
  });

  it('will not switch to singles with three people in, nor share a character', async () => {
    const { createRoom, seatPerson, setFormat, setCharacter } = await import('./room');
    const room = createRoom('ABCD', 'doubles', { name: 'Ann', character: 'ace' });
    seatPerson(room, { name: 'Bo', character: 'mira' });
    seatPerson(room, { name: 'Cy', character: 'theo' });
    expect(setFormat(room, 'singles')).toBe(false);
    expect(room.format).toBe('doubles');
    setCharacter(room, 'far0', 'ace');
    expect(room.seats.find((s) => s.id === 'far0')!.character).toBe('mira');
  });
});
