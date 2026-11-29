// The hamburger menu in the top-right corner, always within reach (like Chef Intern's
// settings menu): sound and music switches, camera zoom, graphics quality, and the in-game
// actions (resume, restart, quit to the main menu). Opening it during a game pauses it.
// Settings are remembered per browser.

import { MAX_ZOOM, MIN_ZOOM } from '../render/camera';
import { T } from './strings';

const STORE_KEY = 'rooftop-badminton:settings';

export interface Settings {
  sound: boolean;
  music: boolean;
  graphics: 'high' | 'low';
}

/** Phones and tablets start on Low graphics. */
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

function load(): Settings {
  const d: Settings = { sound: true, music: true, graphics: COARSE ? 'low' : 'high' };
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<Settings>;
      return {
        sound: s.sound !== false,
        music: s.music !== false,
        graphics: s.graphics === 'low' ? 'low' : s.graphics === 'high' ? 'high' : d.graphics,
      };
    }
  } catch {
    // storage blocked or corrupt: defaults
  }
  return d;
}

const ICON = {
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9a4 4 0 0 1 0 6m2.5-9a8 8 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  music: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V6l11-2v12" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="6.5" cy="18" r="2.5" fill="currentColor"/><circle cx="17.5" cy="16" r="2.5" fill="currentColor"/></svg>',
  zoom: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m15 15 5 5M8 10.5h5M10.5 8v5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  quality: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
  resume: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>',
  restart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  quit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

export class QuickMenu {
  readonly settings = load();
  private readonly button: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly slider: HTMLInputElement;
  private readonly gameActions: HTMLElement;
  onSound: (on: boolean) => void = () => {};
  onMusic: (on: boolean) => void = () => {};
  onGraphics: (q: 'high' | 'low') => void = () => {};
  onZoom: (z: number) => void = () => {};
  /** Opening/closing: the game pauses while it is open. */
  onToggle: (open: boolean) => void = () => {};
  onRestart: () => void = () => {};
  onQuit: () => void = () => {};

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<button type="button" class="qm-button" aria-label="${T.menu}" aria-expanded="false">${ICON.menu}</button>
       <section class="qm" hidden aria-label="${T.menu}">
         <div class="qm-card">
           <div class="qm-row"><span class="qm-icon">${ICON.sound}</span><span>${T.sound}</span>
             <button type="button" class="switch" data-set="sound" role="switch" aria-label="${T.sound}"><i></i></button></div>
           <div class="qm-row"><span class="qm-icon">${ICON.music}</span><span>${T.music}</span>
             <button type="button" class="switch" data-set="music" role="switch" aria-label="${T.music}"><i></i></button></div>
           <div class="qm-row"><span class="qm-icon">${ICON.quality}</span><span>${T.highGraphics}</span>
             <button type="button" class="switch" data-set="graphics" role="switch" aria-label="${T.highGraphics}"><i></i></button></div>
           <div class="qm-row qm-zoom"><span class="qm-icon">${ICON.zoom}</span><span>${T.zoom}</span>
             <div class="qm-zoom-control">
               <button type="button" class="qm-step" data-zoom="-1" aria-label="${T.zoomOut}">−</button>
               <input type="range" min="${MIN_ZOOM}" max="${MAX_ZOOM}" step="0.05" aria-label="${T.zoom}" />
               <button type="button" class="qm-step" data-zoom="1" aria-label="${T.zoomIn}">+</button>
             </div></div>
           <p class="qm-hint">${T.zoomHint}</p>
           <div class="qm-actions" data-game hidden>
             <button type="button" class="qm-item" data-act="resume">${ICON.resume}<span>${T.resume}</span></button>
             <button type="button" class="qm-item" data-act="restart">${ICON.restart}<span>${T.restart}</span></button>
             <button type="button" class="qm-item qm-danger" data-act="quit">${ICON.quit}<span>${T.quit}</span></button>
           </div>
         </div>
       </section>`,
    );
    this.button = root.querySelector('.qm-button')!;
    this.panel = root.querySelector('.qm')!;
    this.slider = this.panel.querySelector('input[type="range"]')!;
    this.gameActions = this.panel.querySelector('[data-game]')!;

    this.button.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setOpen(!this.open);
      this.button.blur();
    });
    // A tap outside the card closes it.
    document.addEventListener('pointerdown', (e) => {
      const t = e.target as Node;
      if (this.open && !this.panel.contains(t) && !this.button.contains(t)) this.setOpen(false);
    });
    this.panel.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      const sw = el.closest<HTMLButtonElement>('[data-set]');
      if (sw) {
        const key = sw.dataset.set as 'sound' | 'music' | 'graphics';
        if (key === 'graphics') {
          this.settings.graphics = this.settings.graphics === 'high' ? 'low' : 'high';
          this.onGraphics(this.settings.graphics);
        } else {
          this.settings[key] = !this.settings[key];
          (key === 'sound' ? this.onSound : this.onMusic)(this.settings[key]);
        }
        this.save();
        this.sync();
      }
      const step = el.closest<HTMLButtonElement>('[data-zoom]');
      if (step) this.onZoom(Number(this.slider.value) + Number(step.dataset.zoom) * 0.15);
      const act = el.closest<HTMLButtonElement>('[data-act]')?.dataset.act;
      if (act) {
        this.setOpen(false);
        if (act === 'restart') this.onRestart();
        if (act === 'quit') this.onQuit();
      }
      (el.closest('button') as HTMLButtonElement | null)?.blur(); // keep Space a shot key
    });
    this.slider.addEventListener('input', () => this.onZoom(Number(this.slider.value)));
    this.sync();
  }

  get open(): boolean {
    return !this.panel.hidden;
  }

  setOpen(open: boolean): void {
    if (open === this.open) return;
    this.panel.hidden = !open;
    this.button.setAttribute('aria-expanded', String(open));
    this.button.innerHTML = open ? ICON.close : ICON.menu;
    this.onToggle(open);
  }

  /** Shows the resume/restart/quit actions only while a game is on. */
  setInGame(on: boolean): void {
    this.gameActions.hidden = !on;
  }

  /** Keeps the zoom slider in step with zoom changed elsewhere (wheel, pinch, keys). */
  showZoom(z: number): void {
    this.slider.value = String(z);
  }

  setSound(on: boolean): void {
    this.settings.sound = on;
    this.save();
    this.sync();
  }

  private sync(): void {
    const set = (key: string, on: boolean) =>
      this.panel.querySelector(`[data-set="${key}"]`)!.setAttribute('aria-checked', String(on));
    set('sound', this.settings.sound);
    set('music', this.settings.music);
    set('graphics', this.settings.graphics === 'high');
  }

  private save(): void {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.settings));
    } catch {
      // not fatal
    }
  }
}
