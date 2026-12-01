// The hamburger menu in the top-right corner, always within reach (like Chef Intern's
// settings menu): sound, music, vibration, graphics and FPS switches, camera zoom,
// fullscreen and install-as-app, and the in-game actions (resume, restart, quit to the
// main menu). Opening it during a game pauses it. Settings are remembered per browser.

import { canVibrate } from '../input/haptics';
import { MAX_ZOOM, MIN_ZOOM } from '../render/camera';
import { T } from './strings';

const STORE_KEY = 'rooftop-badminton:settings';

export interface Settings {
  sound: boolean;
  music: boolean;
  graphics: 'high' | 'low';
  vibration: boolean;
  /** The FPS read-out under the menu button. */
  fps: boolean;
  /** The timing ring in matches and practice (the tutorial always shows it). */
  ring: boolean;
}

type SwitchKey = 'sound' | 'music' | 'vibration' | 'fps' | 'ring';

/** Phones and tablets start on Low graphics. */
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

function load(): Settings {
  const d: Settings = { sound: true, music: true, graphics: COARSE ? 'low' : 'high', vibration: true, fps: true, ring: true };
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<Settings>;
      return {
        sound: s.sound !== false,
        music: s.music !== false,
        graphics: s.graphics === 'low' ? 'low' : s.graphics === 'high' ? 'high' : d.graphics,
        vibration: s.vibration !== false,
        fps: s.fps !== false,
        ring: s.ring !== false,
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
  vibration: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="3" width="8" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 8v8M20 8v8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  ring: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-dasharray="4 3"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/></svg>',
  fps: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 18a8 8 0 1 1 16 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="m12 18 4-6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  fullscreen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  howto: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5v.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="17" r="1.3" fill="currentColor"/></svg>',
  install: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  quit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

export class QuickMenu {
  readonly settings = load();
  private readonly button: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly slider: HTMLInputElement;
  private readonly gameActions: HTMLElement;
  private readonly actions: HTMLElement;
  private readonly fullscreenBtn: HTMLButtonElement;
  private readonly installBtn: HTMLButtonElement;
  /** Chrome's deferred "install this app" prompt, when the browser offers one. */
  private installPrompt: { prompt(): Promise<unknown> } | null = null;
  onSound: (on: boolean) => void = () => {};
  onMusic: (on: boolean) => void = () => {};
  onGraphics: (q: 'high' | 'low') => void = () => {};
  onFps: (on: boolean) => void = () => {};
  onZoom: (z: number) => void = () => {};
  /** Opening/closing: the game pauses while it is open. */
  onToggle: (open: boolean) => void = () => {};
  onRestart: () => void = () => {};
  onQuit: () => void = () => {};
  onHowTo: () => void = () => {};

  constructor(root: HTMLElement) {
    const row = (key: string, icon: string, label: string) =>
      `<div class="qm-row"><span class="qm-icon">${icon}</span><span>${label}</span>
         <button type="button" class="switch" data-set="${key}" role="switch" aria-label="${label}"><i></i></button></div>`;
    root.insertAdjacentHTML(
      'beforeend',
      `<button type="button" class="qm-button" aria-label="${T.menu}" aria-expanded="false">${ICON.menu}</button>
       <section class="qm" hidden aria-label="${T.menu}">
         <div class="qm-card">
           <div class="qm-settings">
             ${row('sound', ICON.sound, T.sound)}
             ${row('music', ICON.music, T.music)}
             ${canVibrate ? row('vibration', ICON.vibration, T.vibration) : ''}
             ${row('graphics', ICON.quality, T.highGraphics)}
             ${row('ring', ICON.ring, T.timingRing)}
             ${row('fps', ICON.fps, T.showFps)}
             <div class="qm-row qm-zoom"><span class="qm-icon">${ICON.zoom}</span><span>${T.zoom}</span>
               <div class="qm-zoom-control">
                 <button type="button" class="qm-step" data-zoom="-1" aria-label="${T.zoomOut}">−</button>
                 <input type="range" min="${MIN_ZOOM}" max="${MAX_ZOOM}" step="0.05" aria-label="${T.zoom}" />
                 <button type="button" class="qm-step" data-zoom="1" aria-label="${T.zoomIn}">+</button>
               </div></div>
             <p class="qm-hint">${T.zoomHint}</p>
           </div>
           <div class="qm-actions">
             <button type="button" class="qm-item" data-act="howto">${ICON.howto}<span>${T.howToPlay}</span></button>
             <button type="button" class="qm-item" data-act="fullscreen" hidden>${ICON.fullscreen}<span>${T.fullscreen}</span></button>
             <button type="button" class="qm-item" data-act="install" hidden>${ICON.install}<span>${T.install}</span></button>
             <p class="qm-hint qm-ios" hidden>${T.iosInstall}</p>
             <div class="qm-game" data-game hidden>
               <button type="button" class="qm-item" data-act="resume">${ICON.resume}<span>${T.resume}</span></button>
               <button type="button" class="qm-item" data-act="restart">${ICON.restart}<span>${T.restart}</span></button>
               <button type="button" class="qm-item qm-danger" data-act="quit">${ICON.quit}<span>${T.quit}</span></button>
             </div>
           </div>
         </div>
       </section>`,
    );
    this.button = root.querySelector('.qm-button')!;
    this.panel = root.querySelector('.qm')!;
    this.slider = this.panel.querySelector('input[type="range"]')!;
    this.gameActions = this.panel.querySelector('[data-game]')!;
    this.actions = this.panel.querySelector('.qm-actions')!;
    this.fullscreenBtn = this.panel.querySelector('[data-act="fullscreen"]')!;
    this.installBtn = this.panel.querySelector('[data-act="install"]')!;
    this.setUpAppActions();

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
        const key = sw.dataset.set as SwitchKey | 'graphics';
        if (key === 'graphics') {
          this.settings.graphics = this.settings.graphics === 'high' ? 'low' : 'high';
          this.onGraphics(this.settings.graphics);
        } else {
          const on = (this.settings[key] = !this.settings[key]);
          if (key === 'sound') this.onSound(on);
          if (key === 'music') this.onMusic(on);
          if (key === 'fps') this.onFps(on);
        }
        this.save();
        this.sync();
      }
      const step = el.closest<HTMLButtonElement>('[data-zoom]');
      if (step) this.onZoom(Number(this.slider.value) + Number(step.dataset.zoom) * 0.15);
      const act = el.closest<HTMLButtonElement>('[data-act]')?.dataset.act;
      if (act === 'fullscreen') this.toggleFullscreen();
      else if (act === 'install') void this.install();
      else if (act) {
        this.setOpen(false);
        if (act === 'restart') this.onRestart();
        if (act === 'quit') this.onQuit();
        if (act === 'howto') this.onHowTo();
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

  /** Online matches cannot be restarted (or paused) by one player. */
  setRestartable(on: boolean): void {
    const b = this.panel.querySelector<HTMLElement>('[data-act="restart"]');
    if (b) b.hidden = !on;
  }

  /** Shows the resume/restart/quit actions only while a game is on. */
  setInGame(on: boolean): void {
    if (this.gameActions.hidden === !on) return;
    this.gameActions.hidden = !on;
    this.syncActions();
  }

  /**
   * Fullscreen where the browser allows it (not on iPhone), Chrome's install prompt when
   * offered, and on iPhone Safari a tip to add the game to the home screen, which is the
   * way to play there without the browser bars. All hidden once running as an app.
   */
  private setUpAppActions(): void {
    const standalone = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
    this.fullscreenBtn.hidden = standalone || !document.fullscreenEnabled;
    document.addEventListener('fullscreenchange', () => {
      this.fullscreenBtn.querySelector('span')!.textContent = document.fullscreenElement ? T.exitFullscreen : T.fullscreen;
    });
    // iPhone Safari has no fullscreen for pages; the home-screen app is the way there.
    const iphone = /iPhone|iPod/.test(navigator.userAgent);
    this.panel.querySelector<HTMLElement>('.qm-ios')!.hidden = standalone || !iphone || document.fullscreenEnabled;
    addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.installPrompt = e as unknown as { prompt(): Promise<unknown> };
      this.installBtn.hidden = false;
      this.syncActions();
    });
    addEventListener('appinstalled', () => {
      this.installPrompt = null;
      this.installBtn.hidden = true;
      this.syncActions();
    });
    this.syncActions();
  }

  private toggleFullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }

  private async install(): Promise<void> {
    const p = this.installPrompt;
    if (!p) return;
    this.installPrompt = null;
    this.installBtn.hidden = true;
    this.syncActions();
    await p.prompt();
  }

  /** The actions block (and its divider) shows only when something in it does. */
  private syncActions(): void {
    const any = [...this.actions.children].some((c) => !(c as HTMLElement).hidden);
    this.actions.hidden = !any;
    this.panel.classList.toggle('has-actions', any);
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
    set('fps', this.settings.fps);
    set('ring', this.settings.ring);
    if (canVibrate) set('vibration', this.settings.vibration);
  }

  private save(): void {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.settings));
    } catch {
      // not fatal
    }
  }
}
