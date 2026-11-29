import type { GameConfig, Level, Mode } from '../game/game';
import { STYLE_NAMES, STYLES, type StyleName } from '../render/character';
import { T } from './strings';

const STORE_KEY = 'rooftop-badminton:menu';

interface Choices {
  level: Level;
  points: 11 | 21;
  bestOf: 1 | 3;
  /** Character look, for A/B testing the styles. */
  style: StyleName;
  sound: 'on' | 'off';
  music: 'on' | 'off';
  graphics: 'high' | 'low';
}

/** Phones and tablets start on Low graphics. */
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

const DEFAULTS: Choices = { level: 'normal', points: 11, bestOf: 1, style: 'chibi', sound: 'on', music: 'on', graphics: COARSE ? 'low' : 'high' };

function load(): Choices {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const c = { ...DEFAULTS, ...JSON.parse(raw) } as Choices;
      if (!STYLE_NAMES.includes(c.style)) c.style = DEFAULTS.style;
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
  /** Called when the sound or music chip changes. */
  onAudio: (kind: 'sound' | 'music', on: boolean) => void = () => {};
  /** Called when the graphics chip changes. */
  onGraphics: (quality: 'high' | 'low') => void = () => {};
  onResume: () => void = () => {};

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="menu" hidden>
        <div class="menu-card">
          <h1>Rooftop<br/>Badminton</h1>
          <p class="tagline">${T.tagline}</p>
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
          <div class="menu-row"><span>${T.sound}</span>
            <div class="chips" data-key="sound"><button data-v="on">${T.on}</button><button data-v="off">${T.off}</button></div></div>
          <div class="menu-row"><span>${T.music}</span>
            <div class="chips" data-key="music"><button data-v="on">${T.on}</button><button data-v="off">${T.off}</button></div></div>
          <div class="menu-row"><span>${T.graphics}</span>
            <div class="chips" data-key="graphics"><button data-v="high">${T.high}</button><button data-v="low">${T.low}</button></div></div>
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
        if (key === 'sound' || key === 'music') this.onAudio(key, v === 'on');
        if (key === 'graphics') this.onGraphics(this.choices.graphics);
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

  get graphics(): 'high' | 'low' {
    return this.choices.graphics === 'low' ? 'low' : 'high';
  }

  /** Whether sound / music are switched on. */
  audioOn(kind: 'sound' | 'music'): boolean {
    return this.choices[kind] !== 'off';
  }

  /** Sets a sound/music chip from outside (e.g. the mute button). */
  setAudio(kind: 'sound' | 'music', on: boolean): void {
    this.choices[kind] = on ? 'on' : 'off';
    save(this.choices);
    this.sync();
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

  start(mode: Mode): void {
    const c = this.choices;
    this.hide();
    // Drop focus from the clicked button so Space (a shot key) cannot press it again.
    (document.activeElement as HTMLElement | null)?.blur();
    this.onStart({ mode, level: c.level, match: { pointsToWin: c.points, bestOf: c.bestOf } });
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
