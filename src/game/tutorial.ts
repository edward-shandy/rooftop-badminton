// The first-rally tutorial: a short run of steps over practice rallies with the practice
// partner. Each step ends when the player has done the thing it teaches (or, for the
// harder ones, after enough tries, so nobody gets stuck). Pure logic, fed with the
// player's movement input and the game events.

import type { MoveInput } from './player';
import type { GameEvent } from './game';

export type TutorialStep = 'move' | 'serve' | 'return' | 'perfect' | 'shots' | 'done';
export const TUTORIAL_STEPS: TutorialStep[] = ['move', 'serve', 'return', 'perfect', 'shots', 'done'];

/** Seconds of movement input for the move step. */
export const MOVE_SECONDS = 0.8;
/** Returns needed in the return step. */
export const RETURNS = 2;
/** Hits after which the perfect and shots steps move on anyway. */
export const PATIENCE = 5;

/** A short note on what just happened, shown for a moment. */
export type TutorialTip = 'whiff' | 'lost' | 'nice' | null;

export class Tutorial {
  step: TutorialStep = 'move';
  /** Progress within the step: seconds moved, or hits counted. */
  count = 0;
  tip: TutorialTip = null;

  /** 1-based step number for the card, and how many steps teach something. */
  get number(): number {
    return TUTORIAL_STEPS.indexOf(this.step) + 1;
  }
  static readonly TEACHING_STEPS = TUTORIAL_STEPS.length - 1;

  /** Feed every frame; returns true when the step changed. */
  update(dt: number, move: MoveInput, events: GameEvent[]): boolean {
    const before = this.step;
    this.tip = null;
    if (this.step === 'move' && Math.hypot(move.x, move.forward) > 0.2) {
      this.count += dt;
      if (this.count >= MOVE_SECONDS) this.next();
    }
    for (const e of events) this.onEvent(e);
    return this.step !== before;
  }

  private onEvent(e: GameEvent): void {
    if (e.type === 'whiff' && e.side === 'near') this.tip = 'whiff';
    if (e.type === 'land' && e.winner === 'far' && this.step !== 'move' && this.step !== 'serve') this.tip = 'lost';
    if (e.type !== 'hit' || e.side !== 'near') return;
    const serve = e.shot === 'serveHigh' || e.shot === 'serveShort';
    switch (this.step) {
      case 'serve':
        // Any hit counts: a player who already has the shuttle in play should not wait.
        this.next();
        break;
      case 'return':
        if (!serve && ++this.count >= RETURNS) this.next();
        else if (!serve) this.tip = 'nice';
        break;
      case 'perfect':
        if (serve) break;
        if (e.quality === 'perfect' || ++this.count >= PATIENCE) this.next();
        break;
      case 'shots':
        if (serve) break;
        if (e.shot === 'smash' || e.shot === 'drop' || e.shot === 'net' || ++this.count >= PATIENCE) this.next();
        break;
    }
  }

  private next(): void {
    this.step = TUTORIAL_STEPS[TUTORIAL_STEPS.indexOf(this.step) + 1] ?? 'done';
    this.count = 0;
    this.tip = null;
  }
}
