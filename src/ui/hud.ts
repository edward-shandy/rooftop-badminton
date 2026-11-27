import type { Side } from '../game/court';
import type { EndReason } from '../game/rally';
import type { Quality, ShotType } from '../game/shots';

/** The HTML layer over the game: rally counter, hit call-outs, the point result and hints. */
export class Hud {
  private readonly rally: HTMLElement;
  private readonly best: HTMLElement;
  private readonly pop: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly hint: HTMLElement;
  private popTimer = 0;
  private bannerTimer = 0;

  constructor(root: HTMLElement) {
    root.insertAdjacentHTML(
      'beforeend',
      `<div class="rally-pill"><span class="label">Rally</span><b class="count">0</b><span class="best">Terbaik 0</span></div>
       <div class="pop" hidden></div>
       <div class="banner" hidden></div>
       <div class="serve-hint" hidden></div>`,
    );
    this.rally = root.querySelector('.rally-pill .count')!;
    this.best = root.querySelector('.rally-pill .best')!;
    this.pop = root.querySelector('.pop')!;
    this.banner = root.querySelector('.banner')!;
    this.hint = root.querySelector('.serve-hint')!;
  }

  setRally(hits: number, best: number): void {
    const text = String(hits);
    if (this.rally.textContent !== text) {
      this.rally.textContent = text;
      this.rally.classList.remove('bump');
      void this.rally.offsetWidth; // restart the bump animation
      this.rally.classList.add('bump');
    }
    this.best.textContent = `Terbaik ${best}`;
  }

  showServeHint(show: boolean): void {
    if (this.hint.hidden === !show) return;
    this.hint.hidden = !show;
    this.hint.innerHTML = '<kbd>Z</kbd> servis tinggi &nbsp;·&nbsp; <kbd>X</kbd> servis pendek';
  }

  /** Big bouncy call-out over the net for the near player's good hits. */
  hit(side: Side, shot: ShotType, quality: Quality): void {
    if (side !== 'near') return;
    let text: string | null = null;
    if (quality === 'perfect') text = shot === 'smash' ? 'SMASH!' : 'PERFECT!';
    else if (shot === 'smash') text = 'SMASH!';
    else if (quality === 'weak') text = 'Telat…';
    if (!text) return;
    this.pop.textContent = text;
    this.pop.className = `pop ${quality}`;
    this.pop.hidden = false;
    void this.pop.offsetWidth;
    this.pop.classList.add('show');
    this.popTimer = 0.9;
  }

  whiff(): void {
    this.pop.textContent = 'Meleset!';
    this.pop.className = 'pop weak';
    this.pop.hidden = false;
    void this.pop.offsetWidth;
    this.pop.classList.add('show');
    this.popTimer = 0.7;
  }

  land(reason: EndReason, winner: Side): void {
    const text = reason === 'net' ? 'NET!' : reason === 'out' ? 'OUT!' : winner === 'near' ? 'MASUK!' : 'Lolos…';
    this.banner.textContent = text;
    this.banner.className = `banner ${winner === 'near' ? 'win' : 'lose'}`;
    this.banner.hidden = false;
    void this.banner.offsetWidth;
    this.banner.classList.add('show');
    this.bannerTimer = 1.3;
  }

  update(dt: number): void {
    if (this.popTimer > 0 && (this.popTimer -= dt) <= 0) this.pop.hidden = true;
    if (this.bannerTimer > 0 && (this.bannerTimer -= dt) <= 0) this.banner.hidden = true;
  }
}
