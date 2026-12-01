import type { Format, GameConfig, Level, Mode } from '../game/game';
import { STYLE_NAMES, STYLES, type StyleName } from '../render/character';
import { T } from './strings';

const STORE_KEY = 'rooftop-badminton:menu';

interface Choices {
  /** Singles or doubles (you and a computer partner). */
  format: Format;
  level: Level;
  points: 11 | 21;
  bestOf: 1 | 3;
  /** Character look, for A/B testing the styles. */
  style: StyleName;
}

const DEFAULTS: Choices = { format: 'singles', level: 'normal', points: 11, bestOf: 1, style: 'chibi' };

function load(): Choices {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const c = { ...DEFAULTS, ...JSON.parse(raw) } as Choices;
      if (!STYLE_NAMES.includes(c.style)) c.style = DEFAULTS.style;
      if (c.format !== 'doubles') c.format = 'singles';
      return c;
    }
  } catch {
    // storage blocked or corrupt: fall back to defaults
  }
  return { ...DEFAULTS };
}

function save(c: Choices): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(c));
  } catch {
    // not fatal
  }
}

/** Start screen and pause menu: pick the opponent's level, match length, or practice. */
export class Menu {
  private readonly el: HTMLElement;
  private choices = load();
  private resumeBtn: HTMLButtonElement;
  onStart: (config: GameConfig) => void = () => {};
  /** Called when the character style chip changes (and once at start-up by the caller). */
  onStyle: (style: StyleName) => void = () => {};
  onResume: () => void = () => {};

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="menu" hidden>
        <div class="menu-card">
          <h1>Rooftop<br/>Badminton</h1>
          <p class="tagline">${T.tagline}</p>
          <div class="menu-rows">
          <div class="menu-row"><span>${T.format}</span>
            <div class="chips" data-key="format"><button data-v="singles">${T.singles}</button><button data-v="doubles">${T.doubles}</button></div></div>
          <div class="menu-row"><span>${T.opponent}</span>
            <div class="chips" data-key="level">
              <button data-v="easy">${T.level.easy}</button><button data-v="normal">${T.level.normal}</button><button data-v="hard">${T.level.hard}</button>
            </div></div>
          <div class="menu-row"><span>${T.pointsPerGame}</span>
            <div class="chips" data-key="points"><button data-v="11">11</button><button data-v="21">21</button></div></div>
          <div class="menu-row"><span>${T.games}</span>
            <div class="chips" data-key="bestOf"><button data-v="1">${T.oneGame}</button><button data-v="3">${T.bestOf3}</button></div></div>
          <div class="menu-row"><span>${T.characters}</span>
            <div class="chips" data-key="style">${STYLE_NAMES.map((s) => `<button data-v="${s}">${STYLES[s].label}</button>`).join('')}</div></div>
          </div>
          <div class="menu-actions">
            <button class="btn primary" data-act="match">${T.play} <kbd>Enter</kbd></button>
            <button class="btn" data-act="practice">${T.practice}</button>
            <button class="btn ghost" data-act="resume" hidden>${T.resume} <kbd>Esc</kbd></button>
          </div>
          <p class="controls">${T.controls}</p>
        </div>
      </div>`,
    );
    this.el = root.querySelector('.menu')!;
    this.resumeBtn = this.el.querySelector('[data-act="resume"]')!;

    this.el.querySelectorAll<HTMLElement>('.chips').forEach((group) => {
      const key = group.dataset.key as keyof Choices;
      group.addEventListener('click', (e) => {
        const btn = (e.target as HTMLElement).closest('button');
        if (!btn) return;
        const v = btn.dataset.v!;
        const text = key !== 'points' && key !== 'bestOf';
        (this.choices as unknown as Record<string, unknown>)[key] = text ? v : Number(v);
        save(this.choices);
        this.sync();
        if (key === 'style') this.onStyle(this.choices.style);
      });
    });
    this.el.querySelector('[data-act="match"]')!.addEventListener('click', () => this.start('match'));
    this.el.querySelector('[data-act="practice"]')!.addEventListener('click', () => this.start('practice'));
    this.resumeBtn.addEventListener('click', () => this.onResume());
    this.sync();
  }

  get style(): StyleName {
    return this.choices.style;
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

  /** The game the menu's current choices describe. */
  config(mode: Mode): GameConfig {
    const c = this.choices;
    return { mode, level: c.level, match: { pointsToWin: c.points, bestOf: c.bestOf }, format: c.format };
  }

  start(mode: Mode): void {
    this.hide();
    // Drop focus from the clicked button so Space (a shot key) cannot press it again.
    (document.activeElement as HTMLElement | null)?.blur();
    this.onStart(this.config(mode));
  }

  private sync(): void {
    this.el.querySelectorAll<HTMLElement>('.chips').forEach((group) => {
      const key = group.dataset.key as keyof Choices;
      group.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
        b.classList.toggle('on', String(this.choices[key]) === b.dataset.v);
      });
    });
  }
}
