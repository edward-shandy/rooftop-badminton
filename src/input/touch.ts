// Touch controls for phones and tablets: a joystick that always sits in the bottom-left
// corner (it jumps to wherever the thumb lands on the left half, and goes home on release;
// push it far to run) and SMASH and DROP buttons on the right. The hamburger menu holds
// pause and the rest. They appear on touch screens, on the first touch, or with ?touch=1.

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
  /** Called once when the controls first appear. */
  onShow: () => void = () => {};

  constructor(host: HTMLElement) {
    host.insertAdjacentHTML(
      'beforeend',
      `<div class="touch" hidden>
         <div class="touch-stick-zone"><div class="touch-base"><div class="touch-knob"></div></div></div>
         <button type="button" class="touch-btn smash" data-btn="power">${T.hintSmash}</button>
         <button type="button" class="touch-btn drop" data-btn="soft">${T.hintDrop}</button>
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
      this.base.classList.add('on', 'moved');
      this.moveKnob(e.clientX, e.clientY);
    });
    zone.addEventListener('pointermove', (e) => {
      if (this.stick?.id === e.pointerId) this.moveKnob(e.clientX, e.clientY);
    });
    const release = (e: PointerEvent) => {
      if (this.stick?.id !== e.pointerId) return;
      this.stick = null;
      this.vec = { x: 0, y: 0 };
      this.base.classList.remove('on', 'moved');
      // Back to its home in the corner (set by CSS).
      this.base.style.left = '';
      this.base.style.top = '';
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
    // Show on touch screens, on the first touch anywhere, or with ?touch=1 for testing.
    if (matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch')) this.show();
    addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.show();
    });
  }

  get active(): boolean {
    return this.shown;
  }

  /** Hide while a menu covers the game. */
  setVisible(on: boolean): void {
    // Called every frame: only touch the page when it changes.
    const hidden = !(on && this.shown);
    if (this.root.hidden !== hidden) this.root.hidden = hidden;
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
