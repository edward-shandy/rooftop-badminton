// The player's camera zoom: the − / + buttons and slider in the quick menu, the mouse wheel
// or trackpad over the court, a two-finger pinch on touch screens, and the - / = keys.
// Remembered per browser.
// Same idea as Chef Intern's zoom.

import { MAX_ZOOM, MIN_ZOOM } from '../render/camera';

const STORE_KEY = 'rooftop-badminton:zoom';
export const ZOOM_STEP = 0.15;

const clamp = (v: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number.isFinite(v) ? v : 1));

export class Zoom {
  private value = 1;
  private readonly listeners = new Set<(zoom: number) => void>();

  constructor() {
    try {
      this.value = clamp(Number(localStorage.getItem(STORE_KEY) ?? 1));
    } catch {
      // storage blocked: start at the default
    }
  }

  get(): number {
    return this.value;
  }

  set(v: number): void {
    const next = Math.round(clamp(v) * 100) / 100;
    if (next === this.value) return;
    this.value = next;
    try {
      localStorage.setItem(STORE_KEY, String(next));
    } catch {
      // still applies for this visit
    }
    for (const l of this.listeners) l(next);
  }

  onChange(listener: (zoom: number) => void): void {
    this.listeners.add(listener);
  }

  /** Wires the mouse wheel, pinch and keys on the canvas (the buttons are in the quick menu). */
  wire(canvas: HTMLCanvasElement): void {
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.set(this.value * Math.exp(-e.deltaY * 0.0015));
      },
      { passive: false },
    );

    const touches = new Map<number, { x: number; y: number }>();
    let pinch: { distance: number; zoom: number } | null = null;
    const spread = () => {
      const [a, b] = [...touches.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) pinch = { distance: spread(), zoom: this.value };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size === 2 && pinch.distance > 0) this.set(pinch.zoom * (spread() / pinch.distance));
    });
    const lift = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = null;
    };
    canvas.addEventListener('pointerup', lift);
    canvas.addEventListener('pointercancel', lift);

    addEventListener('keydown', (e) => {
      if (e.code === 'Equal' || e.code === 'NumpadAdd') this.set(this.value + ZOOM_STEP);
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.set(this.value - ZOOM_STEP);
    });
  }
}
