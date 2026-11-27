import type { MoveInput } from '../game/player';

/** Tracks held keys by physical position (`KeyboardEvent.code`), so it works on any layout. */
export class Keyboard {
  private readonly held = new Set<string>();

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      this.held.add(e.code);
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
}
