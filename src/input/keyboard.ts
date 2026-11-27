import type { MoveInput } from '../game/player';
import type { Button } from '../game/shots';

const PRESS_KEYS: Record<string, Button> = {
  KeyZ: 'power',
  KeyJ: 'power',
  KeyX: 'soft',
  KeyK: 'soft',
};

/** Tracks held keys by physical position (`KeyboardEvent.code`), so it works on any layout. */
export class Keyboard {
  private readonly held = new Set<string>();
  private presses: Button[] = [];

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      this.held.add(e.code);
      const button = PRESS_KEYS[e.code];
      if (button && !e.repeat) this.presses.push(button);
    });
    target.addEventListener('keyup', (e) => this.held.delete(e.code));
    target.addEventListener('blur', () => this.held.clear());
  }

  private down(...codes: string[]): boolean {
    return codes.some((c) => this.held.has(c));
  }

  move(): MoveInput {
    const x = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
    const forward = (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0);
    return { x, forward, run: this.down('ShiftLeft', 'ShiftRight') };
  }

  /** Button presses since the last call, oldest first. */
  takePresses(): Button[] {
    const p = this.presses;
    this.presses = [];
    return p;
  }
}
