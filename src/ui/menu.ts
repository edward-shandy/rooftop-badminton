import type { GameConfig, Level, Mode } from '../game/game';

const STORE_KEY = 'rooftop-badminton:menu';

interface Choices {
  level: Level;
  points: 11 | 21;
  bestOf: 1 | 3;
}

const DEFAULTS: Choices = { level: 'normal', points: 11, bestOf: 1 };

function load(): Choices {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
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
  onResume: () => void = () => {};

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="menu" hidden>
        <div class="menu-card">
          <h1>Rooftop<br/>Badminton</h1>
          <p class="tagline">Main badminton sore-sore di atap kota.</p>
          <div class="menu-row"><span>Lawan</span>
            <div class="chips" data-key="level">
              <button data-v="easy">Mudah</button><button data-v="normal">Normal</button><button data-v="hard">Sulit</button>
            </div></div>
          <div class="menu-row"><span>Poin per game</span>
            <div class="chips" data-key="points"><button data-v="11">11</button><button data-v="21">21</button></div></div>
          <div class="menu-row"><span>Jumlah game</span>
            <div class="chips" data-key="bestOf"><button data-v="1">1 game</button><button data-v="3">Best of 3</button></div></div>
          <div class="menu-actions">
            <button class="btn primary" data-act="match">Main <kbd>Enter</kbd></button>
            <button class="btn" data-act="practice">Latihan</button>
            <button class="btn ghost" data-act="resume" hidden>Lanjut <kbd>Esc</kbd></button>
          </div>
          <p class="controls"><kbd>WASD</kbd> gerak · <kbd>Shift</kbd> lari · <kbd>Z</kbd> keras (clear/smash) · <kbd>X</kbd> halus (drop/net) · tekan sesaat sebelum kok sampai</p>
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
        (this.choices as unknown as Record<string, unknown>)[key] = key === 'level' ? v : Number(v);
        save(this.choices);
        this.sync();
      });
    });
    this.el.querySelector('[data-act="match"]')!.addEventListener('click', () => this.start('match'));
    this.el.querySelector('[data-act="practice"]')!.addEventListener('click', () => this.start('practice'));
    this.resumeBtn.addEventListener('click', () => this.onResume());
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
