import type { MoveInput } from '../game/player';
import type { Button } from '../game/shots';

/**
 * F (smash / clear) and Space (drop / net shot) sit under the left hand next to WASD. J/K
 * suit players who hit with the right hand, Z/X players who move with the arrow keys.
 */
const PRESS_KEYS: Record<string, Button> = {
  KeyF: 'power',
  Space: 'soft',
  KeyJ: 'power',
  KeyK: 'soft',
  KeyZ: 'power',
  KeyX: 'soft',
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
    target.addEventListener('keyup', (e) => {
      // Space is a shot key: never let it also press a focused button or scroll the page.
      if (e.code === 'Space') e.preventDefault();
      this.held.delete(e.code);
    });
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
