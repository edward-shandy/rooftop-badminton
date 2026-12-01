import type { Format } from '../game/game';
import { T } from './strings';

/**
 * The start screen: Singles or Doubles (each opens a room, where seats, settings and
 * characters are picked), or Practice. Also the pause menu's Resume.
 */
export class Menu {
  private readonly el: HTMLElement;
  private readonly resumeBtn: HTMLButtonElement;
  /** The format Enter opens: the last one picked. */
  lastFormat: Format = 'singles';
  onRoom: (format: Format) => void = () => {};
  onPractice: () => void = () => {};
  onResume: () => void = () => {};

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="menu" hidden>
        <div class="menu-card">
          <h1>Rooftop<br/>Badminton</h1>
          <p class="tagline">${T.tagline}</p>
          <div class="menu-modes">
            <button type="button" class="mode-card" data-act="singles"><b>${T.singles}</b><span>${T.singlesSub}</span></button>
            <button type="button" class="mode-card" data-act="doubles"><b>${T.doubles}</b><span>${T.doublesSub}</span></button>
          </div>
          <div class="menu-actions">
            <button class="btn" data-act="practice">${T.practice}</button>
            <button class="btn ghost" data-act="resume" hidden>${T.resume} <kbd>Esc</kbd></button>
          </div>
          <p class="controls">${T.controls}</p>
        </div>
      </div>`,
    );
    this.el = root.querySelector('.menu')!;
    this.resumeBtn = this.el.querySelector('[data-act="resume"]')!;
    this.el.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'singles' || act === 'doubles' || act === 'practice') this.start(act);
      else if (act === 'resume') this.onResume();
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
