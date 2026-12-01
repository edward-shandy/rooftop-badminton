import type { Format } from '../game/game';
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
  onHowTo: () => void = () => {};
  onResume: () => void = () => {};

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
          </div>
          <div class="home-links">
            <button type="button" class="btn" data-act="practice">${T.practice}</button>
            <button type="button" class="btn" data-act="howto">${T.howToPlay}</button>
            <button type="button" class="btn ghost" data-act="resume" hidden>${T.resume} <kbd>Esc</kbd></button>
          </div>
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
    this.el.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'singles' || act === 'doubles' || act === 'practice') this.start(act);
      else if (act === 'profile') this.start();
      else if (act === 'howto') {
        this.hide();
        this.onHowTo();
      } else if (act === 'resume') this.onResume();
      (document.activeElement as HTMLElement | null)?.blur(); // keep Space a shot key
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
