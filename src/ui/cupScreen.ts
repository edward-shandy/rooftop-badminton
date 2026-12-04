// The Cup page. Before a cup: the setup, a page of its own (on a laptop three columns: the
// cup and who you play as, the choices as big cards, and a live preview of the draw with
// its seeds and byes; on a phone the same stacked, with Make the draw kept at the bottom). During one: the draw, a knockout tree with every
// entrant's portraits, seeds and game scores, the matches on other courts counting up
// live, your next match lit up, and what to do next in the dock at the bottom. On a
// laptop the rounds sit side by side; on a phone they scroll sideways, a round a screen.

import { createCup, cupMax, CUP_MIN, drawSize, entrantOf, roundName, seedCount, type Cup, type CupMatch, type CupRivals, type CupSetup, type Entrant, type LiveScore } from '../game/cup';
import type { Level } from '../game/game';
import { readiness, teamsOf, type Lobby, type LobbyEdit } from '../game/lobby';
import { PEOPLE } from '../game/room';
import { T } from './strings';

/** What the dock offers. */
export type CupAction =
  | { kind: 'play'; round: string; rival: string }
  | { kind: 'simulating' }
  | { kind: 'out' }
  | { kind: 'watching' }
  | { kind: 'done'; youWon: boolean; champion: string }
  // Online: the server starts matches on its own.
  | { kind: 'starting'; round: string; rival: string; seconds: number; ready: [number, number]; youReady: boolean }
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
  /** Back to the cup you have going on your own. */
  onResume: () => void = () => {};
  /** Online: open a lobby for this cup, copy its invite, change it, start it, and get ready for a match. */
  onCreateLobby: (setup: CupSetup) => void = () => {};
  onCopy: () => void = () => {};
  onLobbyEdit: (edit: LobbyEdit) => void = () => {};
  onLobbyStart: () => void = () => {};
  onMatchReady: () => void = () => {};
  private readonly lobbyEl: HTMLElement;
  private readonly nameInput: HTMLInputElement;
  /** Setup: a cup on your own, or with friends online. */
  private online = false;
  private lobby: Lobby | null = null;
  private lobbyYou: string | null = null;

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="cup" hidden>
        <header class="cup-top">
          <button type="button" class="room-back" data-act="back">‹ ${T.home}</button>
          <h2 class="cup-title">🏆 ${T.cup}</h2>
          <span class="cup-info"></span>
          <button type="button" class="cup-leave" data-act="leave" hidden>${T.leaveCup}</button>
          <span class="cup-leave-ask" hidden>${T.leaveCupAsk}
            <button type="button" class="btn small danger" data-act="leave-yes">${T.leaveCupYes}</button>
            <button type="button" class="btn small" data-act="leave-no">${T.leaveCupNo}</button>
          </span>
        </header>
        <section class="cup-setup" hidden>
          <aside class="cup-hero">
            <span class="cup-hero-trophy">🏆</span>
            <h1>${T.cup}</h1>
            <p class="cup-lead">${T.cupLead}</p>
            <ul class="cup-facts">${T.cupFacts.map((f) => `<li>${f}</li>`).join('')}</ul>
            <div class="cup-resume" hidden><small>${T.cupWaitingTitle}</small><b></b>
              <button type="button" class="btn primary" data-act="resume">${T.cupContinue}</button></div>
            <div class="cup-you"><img alt="" /><span><small>${T.playingAs}</small><b></b></span></div>
          </aside>
          <div class="cup-options"></div>
          <aside class="cup-preview">
            <h3>${T.cupPreview}</h3>
            <div class="cup-mini"></div>
            <p class="cup-preview-note"></p>
          </aside>
        </section>
        <section class="cup-setup cup-lobby" hidden>
          <aside class="cup-hero lobby-side">
            <div class="lobby-code"><small>${T.lobbyCode}</small><b></b>
              <button type="button" class="btn small" data-act="copy">${T.copyInvite}</button></div>
            <h3 class="lobby-count"></h3>
            <ul class="lobby-list"></ul>
          </aside>
          <div class="cup-options lobby-options"></div>
          <aside class="cup-preview lobby-you">
            <h3>${T.lobbyYou}</h3>
            <label class="lobby-name"><span>${T.yourName}</span><input type="text" maxlength="12" autocomplete="nickname" spellcheck="false" placeholder="${T.namePlaceholder}" /></label>
            <div class="lobby-picker" role="radiogroup" aria-label="${T.yourCharacter}">${PEOPLE.map(
              (p) => `<button type="button" class="lobby-person" data-lperson="${p.id}" role="radio" aria-label="${p.name}"><img alt="" /><span>${p.name}</span></button>`,
            ).join('')}</div>
          </aside>
        </section>
        <section class="cup-draw" hidden></section>
        <footer class="cup-dock" hidden></footer>
      </div>`,
    );
    this.el = root.querySelector('.cup')!;
    this.setupEl = this.el.querySelector('.cup-setup:not(.cup-lobby)')!;
    this.lobbyEl = this.el.querySelector('.cup-lobby')!;
    this.nameInput = this.lobbyEl.querySelector('.lobby-name input')!;
    this.nameInput.addEventListener('input', () => this.onLobbyEdit({ kind: 'name', name: this.nameInput.value }));
    this.nameInput.addEventListener('keydown', (e) => {
      e.stopPropagation(); // typing is not playing
      if (e.key === 'Enter') this.nameInput.blur();
    });
    this.drawEl = this.el.querySelector('.cup-draw')!;
    this.dock = this.el.querySelector('.cup-dock')!;
    this.info = this.el.querySelector('.cup-info')!;
    this.leaveBtn = this.el.querySelector('.cup-leave')!;
    this.el.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      const act = el.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'back') this.onBack();
      // Leaving asks in the bar itself (a browser confirm box can be blocked).
      else if (act === 'leave') this.askLeave(true);
      else if (act === 'leave-no') this.askLeave(false);
      else if (act === 'leave-yes') {
        this.askLeave(false);
        this.onLeave();
      } else if (act === 'play') this.onPlay();
      else if (act === 'skip') this.onSkip();
      else if (act === 'watch') this.onWatch();
      else if (act === 'new') this.onNew();
      else if (act === 'room') this.onRoom();
      else if (act === 'resume') this.onResume();
      else if (act === 'start') this.startSetup();
      else if (act === 'copy') this.onCopy();
      else if (act === 'matchready') this.onMatchReady();
      else if (act === 'lobby-start') this.onLobbyStart();
      else if (act === 'ready' && this.lobby) {
        const mine = this.lobby.people.find((p) => p.id === this.lobbyYou);
        if (mine) this.onLobbyEdit({ kind: 'ready', ready: !mine.ready });
      }
      this.lobbyClick(el);
      const s = this.setup;
      const chip = el.closest<HTMLElement>('.cup-setup:not(.cup-lobby) [data-key] [data-v]');
      if (chip && s) {
        const v = chip.dataset.v!;
        const key = chip.closest<HTMLElement>('[data-key]')!.dataset.key;
        if (key === 'mode') this.online = v === 'online';
        else if (key === 'format') {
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

  /** Make the draw (on your own), or open a lobby for friends (Enter too). */
  startSetup(): void {
    if (!this.setup || this.setupEl.hidden) return;
    const setup = { ...this.setup, match: { ...this.setup.match } };
    if (this.online) this.onCreateLobby(setup);
    else this.onStart(setup);
  }

  /** A word under the setup's button: connecting, or why a lobby could not be made. */
  setupNote(text: string | null): void {
    const note = this.dock.querySelector<HTMLElement>('.cup-setup-note');
    if (note) {
      note.textContent = text ?? '';
      note.hidden = !text;
    }
  }

  /** Clicks on the lobby page: its settings (host), teams, and your character. */
  private lobbyClick(el: HTMLElement): void {
    const lobby = this.lobby;
    if (!lobby || this.lobbyEl.hidden) return;
    const s = lobby.setup;
    const chip = el.closest<HTMLElement>('.cup-lobby [data-key] [data-v]');
    if (chip && !chip.hasAttribute('disabled')) {
      const v = chip.dataset.v!;
      const key = chip.closest<HTMLElement>('[data-key]')!.dataset.key;
      if (key === 'format') this.onLobbyEdit({ kind: 'setup', setup: { format: v as CupSetup['format'] } });
      else if (key === 'length') {
        const [points, bestOf] = v.split('x').map(Number);
        this.onLobbyEdit({ kind: 'setup', setup: { match: { pointsToWin: points as 11 | 21, bestOf: bestOf as 1 | 3 } } });
      } else if (key === 'rivals') this.onLobbyEdit({ kind: 'setup', setup: { rivals: v as CupRivals } });
    }
    const step = el.closest<HTMLElement>('[data-lstep]');
    if (step && !step.hasAttribute('disabled')) this.onLobbyEdit({ kind: 'setup', setup: { entrants: s.entrants + Number(step.dataset.lstep) } });
    const team = el.closest<HTMLElement>('[data-team]')?.dataset.team;
    if (team) this.onLobbyEdit({ kind: 'team', team: team === 'new' ? 'new' : Number(team) });
    const person = el.closest<HTMLElement>('[data-lperson]');
    if (person && !person.hasAttribute('disabled')) this.onLobbyEdit({ kind: 'character', character: person.dataset.lperson! });
  }

  private askLeave(on: boolean): void {
    this.el.querySelector<HTMLElement>('.cup-leave-ask')!.hidden = !on;
    this.leaveBtn.hidden = on;
  }

  get visible(): boolean {
    return !this.el.hidden;
  }

  hide(): void {
    this.el.hidden = true;
    this.el.querySelector<HTMLElement>('.cup-leave-ask')!.hidden = true;
  }

  /** The setup for a new cup, starting from `setup`, with who you play as. */
  showSetup(setup: CupSetup, you: { name: string; picture: string | undefined }, waiting: string | null = null): void {
    // A cup on your own still going: one click back into it.
    const resume = this.setupEl.querySelector<HTMLElement>('.cup-resume')!;
    resume.hidden = !waiting;
    resume.querySelector('b')!.textContent = waiting ?? '';
    this.setup = { ...setup, match: { ...setup.match } };
    this.el.hidden = false;
    this.el.classList.add('setting-up');
    this.lobbyEl.hidden = true;
    this.setupEl.hidden = false;
    this.drawEl.hidden = true;
    this.dock.hidden = false;
    this.leaveBtn.hidden = true;
    this.info.textContent = T.cupSub;
    const img = this.setupEl.querySelector<HTMLImageElement>('.cup-you img')!;
    if (you.picture && img.src !== you.picture) img.src = you.picture;
    this.setupEl.querySelector('.cup-you b')!.textContent = you.name || T.namePlaceholder;
    this.renderSetup();
  }

  private renderSetup(): void {
    const s = this.setup!;
    const choices = (key: string, cols: number, items: [string, string, string][], on: string) =>
      `<div class="cup-choices c${cols}" data-key="${key}" role="radiogroup">${items
        .map(([v, title, sub]) => `<button type="button" class="cup-choice${v === on ? ' on' : ''}" data-v="${v}" role="radio" aria-checked="${v === on}"><b>${title}</b><span>${sub}</span></button>`)
        .join('')}</div>`;
    const size = drawSize(s.entrants);
    const byes = size - s.entrants;
    const doubles = s.format === 'doubles';
    // Only the contents change, so nothing slides in again on every pick.
    this.setupEl.querySelector('.cup-options')!.innerHTML = `
      <section class="cup-opt">
        <h3>${T.cupPlayWith}</h3>
        ${choices('mode', 2, [['solo', T.cupSolo, T.cupSoloSub], ['online', T.cupFriends, T.cupFriendsSub]], this.online ? 'online' : 'solo')}
      </section>
      <section class="cup-opt">
        <h3>${T.cupEvent}</h3>
        ${choices('format', 2, [['singles', T.singles, T.cupSinglesSub], ['doubles', T.doubles, T.cupDoublesSub]], s.format)}
      </section>
      <section class="cup-opt">
        <h3>${doubles ? T.cupTeams : T.cupPlayers}</h3>
        <div class="cup-count">
          <div class="cup-stepper big">
            <button type="button" data-step="-1" aria-label="${T.fewer}" ${s.entrants <= CUP_MIN ? 'disabled' : ''}>−</button>
            <b>${s.entrants}</b>
            <button type="button" data-step="1" aria-label="${T.more}" ${s.entrants >= cupMax(s.format) ? 'disabled' : ''}>+</button>
          </div>
          <p>${T.cupCountNote(doubles, cupMax(s.format))}<br /><strong>${T.cupDrawNote(size, byes)}</strong></p>
        </div>
      </section>
      <section class="cup-opt">
        <h3>${T.cupLength}</h3>
        ${choices(
          'length',
          3,
          [
            ['11x1', T.cupQuickTitle, T.cupQuick],
            ['21x1', T.cupClassicTitle, T.cupOneGame],
            ['21x3', T.cupFullTitle, T.cupFull],
          ],
          `${s.match.pointsToWin}x${s.match.bestOf}`,
        )}
      </section>
      <section class="cup-opt">
        <h3>${T.cupRivals}</h3>
        ${choices(
          'rivals',
          4,
          [
            ['mixed', T.cupMixed, T.cupMixedSub],
            ['easy', T.level.easy, T.cupEasySub],
            ['normal', T.level.normal, T.cupNormalSub],
            ['hard', T.level.hard, T.cupHardSub],
          ],
          s.rivals,
        )}
      </section>`;
    this.renderPreview(s);
    const length = s.match.bestOf === 3 ? T.cupFull : s.match.pointsToWin === 11 ? T.cupQuick : T.cupOneGame;
    const rivals = s.rivals === 'mixed' ? T.cupMixed : T.level[s.rivals];
    this.dock.innerHTML = `<p class="cup-summary">${doubles ? T.doubles : T.singles} · ${T.cupEntrantsShort(s.entrants)} · ${length} · ${T.cupRivals} ${rivals}</p>
      <button type="button" class="btn primary cup-go" data-act="start">${this.online ? T.cupCreateLobby : T.cupStart} <kbd>Enter</kbd></button>
      <p class="cup-setup-note" hidden></p>`;
  }

  /** The lobby: who is in, the cup's settings (the host's to change), teams, and you. */
  showLobby(lobby: Lobby, you: string, pictures: Record<string, string>): void {
    this.lobby = lobby;
    this.lobbyYou = you;
    this.pictures = pictures;
    this.el.hidden = false;
    this.el.classList.add('setting-up');
    this.setupEl.hidden = true;
    this.drawEl.hidden = true;
    this.lobbyEl.hidden = false;
    this.dock.hidden = false;
    this.leaveBtn.hidden = true;
    const s = lobby.setup;
    const host = you === lobby.host;
    const mine = lobby.people.find((p) => p.id === you);
    const doubles = s.format === 'doubles';
    this.info.textContent = T.lobbyInfo;
    this.lobbyEl.querySelector('.lobby-code b')!.textContent = lobby.code;
    const r = readiness(lobby);
    this.lobbyEl.querySelector('.lobby-count')!.textContent = T.lobbyPeople(lobby.people.length);
    const face = (character: string) => `<img alt="" src="${pictures[character] ?? ''}" />`;
    this.lobbyEl.querySelector('.lobby-list')!.innerHTML = lobby.people
      .map((p) => {
        const tag = p.id === lobby.host ? `<em class="host">👑 ${T.lobbyHost}</em>` : p.ready ? `<em class="ready">✓ ${T.lobbyReady}</em>` : `<em>${T.lobbyNotReady}</em>`;
        return `<li class="${p.id === you ? 'you' : ''}">${face(p.character)}<b>${escapeHtml(p.name || T.namePlaceholder)}${p.id === you ? ` <small>(${T.youTag})</small>` : ''}</b>${tag}</li>`;
      })
      .join('');

    // The settings: the host changes them, everyone sees them.
    const lock = host ? '' : 'disabled';
    const choices = (key: string, cols: number, items: [string, string, string][], on: string) =>
      `<div class="cup-choices c${cols}" data-key="${key}" role="radiogroup">${items
        .map(([v, title, sub]) => `<button type="button" class="cup-choice${v === on ? ' on' : ''}" data-v="${v}" role="radio" aria-checked="${v === on}" ${lock}><b>${title}</b><span>${sub}</span></button>`)
        .join('')}</div>`;
    const size = drawSize(s.entrants);
    const teams = teamsOf(lobby);
    let teamsHtml = '';
    if (doubles) {
      teamsHtml = `<section class="cup-opt"><h3>${T.lobbyTeams}</h3><div class="lobby-teams">${teams
        .map((team) => {
          const inIt = team.some((p) => p.id === you);
          const people = team.map((p) => `<span>${face(p.character)}${escapeHtml(p.name || T.namePlaceholder)}</span>`).join('');
          const second =
            team.length === 2
              ? ''
              : inIt
                ? `<span class="cpu">${T.lobbyCpuPartner}</span>`
                : `<button type="button" class="btn small" data-team="${team[0].team}">${T.lobbyJoinTeam}</button>`;
          return `<div class="lobby-team${inIt ? ' yours' : ''}">${people}${second}</div>`;
        })
        .join('')}</div>${mine && teams.find((t) => t.includes(mine))!.length === 2 ? `<button type="button" class="btn small" data-team="new">${T.lobbyOwnTeam}</button>` : ''}</section>`;
    }
    this.lobbyEl.querySelector('.lobby-options')!.innerHTML = `
      ${host ? '' : `<p class="lobby-hostnote">${T.lobbyHostNote}</p>`}
      <section class="cup-opt">
        <h3>${T.cupEvent}</h3>
        ${choices('format', 2, [['singles', T.singles, T.lobbySinglesSub], ['doubles', T.doubles, T.lobbyDoublesSub]], s.format)}
      </section>
      ${teamsHtml}
      <section class="cup-opt">
        <h3>${doubles ? T.lobbyDrawTeams : T.lobbyDrawPlayers}</h3>
        <div class="cup-count">
          <div class="cup-stepper big">
            <button type="button" data-lstep="-1" aria-label="${T.fewer}" ${!host || s.entrants <= Math.max(CUP_MIN, teams.length) ? 'disabled' : ''}>−</button>
            <b>${s.entrants}</b>
            <button type="button" data-lstep="1" aria-label="${T.more}" ${!host || s.entrants >= cupMax(s.format) ? 'disabled' : ''}>+</button>
          </div>
          <p>${T.lobbyCountNote(teams.length, doubles)}<br /><strong>${T.cupDrawNote(size, size - s.entrants)}</strong></p>
        </div>
      </section>
      <section class="cup-opt">
        <h3>${T.cupLength}</h3>
        ${choices(
          'length',
          3,
          [
            ['11x1', T.cupQuickTitle, T.cupQuick],
            ['21x1', T.cupClassicTitle, T.cupOneGame],
            ['21x3', T.cupFullTitle, T.cupFull],
          ],
          `${s.match.pointsToWin}x${s.match.bestOf}`,
        )}
      </section>
      <section class="cup-opt">
        <h3>${T.cupRivals}</h3>
        ${choices(
          'rivals',
          4,
          [
            ['mixed', T.cupMixed, T.cupMixedSub],
            ['easy', T.level.easy, T.cupEasySub],
            ['normal', T.level.normal, T.cupNormalSub],
            ['hard', T.level.hard, T.cupHardSub],
          ],
          s.rivals,
        )}
      </section>`;

    // You: name and character (one another person wears cannot be picked).
    if (document.activeElement !== this.nameInput) this.nameInput.value = mine?.name ?? '';
    this.lobbyEl.querySelectorAll<HTMLButtonElement>('[data-lperson]').forEach((b) => {
      const id = b.dataset.lperson!;
      const img = b.querySelector('img')!;
      if (pictures[id] && img.src !== pictures[id]) img.src = pictures[id];
      const picked = id === mine?.character;
      b.classList.toggle('on', picked);
      b.setAttribute('aria-checked', String(picked));
      b.disabled = lobby.people.some((p) => p.id !== you && p.character === id);
    });

    // The host starts once everyone else is ready; everyone else gets ready.
    const status = r.of === 0 ? T.lobbyAlone : T.lobbyReadyCount(r.ready, r.of);
    if (lobby.state === 'playing') this.dock.innerHTML = `<p class="cup-busy">${T.lobbyPlaying}</p>`;
    else if (host)
      this.dock.innerHTML = `<p class="cup-summary">${status}</p><button type="button" class="btn primary cup-go" data-act="lobby-start" ${r.ready === r.of ? '' : 'disabled'}>${T.lobbyStart} <kbd>Enter</kbd></button>`;
    else
      this.dock.innerHTML = `<p class="cup-summary">${status}</p><button type="button" class="btn ${mine?.ready ? '' : 'primary'} cup-go" data-act="ready">${mine?.ready ? T.lobbyUnready : T.lobbyGetReady} <kbd>Enter</kbd></button>`;
  }

  /**
   * Whether a page that hides nearly all of the rooftop is up (the setup or the lobby):
   * the scene behind it need not be drawn at full speed.
   */
  get coversScene(): boolean {
    return this.visible && (!this.setupEl.hidden || !this.lobbyEl.hidden);
  }

  /** Whether the lobby page is up (Enter: ready, or start for the host). */
  get lobbyShown(): boolean {
    return this.visible && !this.lobbyEl.hidden;
  }

  /** Enter on the lobby page. */
  lobbyEnter(): void {
    const button = this.dock.querySelector<HTMLButtonElement>('[data-act="ready"], [data-act="lobby-start"]');
    if (button && !button.disabled) button.click();
  }

  /** The invite link was copied. */
  copied(): void {
    const b = this.lobbyEl.querySelector<HTMLElement>('[data-act="copy"]')!;
    b.textContent = T.copied;
    setTimeout(() => (b.textContent = T.copyInvite), 1600);
  }

  /** Whether you are typing your name (keys are not for the game then). */
  get typing(): boolean {
    return document.activeElement === this.nameInput;
  }

  /**
   * A miniature of the draw this setup makes: the first round's pairings with the seeds'
   * places and the byes, and the rounds after it, so you can see what 3 or 11 players means.
   */
  private renderPreview(s: CupSetup): void {
    const n = s.entrants;
    const specs = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: '', characters: [], human: false, level: 'normal' as Level, strength: n - i }));
    const cup = createCup(specs, s.format, s.match, 7);
    const label = (id: string | null) => {
      if (id === null) return `<i class="bye">${T.bye}</i>`;
      const seed = entrantOf(cup, id)?.seed;
      return seed ? `<i class="seed">${seed}</i>` : '<i></i>';
    };
    const cols = cup.rounds.map(
      (round, r) => `<div class="mini-round"><small>${roundName(cup, r)}</small><div class="mini-matches">${bracket(
        round.map((m) => (r === 0 ? `<div class="mini-match${m.bye ? ' bye' : ''}">${label(m.a)}${label(m.b)}</div>` : '<div class="mini-match"><i></i><i></i></div>')),
        'mini',
      )}</div></div>`,
    );
    cols.push(`<div class="mini-round champion-col"><small>${T.champion}</small><div class="mini-matches"><div class="mini-slot"><div class="mini-cup">🏆</div></div></div></div>`);
    this.setupEl.querySelector('.cup-mini')!.innerHTML = cols.join('');
    this.setupEl.querySelector('.cup-preview-note')!.textContent = T.cupPreviewNote(cup.rounds.length, seedCount(cup.size, n), cup.size - n);
  }

  /** The draw, with live scores of matches on other courts and what to do next. */
  showDraw(cup: Cup, you: string, pictures: Record<string, string>, live: Map<string, LiveScore>, action: CupAction, online = false): void {
    this.pictures = pictures;
    this.el.hidden = false;
    this.el.classList.remove('setting-up');
    this.setupEl.hidden = true;
    this.lobbyEl.hidden = true;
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
          <div class="cup-matches">${bracket(round.map((m) => this.matchCard(cup, m, you, live.get(m.id))), 'cup')}</div>
        </div>`,
    );
    const champ = entrantOf(cup, cup.rounds[cup.rounds.length - 1][0].winner);
    columns.push(
      `<div class="cup-round champion-col"><h3>${T.champion}</h3><div class="cup-matches"><div class="cup-slot"><div class="cup-trophy${champ?.id === you ? ' you' : ''}">
        <span class="trophy">🏆</span>${champ ? `${this.faces(champ)}<b>${escapeHtml(champ.name)}</b>` : '<b>?</b>'}</div></div></div></div>`,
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
    else if (a.kind === 'starting')
      html = `<p class="cup-busy">${T.cupStartsIn(a.round, a.seconds)} ${T.cupVs(escapeHtml(a.rival))}</p>${
        a.youReady
          ? `<p class="cup-readyline">✓ ${a.ready[1] > 1 ? T.cupWaitingRival(a.ready[0], a.ready[1]) : T.lobbyReady}</p>`
          : `<button type="button" class="btn primary" data-act="matchready">${T.cupReadyNow} <kbd>Enter</kbd></button>`
      }`;
    else if (a.kind === 'waiting') html = `<p class="cup-busy">${T.cupWaiting}</p>`;
    else if (a.kind === 'outOnline') html = `<p>${T.cupOutOnline}</p>`;
    else if (a.kind === 'spectating') html = `<p>${T.cupSpectating}</p>`;
    else if (a.kind === 'doneOnline')
      html = `<p class="cup-result${a.youWon ? ' won' : ''}">${a.youWon ? T.cupYouWon : T.cupChampionIs(escapeHtml(a.champion))}</p><button type="button" class="btn primary" data-act="room">${T.backToLobby}</button>`;
    else html = `<p class="cup-result${a.youWon ? ' won' : ''}">${a.youWon ? T.cupYouWon : T.cupChampionIs(escapeHtml(a.champion))}</p><button type="button" class="btn primary" data-act="new">${T.cupNew}</button><button type="button" class="btn" data-act="back">${T.home}</button>`;
    this.dock.innerHTML = html;
  }
}

/**
 * A round's matches as bracket slots: in pairs (the two that feed one match of the next
 * round, joined by the bracket's lines), or a single slot for the final.
 */
function bracket(cards: string[], kind: 'cup' | 'mini'): string {
  const slot = (card: string) => `<div class="${kind}-slot">${card}</div>`;
  if (cards.length === 1) return slot(cards[0]);
  const pairs: string[] = [];
  for (let i = 0; i < cards.length; i += 2) pairs.push(`<div class="${kind}-pair">${slot(cards[i])}${slot(cards[i + 1])}</div>`);
  return pairs.join('');
}

function levelTag(level: Level): string {
  return T.level[level];
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
