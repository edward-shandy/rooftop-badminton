import { describe, expect, it } from 'vitest';
import { DEFAULT_CUP } from './cup';
import { applyLobbyEdit, canStart, createLobby, joinLobby, leaveLobby, lobbyEntrants, readiness, teamsOf } from './lobby';

const setup = (format: 'singles' | 'doubles' = 'singles', entrants = 8) => ({ ...DEFAULT_CUP, format, entrants, match: { ...DEFAULT_CUP.match } });

describe('Cup lobbies', () => {
  it('starts once everyone but the host is ready, and anything the host changes asks again', () => {
    const lobby = createLobby('ABCD', setup(), { id: 'a', name: 'Ann', character: 'cat' });
    expect(canStart(lobby, 'a')).toBe(true); // alone: nobody to wait for
    joinLobby(lobby, { id: 'b', name: 'Bo', character: 'cat' });
    expect(lobby.people[1].character).not.toBe('cat'); // taken by Ann
    expect(canStart(lobby, 'a')).toBe(false);
    expect(applyLobbyEdit(lobby, 'b', { kind: 'ready', ready: true })).toBe(true);
    expect(applyLobbyEdit(lobby, 'b', { kind: 'ready', ready: true })).toBe(false); // nothing new to tell anyone
    expect(readiness(lobby)).toEqual({ ready: 1, of: 1 });
    expect(canStart(lobby, 'b')).toBe(false); // only the host starts
    expect(canStart(lobby, 'a')).toBe(true);
    applyLobbyEdit(lobby, 'a', { kind: 'setup', setup: { rivals: 'hard' } });
    expect(lobby.people[1].ready).toBe(false);
    expect(applyLobbyEdit(lobby, 'b', { kind: 'setup', setup: { rivals: 'easy' } })).toBe(false);
  });

  it('hands the lobby to the next person when the host leaves, and ends when nobody is left', () => {
    const lobby = createLobby('ABCD', setup(), { id: 'a', name: 'Ann', character: 'cat' });
    joinLobby(lobby, { id: 'b', name: 'Bo', character: 'ace' });
    expect(leaveLobby(lobby, 'a')).toBe(true);
    expect(lobby.host).toBe('b');
    expect(leaveLobby(lobby, 'b')).toBe(false);
  });

  it('pairs people into doubles teams, two at most, and alone with a computer partner', () => {
    const lobby = createLobby('ABCD', setup('doubles', 4), { id: 'a', name: 'Ann', character: 'cat' });
    joinLobby(lobby, { id: 'b', name: 'Bo', character: 'ace' });
    joinLobby(lobby, { id: 'c', name: 'Cy', character: 'mira' });
    expect(teamsOf(lobby)).toHaveLength(3);
    const annTeam = lobby.people[0].team;
    expect(applyLobbyEdit(lobby, 'b', { kind: 'team', team: annTeam })).toBe(true);
    expect(applyLobbyEdit(lobby, 'c', { kind: 'team', team: annTeam })).toBe(false); // full
    expect(teamsOf(lobby)).toHaveLength(2);
    const { specs, members } = lobbyEntrants(lobby, 5);
    expect(specs).toHaveLength(4);
    const ours = specs.find((s) => members[s.id]?.includes('a'))!;
    expect(ours.characters).toEqual(['cat', 'ace']);
    expect(members[ours.id]).toEqual(['a', 'b']);
    const cy = specs.find((s) => members[s.id]?.includes('c'))!;
    expect(cy.characters).toHaveLength(2); // Cy and a computer partner
    const all = specs.flatMap((s) => s.characters);
    expect(new Set(all).size).toBe(all.length);
    // Off on her own again.
    expect(applyLobbyEdit(lobby, 'b', { kind: 'team', team: 'new' })).toBe(true);
    expect(teamsOf(lobby)).toHaveLength(3);
  });

  it('grows the draw to fit everyone, and refuses people past the largest draw', () => {
    const lobby = createLobby('ABCD', setup('singles', 2), { id: 'p0', name: 'P0', character: 'cat' });
    for (let i = 1; i < 16; i++) expect(joinLobby(lobby, { id: `p${i}`, name: `P${i}`, character: '' })).toBe(true);
    expect(lobby.setup.entrants).toBe(16);
    expect(joinLobby(lobby, { id: 'p16', name: 'P16', character: '' })).toBe(false);
    applyLobbyEdit(lobby, 'p0', { kind: 'setup', setup: { entrants: 4 } });
    expect(lobby.setup.entrants).toBe(16); // never fewer places than people
  });

  it('turns people in singles into entrants of their own, with the computer filling the rest', () => {
    const lobby = createLobby('ABCD', setup('singles', 6), { id: 'a', name: 'Ann', character: 'cat' });
    joinLobby(lobby, { id: 'b', name: 'Bo', character: 'ace' });
    const { specs, members } = lobbyEntrants(lobby, 1);
    expect(specs).toHaveLength(6);
    expect(specs.filter((s) => s.human)).toHaveLength(2);
    expect(Object.values(members)).toEqual([['a'], ['b']]);
  });
});
