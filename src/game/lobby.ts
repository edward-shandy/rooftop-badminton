// A cup lobby: friends gathering for an online cup before it starts. One of them is the
// host (the one who made it, then whoever is next if they leave), who sets the cup up and
// starts it once everyone else is ready. In doubles people form teams of two (alone, the
// computer is your partner). The draw is made when the cup starts, by lot, with the
// computer filling every place people do not.
// Pure logic: no DOM or Workers APIs; the server keeps the lobby and the browsers show it.

import { computerEntrants, cupMax, CUP_MIN, type CupSetup, type EntrantSpec } from './cup';
import type { Level } from './game';
import { createRng } from './rng';
import { cleanName, isPerson, PEOPLE } from './room';

export interface LobbyPerson {
  /** Shown to everyone (never the tab id the server knows them by). */
  id: string;
  name: string;
  character: string;
  ready: boolean;
  /** Doubles: the team they are in (two at most). Singles: their own number. */
  team: number;
}

export interface Lobby {
  code: string;
  setup: CupSetup;
  host: string;
  people: LobbyPerson[];
  /** 'open' while gathering, 'playing' once the cup is on. */
  state: 'open' | 'playing';
  nextTeam: number;
}

/** A change someone asks for (checked: it comes off the network). */
export type LobbyEdit =
  | { kind: 'name'; name: string }
  | { kind: 'character'; character: string }
  | { kind: 'ready'; ready: boolean }
  /** Doubles: join a team with a free place, or start a new one. */
  | { kind: 'team'; team: number | 'new' }
  /** Host only. */
  | { kind: 'setup'; setup: Partial<CupSetup> };

/** People who fit: singles one entrant each, doubles two to a team. */
export function lobbyCapacity(setup: CupSetup): number {
  return cupMax(setup.format) * (setup.format === 'doubles' ? 2 : 1);
}

/** The teams in play, each with its people (one or two). */
export function teamsOf(lobby: Lobby): LobbyPerson[][] {
  const teams = new Map<number, LobbyPerson[]>();
  for (const p of lobby.people) teams.set(p.team, [...(teams.get(p.team) ?? []), p]);
  return [...teams.values()];
}

/** Entrants the draw needs at least: one per person in singles, one per team in doubles. */
const entrantsNeeded = (lobby: Lobby) => teamsOf(lobby).length;

export function createLobby(code: string, setup: CupSetup, host: { id: string; name: string; character: string }): Lobby {
  const lobby: Lobby = { code, setup: { ...setup, match: { ...setup.match } }, host: host.id, people: [], state: 'open', nextTeam: 1 };
  joinLobby(lobby, host);
  return lobby;
}

/** Someone joins (on a team of their own); false when the lobby is full. */
export function joinLobby(lobby: Lobby, person: { id: string; name: string; character: string }): boolean {
  if (lobby.people.some((p) => p.id === person.id)) return true;
  const teams = teamsOf(lobby).length;
  if (lobby.people.length >= lobbyCapacity(lobby.setup) || teams >= cupMax(lobby.setup.format)) return false;
  lobby.people.push({ id: person.id, name: cleanName(person.name), character: '', ready: false, team: lobby.nextTeam++ });
  setCharacter(lobby, person.id, person.character, true);
  lobby.setup.entrants = Math.max(lobby.setup.entrants, entrantsNeeded(lobby));
  return true;
}

/** Someone leaves: their place goes; the next person becomes host if it was the host. False once nobody is left. */
export function leaveLobby(lobby: Lobby, id: string): boolean {
  lobby.people = lobby.people.filter((p) => p.id !== id);
  if (lobby.people.length === 0) return false;
  if (lobby.host === id) {
    lobby.host = lobby.people[0].id;
    lobby.people[0].ready = false;
  }
  return true;
}

function setCharacter(lobby: Lobby, id: string, character: string, fallback: boolean): void {
  const me = lobby.people.find((p) => p.id === id);
  if (!me) return;
  const worn = new Set(lobby.people.filter((p) => p !== me).map((p) => p.character));
  if (isPerson(character) && !worn.has(character)) me.character = character;
  else if (fallback || !me.character) me.character = PEOPLE.find((p) => !worn.has(p.id))?.id ?? PEOPLE[0].id;
}

/** Everyone gets ready again (the cup changed under them). */
function unready(lobby: Lobby): void {
  for (const p of lobby.people) p.ready = false;
}

/** Applies an edit from person `by`; returns whether anything changed. */
export function applyLobbyEdit(lobby: Lobby, by: string, edit: LobbyEdit): boolean {
  const me = lobby.people.find((p) => p.id === by);
  if (!me || lobby.state !== 'open') return false;
  const e = edit as Partial<Record<string, unknown>>;
  switch (edit?.kind) {
    case 'name':
      if (typeof e.name !== 'string') return false;
      if (cleanName(e.name.slice(0, 64)) === me.name) return false;
      me.name = cleanName(e.name.slice(0, 64));
      return true;
    case 'character':
      if (typeof e.character !== 'string') return false;
      setCharacter(lobby, by, e.character, false);
      return true;
    case 'ready':
      // The host starts the cup instead of getting ready.
      if (by === lobby.host || me.ready === (e.ready === true)) return false;
      me.ready = e.ready === true;
      return true;
    case 'team': {
      if (lobby.setup.format !== 'doubles') return false;
      const mates = (team: number) => lobby.people.filter((p) => p.team === team && p !== me);
      if (e.team === 'new') {
        if (mates(me.team).length === 0) return false; // already on their own
        if (teamsOf(lobby).length >= cupMax('doubles')) return false;
        for (const p of mates(me.team)) p.ready = false;
        me.team = lobby.nextTeam++;
      } else {
        const team = Number(e.team);
        if (!lobby.people.some((p) => p.team === team) || team === me.team || mates(team).length >= 2) return false;
        for (const p of [...mates(me.team), ...mates(team)]) p.ready = false;
        me.team = team;
      }
      me.ready = false;
      lobby.setup.entrants = Math.max(lobby.setup.entrants, entrantsNeeded(lobby));
      return true;
    }
    case 'setup': {
      if (by !== lobby.host || !e.setup || typeof e.setup !== 'object') return false;
      const s = e.setup as Partial<CupSetup>;
      const setup = lobby.setup;
      if (s.format === 'singles' || s.format === 'doubles') {
        if (s.format !== setup.format) {
          // Singles: everyone on their own. Doubles: still everyone on their own, to pair up.
          if (s.format === 'singles' && lobby.people.length > cupMax('singles')) return false;
          setup.format = s.format;
          for (const p of lobby.people) p.team = lobby.nextTeam++;
        }
      }
      if (typeof s.entrants === 'number' && Number.isInteger(s.entrants)) setup.entrants = s.entrants;
      if (s.match && (s.match.pointsToWin === 11 || s.match.pointsToWin === 21) && (s.match.bestOf === 1 || s.match.bestOf === 3)) {
        setup.match = { pointsToWin: s.match.pointsToWin, bestOf: s.match.bestOf };
      }
      if (s.rivals === 'mixed' || s.rivals === 'easy' || s.rivals === 'normal' || s.rivals === 'hard') setup.rivals = s.rivals;
      setup.entrants = Math.max(CUP_MIN, entrantsNeeded(lobby), Math.min(cupMax(setup.format), setup.entrants));
      unready(lobby);
      return true;
    }
    default:
      return false;
  }
}

/** How many of those who must get ready (everyone but the host) are. */
export function readiness(lobby: Lobby): { ready: number; of: number } {
  const others = lobby.people.filter((p) => p.id !== lobby.host);
  return { ready: others.filter((p) => p.ready).length, of: others.length };
}

/** The host may start once everyone else is ready. */
export function canStart(lobby: Lobby, by: string): boolean {
  const r = readiness(lobby);
  return lobby.state === 'open' && by === lobby.host && r.ready === r.of;
}

/**
 * The cup's entrants: each team of people (a doubles team of one gets a computer partner
 * in a character nobody wears), then computer entrants up to the cup's size. `members`
 * says which person plays each place of each entrant, by slot.
 */
export function lobbyEntrants(lobby: Lobby, seed: number): { specs: EntrantSpec[]; members: Record<string, string[]> } {
  const rng = createRng(seed ^ 0x10bb1e);
  const doubles = lobby.setup.format === 'doubles';
  const taken = lobby.people.map((p) => p.character);
  const specs: EntrantSpec[] = [];
  const members: Record<string, string[]> = {};
  const partnerLevel: Level = lobby.setup.rivals === 'hard' ? 'hard' : 'normal';
  for (const team of teamsOf(lobby)) {
    const id = `team:${team[0].team}`;
    const characters = team.map((p) => p.character);
    const names = team.map((p) => p.name || 'Player');
    if (doubles && team.length === 1) {
      const partner = computerEntrants(1, 1, [...taken, ...specs.flatMap((s) => s.characters)], 'normal', rng)[0];
      characters.push(partner.characters[0]);
      names.push(partner.name);
    }
    specs.push({ id, name: names.join(' & '), characters, human: true, level: partnerLevel });
    members[id] = team.map((p) => p.id);
  }
  const per = doubles ? 2 : 1;
  const n = Math.max(CUP_MIN, specs.length, Math.min(cupMax(lobby.setup.format), lobby.setup.entrants));
  const used = [...taken, ...specs.flatMap((s) => s.characters)];
  return { specs: [...specs, ...computerEntrants(n - specs.length, per, used, lobby.setup.rivals, rng)], members };
}
