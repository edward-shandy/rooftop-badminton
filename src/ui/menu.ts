import type { Format } from '../game/game';
import { CODE_LENGTH, isRoomCode, readCode } from '../game/room';
import { T } from './strings';

/**
 * The home screen. A doubles match the computer plays on its own runs behind it (see the
 * attract mode in main.ts) under a slow, drifting camera, so the page is the game itself:
 * the logo, Singles and Doubles (each opens a room, where seats, settings and characters
 * are picked), Practice and How to play, and a chip showing who you play as. On a laptop
 * it sits on the left with the court to its right; on a phone it sits at the bottom, in
 * reach of the thumbs. Also the pause menu's Resume.
 */
export class Menu {
  private readonly el: HTMLElement;
  private readonly resumeBtn: HTMLButtonElement;
  private readonly profileImg: HTMLImageElement;
  private readonly profileName: HTMLElement;
  /** The format Enter opens: the last one picked. */
  lastFormat: Format = 'singles';
  onRoom: (format: Format) => void = () => {};
  onPractice: () => void = () => {};
  onCup: () => void = () => {};
  onHowTo: () => void = () => {};
  onResume: () => void = () => {};
  /** A full, well-formed room code was entered. */
  onJoin: (code: string) => void = () => {};
  private readonly joinInput: HTMLInputElement;
  private readonly joinButton: HTMLButtonElement;
  private readonly joinNote: HTMLElement;

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="menu" hidden>
        <div class="home-scrim"></div>
        <section class="home-panel">
          <h1 class="home-logo">Rooftop<br/>Badminton</h1>
          <p class="tagline">${T.tagline}</p>
          <div class="menu-modes">
            <button type="button" class="mode-card" data-act="singles"><b>${T.singles}</b><span>${T.singlesSub}</span></button>
            <button type="button" class="mode-card" data-act="doubles"><b>${T.doubles}</b><span>${T.doublesSub}</span></button>
            <button type="button" class="mode-card cup-card-home" data-act="cup"><b>🏆 ${T.cup}</b><span class="cup-sub">${T.cupSub}</span></button>
          </div>
          <div class="home-links">
            <button type="button" class="btn" data-act="practice">${T.practice}</button>
            <button type="button" class="btn" data-act="howto">${T.howToPlay}</button>
            <button type="button" class="btn ghost" data-act="resume" hidden>${T.resume} <kbd>Esc</kbd></button>
          </div>
          <form class="home-join" autocomplete="off">
            <label for="join-code">${T.joinRoom}</label>
            <div class="home-join-row">
              <input id="join-code" type="text" inputmode="text" autocapitalize="characters" spellcheck="false" placeholder="${'·'.repeat(CODE_LENGTH)}" aria-label="${T.roomCode}" aria-describedby="join-note" />
              <button type="submit" class="btn" aria-disabled="true">${T.join}</button>
            </div>
            <p class="home-join-note" id="join-note" role="status" hidden></p>
          </form>
          <button type="button" class="home-profile" data-act="profile" aria-label="${T.changeCharacter}">
            <img alt="" /><span><small>${T.playingAs}</small><b></b></span><i>${T.change}</i>
          </button>
        </section>
      </div>`,
    );
    this.el = root.querySelector('.menu')!;
    this.resumeBtn = this.el.querySelector('[data-act="resume"]')!;
    this.profileImg = this.el.querySelector('.home-profile img')!;
    this.profileName = this.el.querySelector('.home-profile b')!;
    const form = this.el.querySelector<HTMLFormElement>('.home-join')!;
    this.joinInput = form.querySelector('input')!;
    this.joinButton = form.querySelector('button')!;
    this.joinNote = form.querySelector('.home-join-note')!;
    // Whatever is typed or pasted (an invite link too) becomes the code: capitals, and only
    // the letters and digits codes are made of. Look-alikes that were dropped get a word.
    this.joinInput.addEventListener('input', () => {
      const { code, dropped } = readCode(this.joinInput.value);
      if (code !== this.joinInput.value) this.joinInput.value = code;
      const ready = isRoomCode(code);
      this.joinButton.setAttribute('aria-disabled', String(!ready));
      this.joinButton.classList.toggle('ready', ready);
      this.showJoinNote(dropped.length ? T.codeLookalike(dropped) : null, 'warn');
    });
    this.joinInput.addEventListener('keydown', (e) => e.stopPropagation()); // typing is not playing
    // Join (or Enter) always answers: a short code says so instead of doing nothing.
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const code = this.joinInput.value;
      if (isRoomCode(code)) this.onJoin(code);
      else {
        this.showJoinNote(code ? T.codeShort : T.codeEmpty, 'warn');
        this.joinInput.focus();
      }
    });
    this.el.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'singles' || act === 'doubles' || act === 'practice') this.start(act);
      else if (act === 'profile') this.start();
      else if (act === 'cup') {
        this.hide();
        this.onCup();
      }
      else if (act === 'howto') {
        this.hide();
        this.onHowTo();
      } else if (act === 'resume') this.onResume();
      // A clicked button gives up focus so Space stays a shot key; the code box keeps it,
      // or a click on it would never let you type.
      const button = (e.target as HTMLElement).closest('button');
      if (button && document.activeElement === button) button.blur();
    });
  }

  get visible(): boolean {
    return !this.el.hidden;
  }

  /** Shows the menu; `canResume` adds a button back into the paused game. */
  show(canResume: boolean): void {
    this.resumeBtn.hidden = !canResume;
    this.el.hidden = false;
  }

  hide(): void {
    this.el.hidden = true;
  }

  /** Fills in a code (from a ?room= link) as if typed. */
  setJoinCode(code: string): void {
    this.joinInput.value = code;
    this.joinInput.dispatchEvent(new Event('input'));
  }

  /** A short message under the code box (a warning or plain news), or nothing. */
  showJoinNote(text: string | null, kind: 'info' | 'warn' = 'info'): void {
    this.joinNote.hidden = !text;
    this.joinNote.textContent = text ?? '';
    this.joinNote.classList.toggle('warn', kind === 'warn');
  }

  /** The Cup card says whether a cup is waiting to be picked up. */
  setCupLabel(text: string): void {
    this.el.querySelector('.cup-sub')!.textContent = text;
  }

  /** Who you play as, on the profile chip. */
  setProfile(name: string, picture: string | undefined): void {
    this.profileName.textContent = name || T.namePlaceholder;
    if (picture && this.profileImg.src !== picture) this.profileImg.src = picture;
  }

  /** Opens a room (or practice); with no argument, a room of the last format. */
  start(what: Format | 'practice' = this.lastFormat): void {
    this.hide();
    // Drop focus from the clicked button so Space (a shot key) cannot press it again.
    (document.activeElement as HTMLElement | null)?.blur();
    if (what === 'practice') this.onPractice();
    else {
      this.lastFormat = what;
      this.onRoom(what);
    }
  }
}
