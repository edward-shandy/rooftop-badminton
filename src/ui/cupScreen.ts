// The Cup page. Before a cup: the setup (singles or doubles, how many entrants, match
// length, how strong the computer is). During one: the draw, a knockout tree with every
// entrant's portraits, seeds and game scores, the matches on other courts counting up
// live, your next match lit up, and what to do next in the dock at the bottom. On a
// laptop the rounds sit side by side; on a phone they scroll sideways, a round a screen.

import { cupMax, CUP_MIN, drawSize, entrantOf, roundName, type Cup, type CupMatch, type CupRivals, type CupSetup, type Entrant, type LiveScore } from '../game/cup';
import type { Level } from '../game/game';
import { T } from './strings';

/** What the dock offers. */
export type CupAction =
  | { kind: 'play'; round: string; rival: string }
  | { kind: 'simulating' }
  | { kind: 'out' }
  | { kind: 'watching' }
  | { kind: 'done'; youWon: boolean; champion: string }
  // Online: the server starts matches on its own.
  | { kind: 'starting'; round: string; rival: string; seconds: number }
  | { kind: 'waiting' }
  | { kind: 'outOnline' }
  | { kind: 'spectating' }
  | { kind: 'doneOnline'; youWon: boolean; champion: string };

export type { LiveScore };

export class CupScreen {
  private readonly el: HTMLElement;
  private readonly setupEl: HTMLElement;
  private readonly drawEl: HTMLElement;
  private readonly dock: HTMLElement;
  private readonly info: HTMLElement;
  private readonly leaveBtn: HTMLButtonElement;
  private setup: CupSetup | null = null;
  private pictures: Record<string, string> = {};
  onStart: (setup: CupSetup) => void = () => {};
  onPlay: () => void = () => {};
  onSkip: () => void = () => {};
  onWatch: () => void = () => {};
  onNew: () => void = () => {};
  onLeave: () => void = () => {};
  onBack: () => void = () => {};
  /** Online: back from a finished cup to the room. */
  onRoom: () => void = () => {};

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="cup" hidden>
        <header class="cup-top">
          <button type="button" class="room-back" data-act="back">‹ ${T.home}</button>
          <h2 class="cup-title">🏆 ${T.cup}</h2>
          <span class="cup-info"></span>
          <button type="button" class="cup-leave" data-act="leave" hidden>${T.leaveCup}</button>
        </header>
        <section class="cup-setup" hidden><div class="cup-card"></div></section>
        <section class="cup-draw" hidden></section>
        <footer class="cup-dock" hidden></footer>
      </div>`,
    );
    this.el = root.querySelector('.cup')!;
    this.setupEl = this.el.querySelector('.cup-setup')!;
    this.drawEl = this.el.querySelector('.cup-draw')!;
    this.dock = this.el.querySelector('.cup-dock')!;
    this.info = this.el.querySelector('.cup-info')!;
    this.leaveBtn = this.el.querySelector('.cup-leave')!;
    this.el.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      const act = el.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'back') this.onBack();
      else if (act === 'leave') {
        if (confirm(T.leaveCupConfirm)) this.onLeave();
      } else if (act === 'play') this.onPlay();
      else if (act === 'skip') this.onSkip();
      else if (act === 'watch') this.onWatch();
      else if (act === 'new') this.onNew();
      else if (act === 'room') this.onRoom();
      else if (act === 'start' && this.setup) this.onStart({ ...this.setup, match: { ...this.setup.match } });
      const s = this.setup;
      const chip = el.closest<HTMLElement>('.chips[data-key] button');
      if (chip && s) {
        const v = chip.dataset.v!;
        const key = chip.parentElement!.dataset.key;
        if (key === 'format') {
          s.format = v as CupSetup['format'];
          s.entrants = Math.min(s.entrants, cupMax(s.format));
        } else if (key === 'length') {
          const [points, bestOf] = v.split('x').map(Number);
          s.match = { pointsToWin: points as 11 | 21, bestOf: bestOf as 1 | 3 };
        } else if (key === 'rivals') s.rivals = v as CupRivals;
        this.renderSetup();
      }
      const step = el.closest<HTMLElement>('[data-step]');
      if (step && s) {
        s.entrants = Math.max(CUP_MIN, Math.min(cupMax(s.format), s.entrants + Number(step.dataset.step)));
        this.renderSetup();
      }
      // Buttons give up focus, so Space stays a shot key.
      el.closest('button')?.blur();
    });
  }

  get visible(): boolean {
    return !this.el.hidden;
  }

  hide(): void {
    this.el.hidden = true;
  }

  /** The setup for a new cup, starting from `setup`. */
  showSetup(setup: CupSetup): void {
    this.setup = { ...setup, match: { ...setup.match } };
    this.el.hidden = false;
    this.setupEl.hidden = false;
    this.drawEl.hidden = true;
    this.dock.hidden = true;
    this.leaveBtn.hidden = true;
    this.info.textContent = '';
    this.renderSetup();
  }

  private renderSetup(): void {
    const s = this.setup!;
    const chips = (key: string, items: [string, string][], on: string) =>
      `<div class="chips" data-key="${key}">${items.map(([v, label]) => `<button type="button" data-v="${v}" class="${v === on ? 'on' : ''}">${label}</button>`).join('')}</div>`;
    const size = drawSize(s.entrants);
    const byes = size - s.entrants;
    // Only the card's contents change, so it does not slide in again on every pick.
    this.setupEl.querySelector('.cup-card')!.innerHTML = `
        <p class="cup-lead">${T.cupLead}</p>
        <div class="menu-row"><span>${T.cupEvent}</span>${chips('format', [['singles', T.singles], ['doubles', T.doubles]], s.format)}</div>
        <div class="menu-row"><span>${s.format === 'doubles' ? T.cupTeams : T.cupPlayers}</span>
          <div class="cup-stepper">
            <button type="button" data-step="-1" aria-label="${T.fewer}" ${s.entrants <= CUP_MIN ? 'disabled' : ''}>−</button>
            <b>${s.entrants}</b>
            <button type="button" data-step="1" aria-label="${T.more}" ${s.entrants >= cupMax(s.format) ? 'disabled' : ''}>+</button>
          </div>
        </div>
        <p class="cup-note">${T.cupDrawNote(size, byes)}</p>
        <div class="menu-row"><span>${T.cupLength}</span>${chips(
          'length',
          [
            ['11x1', T.cupQuick],
            ['21x1', T.cupOneGame],
            ['21x3', T.cupFull],
          ],
          `${s.match.pointsToWin}x${s.match.bestOf}`,
        )}</div>
        <div class="menu-row"><span>${T.cupRivals}</span>${chips(
          'rivals',
          [
            ['mixed', T.cupMixed],
            ['easy', T.level.easy],
            ['normal', T.level.normal],
            ['hard', T.level.hard],
          ],
          s.rivals,
        )}</div>
        <button type="button" class="btn primary cup-go" data-act="start">${T.cupStart}</button>`;
  }

  /** The draw, with live scores of matches on other courts and what to do next. */
  showDraw(cup: Cup, you: string, pictures: Record<string, string>, live: Map<string, LiveScore>, action: CupAction, online = false): void {
    this.pictures = pictures;
    this.el.hidden = false;
    this.setupEl.hidden = true;
    this.drawEl.hidden = false;
    this.dock.hidden = false;
    // Online the cup belongs to the room: Home leaves the room, nobody leaves the cup alone.
    this.leaveBtn.hidden = online || action.kind === 'done';
    const length = cup.match.bestOf === 3 ? T.cupFull : cup.match.pointsToWin === 11 ? T.cupQuick : T.cupOneGame;
    this.info.textContent = `${cup.format === 'doubles' ? T.doubles : T.singles} · ${T.cupEntrantsShort(cup.entrants.length)} · ${length}`;
    this.renderDraw(cup, you, live);
    this.renderDock(action);
  }

  /**
   * Redraws only the cards of matches being played (every few frames while they run). The
   * rest of the draw is left alone, so scrolling it is never interrupted.
   */
  updateLive(cup: Cup, you: string, live: Map<string, LiveScore>): void {
    for (const [id, score] of live) {
      const card = this.drawEl.querySelector<HTMLElement>(`.cup-match[data-id="${id}"]`);
      const m = cup.rounds.flat().find((x) => x.id === id);
      if (card && m) card.outerHTML = this.matchCard(cup, m, you, score);
    }
  }

  private renderDraw(cup: Cup, you: string, live: Map<string, LiveScore>): void {
    const scroll = { x: this.drawEl.scrollLeft, y: this.drawEl.scrollTop };
    const columns = cup.rounds.map(
      (round, r) => `<div class="cup-round${round.some((m) => m.a === you || m.b === you) ? ' yours' : ''}">
          <h3>${roundName(cup, r)}</h3>
          <div class="cup-matches">${round.map((m) => this.matchCard(cup, m, you, live.get(m.id))).join('')}</div>
        </div>`,
    );
    const champ = entrantOf(cup, cup.rounds[cup.rounds.length - 1][0].winner);
    columns.push(
      `<div class="cup-round champion-col"><h3>${T.champion}</h3><div class="cup-matches"><div class="cup-trophy${champ?.id === you ? ' you' : ''}">
        <span class="trophy">🏆</span>${champ ? `${this.faces(champ)}<b>${escapeHtml(champ.name)}</b>` : '<b>?</b>'}</div></div></div>`,
    );
    this.drawEl.innerHTML = `<div class="cup-tree">${columns.join('')}</div>`;
    // Back to where it was scrolled (only if the new content moved it, so a scroll in
    // progress is not cut short).
    if (this.drawEl.scrollLeft !== scroll.x) this.drawEl.scrollLeft = scroll.x;
    if (this.drawEl.scrollTop !== scroll.y) this.drawEl.scrollTop = scroll.y;
  }

  private matchCard(cup: Cup, m: CupMatch, you: string, live: LiveScore | undefined): string {
    const mine = m.a === you || m.b === you;
    const next = mine && !m.winner && m.a && m.b;
    const games = live ? [...live.games, ...(live.current ? [live.current] : [])] : m.games;
    const row = (id: string | null, side: 0 | 1) => {
      const e = entrantOf(cup, id);
      if (!e) {
        const label = m.round === 0 ? T.bye : '';
        return `<div class="cup-row empty"><span class="seed"></span><span class="who">${label}</span></div>`;
      }
      const won = m.winner === e.id;
      const lost = m.winner !== null && !won;
      const scores = games.map((g, i) => `<i class="${live && live.current && i === games.length - 1 ? 'now' : g[side] > g[1 - side] ? 'w' : ''}">${g[side]}</i>`).join('');
      return `<div class="cup-row${won ? ' won' : ''}${lost ? ' lost' : ''}${e.id === you ? ' you' : ''}">
          <span class="seed">${e.seed ?? ''}</span>${this.faces(e)}<span class="who">${escapeHtml(e.name)}${e.human ? '' : ` <small>${levelTag(e.level)}</small>`}</span>
          <span class="scores">${m.bye ? '' : scores}</span>
        </div>`;
    };
    const cls = ['cup-match', mine ? 'mine' : '', next ? 'next' : '', live ? 'live' : '', m.bye ? 'bye' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}" data-id="${m.id}">${row(m.a, 0)}${row(m.b, 1)}</div>`;
  }

  private faces(e: Entrant): string {
    return `<span class="cup-faces">${e.characters.map((c) => `<img alt="" src="${this.pictures[c] ?? ''}" />`).join('')}</span>`;
  }

  /** Changes only the dock (a countdown ticking, say), if what it says changed. */
  setAction(a: CupAction): void {
    const key = JSON.stringify(a);
    if (key !== this.dockKey) this.renderDock(a);
  }

  private dockKey = '';

  private renderDock(a: CupAction): void {
    this.dockKey = JSON.stringify(a);
    let html = '';
    if (a.kind === 'play') html = `<button type="button" class="btn primary cup-play" data-act="play">${T.cupPlay(a.round)} <kbd>Enter</kbd></button><p>${T.cupVs(escapeHtml(a.rival))}</p>`;
    else if (a.kind === 'simulating') html = `<p class="cup-busy">${T.cupOtherCourts}</p><button type="button" class="btn" data-act="skip">${T.cupSkip}</button>`;
    else if (a.kind === 'out') html = `<p>${T.cupOut}</p><button type="button" class="btn primary" data-act="watch">${T.cupWatch}</button><button type="button" class="btn" data-act="new">${T.cupNew}</button>`;
    else if (a.kind === 'watching') html = `<p class="cup-busy">${T.cupOtherCourts}</p><button type="button" class="btn" data-act="skip">${T.cupSkip}</button>`;
    else if (a.kind === 'starting') html = `<p class="cup-busy">${T.cupStartsIn(a.round, a.seconds)}</p><p>${T.cupVs(escapeHtml(a.rival))}</p>`;
    else if (a.kind === 'waiting') html = `<p class="cup-busy">${T.cupWaiting}</p>`;
    else if (a.kind === 'outOnline') html = `<p>${T.cupOutOnline}</p>`;
    else if (a.kind === 'spectating') html = `<p>${T.cupSpectating}</p>`;
    else if (a.kind === 'doneOnline')
      html = `<p class="cup-result${a.youWon ? ' won' : ''}">${a.youWon ? T.cupYouWon : T.cupChampionIs(escapeHtml(a.champion))}</p><button type="button" class="btn primary" data-act="room">${T.backToRoom2}</button>`;
    else html = `<p class="cup-result${a.youWon ? ' won' : ''}">${a.youWon ? T.cupYouWon : T.cupChampionIs(escapeHtml(a.champion))}</p><button type="button" class="btn primary" data-act="new">${T.cupNew}</button><button type="button" class="btn" data-act="back">${T.home}</button>`;
    this.dock.innerHTML = html;
  }
}

function levelTag(level: Level): string {
  return T.level[level];
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
