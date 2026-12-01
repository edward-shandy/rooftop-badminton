// The room screen, between the start menu and a match: the room code, both teams' seats
// (you, and the computer at a level of your choosing in every other seat), the match
// settings, the character look, and your name and character.

import type { Format, Level } from '../game/game';
import { PEOPLE, type Room, type SeatId } from '../game/room';
import { STYLE_NAMES, STYLES, type StyleName } from '../render/character';
import { T } from './strings';

const LEVELS: Level[] = ['easy', 'normal', 'hard'];

/** What the player changed; the caller applies it to the room and redraws. */
export type RoomEdit =
  | { kind: 'format'; format: Format }
  | { kind: 'level'; seat: SeatId; level: Level }
  | { kind: 'points'; points: 11 | 21 }
  | { kind: 'bestOf'; bestOf: 1 | 3 }
  | { kind: 'style'; style: StyleName }
  | { kind: 'name'; name: string }
  | { kind: 'character'; character: string };

export class RoomScreen {
  private readonly el: HTMLElement;
  private readonly title: HTMLElement;
  private readonly code: HTMLElement;
  private readonly teams: Record<'near' | 'far', HTMLElement>;
  private readonly people: HTMLElement;
  private readonly nameInput: HTMLInputElement;
  private pictures: Record<string, string> = {};
  onEdit: (edit: RoomEdit) => void = () => {};
  onStart: () => void = () => {};
  onBack: () => void = () => {};

  constructor(root: HTMLElement) {
    const chips = (key: string, items: [string, string][]) =>
      `<div class="chips" data-key="${key}">${items.map(([v, label]) => `<button type="button" data-v="${v}">${label}</button>`).join('')}</div>`;
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="room" hidden>
        <div class="room-card">
          <header class="room-head">
            <button type="button" class="room-back" data-act="back">‹ ${T.backToMenu}</button>
            <h2 class="room-title"></h2>
            <span class="room-code" title="${T.roomNote}">${T.room} <b></b></span>
          </header>
          ${chips('format', [['singles', T.singles], ['doubles', T.doubles]])}
          <div class="room-teams">
            <section class="team near"><h3>${T.yourTeam}</h3><div class="seats"></div></section>
            <span class="vs">VS</span>
            <section class="team far"><h3>${T.rivals}</h3><div class="seats"></div></section>
          </div>
          <div class="room-you">
            <label class="room-name"><span>${T.yourName}</span><input type="text" maxlength="12" autocomplete="nickname" spellcheck="false" placeholder="${T.namePlaceholder}" /></label>
            <span class="room-label">${T.yourCharacter}</span>
            <div class="people" role="radiogroup" aria-label="${T.yourCharacter}"></div>
          </div>
          <div class="room-settings">
            <div class="menu-row"><span>${T.pointsPerGame}</span>${chips('points', [['11', '11'], ['21', '21']])}</div>
            <div class="menu-row"><span>${T.games}</span>${chips('bestOf', [['1', T.oneGame], ['3', T.bestOf3]])}</div>
            <div class="menu-row"><span>${T.look}</span>${chips('style', STYLE_NAMES.map((s) => [s, STYLES[s].label]))}</div>
          </div>
          <div class="menu-actions">
            <button type="button" class="btn primary" data-act="start">${T.start} <kbd>Enter</kbd></button>
          </div>
          <p class="room-note">${T.roomNote}</p>
        </div>
      </div>`,
    );
    this.el = root.querySelector('.room')!;
    this.title = this.el.querySelector('.room-title')!;
    this.code = this.el.querySelector('.room-code b')!;
    this.teams = { near: this.el.querySelector('.team.near .seats')!, far: this.el.querySelector('.team.far .seats')! };
    this.people = this.el.querySelector('.people')!;
    this.nameInput = this.el.querySelector('.room-name input')!;

    this.people.innerHTML = PEOPLE.map(
      (p) => `<button type="button" class="person" role="radio" data-person="${p.id}" aria-label="${p.name}"><img alt="" /><span>${p.name}</span></button>`,
    ).join('');

    this.el.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      const button = el.closest('button');
      const act = el.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'back') this.onBack();
      if (act === 'start') this.onStart();
      const person = el.closest<HTMLElement>('[data-person]')?.dataset.person;
      if (person) this.onEdit({ kind: 'character', character: person });
      const level = el.closest<HTMLElement>('[data-level]');
      if (level) this.onEdit({ kind: 'level', seat: level.dataset.seat as SeatId, level: level.dataset.level as Level });
      const chip = el.closest<HTMLElement>('.chips[data-key] button');
      if (chip) {
        const key = chip.parentElement!.dataset.key;
        const v = chip.dataset.v!;
        if (key === 'format') this.onEdit({ kind: 'format', format: v as Format });
        if (key === 'points') this.onEdit({ kind: 'points', points: Number(v) as 11 | 21 });
        if (key === 'bestOf') this.onEdit({ kind: 'bestOf', bestOf: Number(v) as 1 | 3 });
        if (key === 'style') this.onEdit({ kind: 'style', style: v as StyleName });
      }
      // Keep Space a shot key: buttons give up focus once used.
      if (button && !button.closest('.room-name')) button.blur();
    });
    this.nameInput.addEventListener('input', () => this.onEdit({ kind: 'name', name: this.nameInput.value }));
    this.nameInput.addEventListener('keydown', (e) => {
      e.stopPropagation(); // typing is not playing
      if (e.key === 'Enter') this.nameInput.blur();
    });
  }

  get visible(): boolean {
    return !this.el.hidden;
  }

  get typing(): boolean {
    return document.activeElement === this.nameInput;
  }

  show(room: Room, style: StyleName, pictures: Record<string, string>): void {
    this.el.hidden = false;
    this.update(room, style, pictures);
  }

  hide(): void {
    this.el.hidden = true;
    if (this.typing) this.nameInput.blur();
  }

  /** Redraws everything from the room. */
  update(room: Room, style: StyleName, pictures: Record<string, string>): void {

    if (pictures !== this.pictures) {
      this.pictures = pictures;
      this.people.querySelectorAll<HTMLElement>('[data-person]').forEach((b) => {
        const src = pictures[b.dataset.person!];
        const img = b.querySelector('img')!;
        if (src && img.src !== src) img.src = src;
      });
    }
    this.el.classList.toggle('doubles', room.format === 'doubles');
    this.title.textContent = room.format === 'doubles' ? `${T.doubles} 2v2` : `${T.singles} 1v1`;
    this.code.textContent = room.code;
    const you = room.seats.find((s) => s.human)!;
    for (const side of ['near', 'far'] as const) {
      this.teams[side].innerHTML = room.seats
        .filter((s) => s.side === side)
        .map((s) => {
          const tag = s.human
            ? `<span class="seat-tag you">${T.youTag}</span>`
            : `<div class="seat-levels" role="radiogroup">${LEVELS.map(
                (l) =>
                  `<button type="button" data-seat="${s.id}" data-level="${l}" class="${s.level === l ? 'on' : ''}" aria-pressed="${s.level === l}">${T.level[l]}</button>`,
              ).join('')}</div>`;
          const name = s.human ? s.name || T.namePlaceholder : `${s.name} <small>${T.cpuTag}</small>`;
          return `<div class="seat${s.human ? ' mine' : ''}"><img alt="" src="${this.pictures[s.character] ?? ''}" /><div class="seat-info"><b>${name}</b>${tag}</div></div>`;
        })
        .join('');
    }
    const on = (key: string, v: string) =>
      this.el.querySelectorAll<HTMLElement>(`.chips[data-key="${key}"] button`).forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    on('format', room.format);
    on('points', String(room.pointsToWin));
    on('bestOf', String(room.bestOf));
    on('style', style);
    this.people.querySelectorAll<HTMLElement>('[data-person]').forEach((b) => {
      const mine = b.dataset.person === you.character;
      b.classList.toggle('on', mine);
      b.setAttribute('aria-checked', String(mine));
    });
    if (!this.typing) this.nameInput.value = you.name;
  }
}
