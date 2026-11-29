// Touch controls for phones and tablets: a floating joystick on the left half of the screen
// (push it far to run), SMASH and DROP buttons on the right, and a pause button. They appear
// on touch screens, or as soon as the screen is touched.

import type { MoveInput } from '../game/player';
import type { Button } from '../game/shots';
import { T } from '../ui/strings';

/** Joystick travel in CSS pixels; past RUN_AT of it the player runs. */
const RADIUS = 56;
const RUN_AT = 0.85;

export class TouchControls {
  private readonly root: HTMLElement;
  private readonly base: HTMLElement;
  private readonly knob: HTMLElement;
  private stick: { id: number; x: number; y: number } | null = null;
  private vec = { x: 0, y: 0 };
  private presses: Button[] = [];
  private shown = false;
  onPause: () => void = () => {};
  /** Called once when the controls first appear. */
  onShow: () => void = () => {};

  constructor(host: HTMLElement) {
    host.insertAdjacentHTML(
      'beforeend',
      `<div class="touch" hidden>
         <div class="touch-stick-zone"><div class="touch-base"><div class="touch-knob"></div></div></div>
         <button type="button" class="touch-btn smash" data-btn="power">${T.hintSmash}</button>
         <button type="button" class="touch-btn drop" data-btn="soft">${T.hintDrop}</button>
         <button type="button" class="touch-pause" aria-label="${T.pause}">
           <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.5" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1.5" fill="currentColor"/></svg>
         </button>
       </div>`,
    );
    this.root = host.querySelector('.touch')!;
    this.base = this.root.querySelector('.touch-base')!;
    this.knob = this.root.querySelector('.touch-knob')!;
    const zone = this.root.querySelector<HTMLElement>('.touch-stick-zone')!;

    zone.addEventListener('pointerdown', (e) => {
      if (this.stick) return;
      e.preventDefault();
      try {
        zone.setPointerCapture(e.pointerId); // keep the drag even if the finger leaves the zone
      } catch {
        // capture can fail for an unusual pointer; the stick still works without it
      }
      this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.base.style.left = `${e.clientX}px`;
      this.base.style.top = `${e.clientY}px`;
      this.base.classList.add('on');
      this.moveKnob(e.clientX, e.clientY);
    });
    zone.addEventListener('pointermove', (e) => {
      if (this.stick?.id === e.pointerId) this.moveKnob(e.clientX, e.clientY);
    });
    const release = (e: PointerEvent) => {
      if (this.stick?.id !== e.pointerId) return;
      this.stick = null;
      this.vec = { x: 0, y: 0 };
      this.base.classList.remove('on');
      this.knob.style.transform = 'translate(-50%, -50%)';
    };
    zone.addEventListener('pointerup', release);
    zone.addEventListener('pointercancel', release);

    this.root.querySelectorAll<HTMLButtonElement>('.touch-btn').forEach((b) => {
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.presses.push(b.dataset.btn as Button);
        b.classList.add('down');
      });
      const up = () => b.classList.remove('down');
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('pointerleave', up);
    });
    this.root.querySelector('.touch-pause')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.onPause();
    });

    // Show on touch screens, or on the first touch anywhere.
    if (matchMedia('(pointer: coarse)').matches) this.show();
    addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.show();
    });
  }

  get active(): boolean {
    return this.shown;
  }

  /** Hide while a menu covers the game. */
  setVisible(on: boolean): void {
    this.root.hidden = !(on && this.shown);
  }

  private show(): void {
    if (this.shown) return;
    this.shown = true;
    this.root.hidden = false;
    document.body.classList.add('touch-ui');
    this.onShow();
  }

  private moveKnob(x: number, y: number): void {
    if (!this.stick) return;
    let dx = x - this.stick.x;
    let dy = y - this.stick.y;
    const d = Math.hypot(dx, dy);
    if (d > RADIUS) {
      dx *= RADIUS / d;
      dy *= RADIUS / d;
    }
    this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    // Screen up is towards the net (forward); a small dead zone stops drift.
    const k = Math.min(1, d / RADIUS);
    this.vec = k < 0.15 ? { x: 0, y: 0 } : { x: dx / RADIUS, y: -dy / RADIUS };
  }

  move(): MoveInput {
    const run = Math.hypot(this.vec.x, this.vec.y) >= RUN_AT;
    return { x: this.vec.x, forward: this.vec.y, run };
  }

  takePresses(): Button[] {
    const p = this.presses;
    this.presses = [];
    return p;
  }
}

/**
 * Stops phone browsers from zooming or scrolling the page on double taps and pinches; pinch
 * on the court is the game's own camera zoom.
 */
export function preventPageZoom(): void {
  const block = (e: Event) => e.preventDefault();
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, block, { passive: false });
  document.addEventListener('dblclick', block, { passive: false });
}
