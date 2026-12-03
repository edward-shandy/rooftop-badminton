// The room screen, between the start menu and a match: the room code and invite link, both
// teams' seats (you, friends who joined, and the computer at a level of your choosing in
// every other seat), the match settings, and your name and character. Your team is always
// the one on the left, whichever side of the net it plays.

import type { Format, Level } from '../game/game';
import { PEOPLE, type Room, type RoomEdit, type SeatId } from '../game/room';
import { T } from './strings';

const LEVELS: Level[] = ['easy', 'normal', 'hard'];

export type { RoomEdit };

export class RoomScreen {
  private readonly el: HTMLElement;
  private readonly title: HTMLElement;
  private readonly code: HTMLElement;
  private readonly teams: Record<'near' | 'far', HTMLElement>;
  private readonly people: HTMLElement;
  private readonly picked: HTMLElement;
  private readonly nameInput: HTMLInputElement;
  private readonly startBtn: HTMLButtonElement;
  private readonly note: HTMLElement;
  private readonly copyBtn: HTMLButtonElement;
  private pictures: Record<string, string> = {};
  /** Your seat in the room. */
  private you: SeatId = 'near0';
  /** Offline (this browser only), connecting to the server, or online. */
  private status: 'offline' | 'connecting' | 'online' = 'offline';
  private room: Room | null = null;
  onEdit: (edit: RoomEdit) => void = () => {};
  onCopy: () => void = () => {};
  onStart: () => void = () => {};
  onBack: () => void = () => {};

  constructor(root: HTMLElement) {
    const chips = (key: string, items: [string, string][]) =>
      `<div class="chips" data-key="${key}">${items.map(([v, label]) => `<button type="button" data-v="${v}">${label}</button>`).join('')}</div>`;
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="room" hidden>
        <header class="room-top">
          <button type="button" class="room-back" data-act="back">‹ ${T.home}</button>
          <div class="room-heading">
            <h2 class="room-title"></h2>
            ${chips('format', [['singles', T.singles], ['doubles', T.doubles]])}
            <div class="room-mode" hidden>${chips('mode', [['match', T.oneMatch], ['cup', `🏆 ${T.cup}`]])}</div>
          </div>
          <div class="room-share">
            <span class="room-code" title="${T.roomNote}">${T.room} <b></b></span>
            <button type="button" class="room-copy" data-act="copy" hidden>${T.copyInvite}</button>
          </div>
        </header>
        <div class="room-panels">
          <section class="room-side near">
            <h3 class="room-near-title">${T.yourTeam}</h3>
            <div class="seats"></div>
            <label class="room-name"><span>${T.yourName}</span><input type="text" maxlength="12" autocomplete="nickname" spellcheck="false" placeholder="${T.namePlaceholder}" /></label>
          </section>
          <section class="room-side far">
            <h3 class="room-far-title">${T.rivals}</h3>
            <div class="seats"></div>
            <div class="room-settings match-settings">
              <div class="menu-row"><span>${T.pointsPerGame}</span>${chips('points', [['11', '11'], ['21', '21']])}</div>
              <div class="menu-row"><span>${T.games}</span>${chips('bestOf', [['1', T.oneGame], ['3', T.bestOf3]])}</div>
            </div>
            <div class="room-settings cup-settings" hidden>
              <div class="menu-row"><span class="cup-count-label">${T.cupPlayers}</span>
                <div class="cup-stepper"><button type="button" data-cupstep="-1" aria-label="${T.fewer}">−</button><b class="cup-count"></b><button type="button" data-cupstep="1" aria-label="${T.more}">+</button></div>
              </div>
              <div class="menu-row"><span>${T.cupLength}</span>${chips('cupLength', [['11x1', T.cupQuick], ['21x1', T.cupOneGame], ['21x3', T.cupFull]])}</div>
              <div class="menu-row"><span>${T.cupRivals}</span>${chips('cupRivals', [['mixed', T.cupMixed], ['easy', T.level.easy], ['normal', T.level.normal], ['hard', T.level.hard]])}</div>
            </div>
          </section>
          <section class="room-dock">
            <div class="room-dock-head"><span class="room-label">${T.yourCharacter}</span><b class="room-picked"></b></div>
            <div class="people" role="radiogroup" aria-label="${T.yourCharacter}"></div>
            <div class="room-go">
              <button type="button" class="btn primary room-start" data-act="start">${T.start} <kbd>Enter</kbd></button>
              <p class="room-note">${T.roomNote}</p>
            </div>
          </section>
        </div>
      </div>`,
    );
    this.el = root.querySelector('.room')!;
    this.title = this.el.querySelector('.room-title')!;
    this.code = this.el.querySelector('.room-code b')!;
    this.teams = { near: this.el.querySelector('.room-side.near .seats')!, far: this.el.querySelector('.room-side.far .seats')! };
    this.picked = this.el.querySelector('.room-picked')!;
    this.people = this.el.querySelector('.people')!;
    this.nameInput = this.el.querySelector('.room-name input')!;
    this.startBtn = this.el.querySelector('.room-start')!;
    this.note = this.el.querySelector('.room-note')!;
    this.copyBtn = this.el.querySelector('.room-copy')!;

    this.people.innerHTML = PEOPLE.map(
      (p) => `<button type="button" class="person" role="radio" data-person="${p.id}" aria-label="${p.name}"><img alt="" /><span>${p.name}</span></button>`,
    ).join('');

    this.el.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      const button = el.closest('button');
      const act = el.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'back') this.onBack();
      if (act === 'start' && !this.startBtn.disabled) this.onStart();
      if (act === 'copy') this.onCopy();
      const sit = el.closest<HTMLElement>('[data-sit]')?.dataset.sit;
      if (sit) this.onEdit({ kind: 'seat', seat: sit as SeatId });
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
        if (key === 'mode') this.onEdit({ kind: 'mode', mode: v as 'match' | 'cup' });
        if (key === 'cupRivals') this.onEdit({ kind: 'cupRivals', rivals: v as 'mixed' | Level });
        if (key === 'cupLength') {
          const [points, bestOf] = v.split('x').map(Number);
          this.onEdit({ kind: 'cupLength', pointsToWin: points as 11 | 21, bestOf: bestOf as 1 | 3 });
        }
      }
      const step = el.closest<HTMLElement>('[data-cupstep]');
      if (step && this.room?.cup) this.onEdit({ kind: 'cupEntrants', entrants: this.room.cup.entrants + Number(step.dataset.cupstep) });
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

  show(room: Room, pictures: Record<string, string>, you: SeatId = this.you): void {
    this.el.hidden = false;
    this.update(room, pictures, you);
  }

  /** Whether Start can be pressed: not while a match is on, or while connecting. */
  get canStart(): boolean {
    return !this.startBtn.disabled;
  }

  /** Online status, shown under Start; the invite link only works online. */
  setStatus(status: 'offline' | 'connecting' | 'online'): void {
    this.status = status;
    if (this.room) this.update(this.room, this.pictures);
  }

  /** Says the invite link was copied, for a moment. */
  copied(): void {
    this.copyBtn.textContent = T.copied;
    setTimeout(() => (this.copyBtn.textContent = T.copyInvite), 1600);
  }

  hide(): void {
    this.el.hidden = true;
    if (this.typing) this.nameInput.blur();
  }

  /** Redraws everything from the room. */
  update(room: Room, pictures: Record<string, string>, you: SeatId = this.you): void {
    this.room = room;
    this.you = you;

    {
      this.pictures = pictures;
      this.people.querySelectorAll<HTMLElement>('[data-person]').forEach((b) => {
        const src = pictures[b.dataset.person!];
        const img = b.querySelector('img')!;
        if (src && img.src !== src) img.src = src;
      });
    }
    this.el.classList.toggle('doubles', room.format === 'doubles');
    const cup = room.mode === 'cup';
    const singlesCup = cup && room.format === 'singles';
    this.title.textContent = cup ? `${T.cup} · ${room.format === 'doubles' ? T.doubles : T.singles}` : room.format === 'doubles' ? `${T.doubles} 2v2` : `${T.singles} 1v1`;
    this.code.textContent = room.code;
    const mine = room.seats.find((s) => s.id === you) ?? room.seats[0];
    const online = this.status === 'online';
    // One match or a cup: online only (a cup on your own is on the home screen).
    this.el.querySelector<HTMLElement>('.room-mode')!.hidden = !online;
    this.el.querySelector<HTMLElement>('.match-settings')!.hidden = cup;
    this.el.querySelector<HTMLElement>('.cup-settings')!.hidden = !cup;
    // A singles cup's seats are four places in the draw, not two teams.
    this.el.querySelector('.room-near-title')!.textContent = singlesCup ? T.cupPlayers : cup ? T.yourTeam : T.yourTeam;
    this.el.querySelector('.room-far-title')!.textContent = singlesCup ? '' : cup ? T.otherTeam : T.rivals;
    if (room.cup) {
      const max = room.format === 'doubles' ? 12 : 16;
      const people = room.format === 'doubles' ? new Set(room.seats.filter((s) => s.human).map((s) => s.side)).size : room.seats.filter((s) => s.human).length;
      this.el.querySelector('.cup-count')!.textContent = String(Math.max(room.cup.entrants, people, 2));
      this.el.querySelector('.cup-count-label')!.textContent = room.format === 'doubles' ? T.cupTeams : T.cupPlayers;
      this.el.querySelector<HTMLButtonElement>('[data-cupstep="-1"]')!.disabled = room.cup.entrants <= Math.max(2, people);
      this.el.querySelector<HTMLButtonElement>('[data-cupstep="1"]')!.disabled = room.cup.entrants >= max;
    }
    // Your team on the left: the near side, or the far side for its players online.
    const order = mine.side === 'near' ? (['near', 'far'] as const) : (['far', 'near'] as const);
    order.forEach((side, i) => {
      const panel = this.teams[i === 0 ? 'near' : 'far'];
      panel.innerHTML = room.seats
        .filter((s) => s.side === side)
        .map((s) => {
          const me = s.id === you;
          let tag: string;
          if (me) tag = `<span class="seat-tag you">${T.youTag}</span>`;
          else if (s.human) tag = `<span class="seat-tag">${T.playerTag}</span>`;
          else if (singlesCup) {
            // An empty place in a singles cup: nobody plays it, the computer entrants are extra.
            tag = online && !room.playing ? `<button type="button" class="seat-sit" data-sit="${s.id}">${T.sitHere}</button>` : '';
          } else {
            tag = `<div class="seat-levels" role="radiogroup">${LEVELS.map(
              (l) =>
                `<button type="button" data-seat="${s.id}" data-level="${l}" class="${s.level === l ? 'on' : ''}" aria-pressed="${s.level === l}">${T.level[l]}</button>`,
            ).join('')}</div>`;
            if (online && !room.playing) tag += `<button type="button" class="seat-sit" data-sit="${s.id}">${T.sitHere}</button>`;
          }
          if (singlesCup && !s.human) return `<div class="seat open"><span class="seat-empty">+</span><div class="seat-info"><b>${T.openPlace}</b>${tag}</div></div>`;
          const name = s.human ? escapeHtml(s.name) || T.namePlaceholder : `${escapeHtml(s.name)} <small>${T.cpuTag}</small>`;
          return `<div class="seat${me ? ' mine' : s.human ? ' friend' : ''}"><img alt="" src="${this.pictures[s.character] ?? ''}" /><div class="seat-info"><b>${name}</b>${tag}</div></div>`;
        })
        .join('');
    });
    this.copyBtn.hidden = !online;
    this.startBtn.disabled = this.status === 'connecting' || !!room.playing;
    const people = room.seats.filter((s) => s.human).length;
    this.note.textContent = room.playing
      ? T.matchOn
      : this.status === 'connecting'
        ? T.roomConnecting
        : this.status === 'offline'
          ? T.roomOffline
          : people > 1 || cup
            ? cup
              ? T.startAllCup
              : T.startAll
            : T.roomNote;
    const on = (key: string, v: string) =>
      this.el.querySelectorAll<HTMLElement>(`.chips[data-key="${key}"] button`).forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    on('format', room.format);
    on('points', String(room.pointsToWin));
    on('bestOf', String(room.bestOf));
    on('mode', room.mode ?? 'match');
    if (room.cup) {
      on('cupLength', `${room.cup.match.pointsToWin}x${room.cup.match.bestOf}`);
      on('cupRivals', room.cup.rivals);
    }
    this.startBtn.innerHTML = `${cup ? T.startCup : T.start} <kbd>Enter</kbd>`;
    this.people.querySelectorAll<HTMLButtonElement>('[data-person]').forEach((b) => {
      const id = b.dataset.person;
      const picked = id === mine.character;
      b.classList.toggle('on', picked);
      b.setAttribute('aria-checked', String(picked));
      // A character another person in the room wears cannot be picked.
      const worn = room.seats.some((s) => s.human && s.id !== you && s.character === id);
      b.disabled = worn;
    });
    if (!this.typing) this.nameInput.value = mine.name;
    this.picked.textContent = PEOPLE.find((p) => p.id === mine.character)?.name ?? '';
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
