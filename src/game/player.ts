// Player movement on the floor. Pure logic: no Three.js imports in src/game.
import { COURT, HALF_LENGTH, type Side } from './court';

export const WALK_SPEED = 4.2; // m/s
export const RUN_SPEED = 6.0; // m/s, while Shift is held

/** How far past the lines a player may wander: into the run-off, never across the net. */
const SIDE_RUNOFF = 1.2;
const BACK_RUNOFF = 2.0;
const NET_GAP = 0.35;

export interface PlayerState {
  x: number;
  z: number;
  side: Side;
}

export interface MoveInput {
  /** -1..1, positive is screen right. */
  x: number;
  /** -1..1, positive is away from the camera (towards the net for the near player). */
  forward: number;
  run: boolean;
}

export function createPlayer(side: Side): PlayerState {
  const z = (HALF_LENGTH - 1.6) * (side === 'near' ? 1 : -1);
  return { x: 0, z, side };
}

/** Advances the player by dt seconds and keeps them inside their own half. */
export function stepPlayer(p: PlayerState, input: MoveInput, dt: number): void {
  let ix = input.x;
  let iz = -input.forward; // forward means towards negative z on screen
  const len = Math.hypot(ix, iz);
  if (len > 1) {
    ix /= len;
    iz /= len;
  }
  const speed = input.run ? RUN_SPEED : WALK_SPEED;
  p.x += ix * speed * dt;
  p.z += iz * speed * dt;
  clampToHalf(p);
}

export function clampToHalf(p: PlayerState): void {
  const maxX = COURT.widthDoubles / 2 + SIDE_RUNOFF;
  p.x = Math.min(maxX, Math.max(-maxX, p.x));
  const near = NET_GAP;
  const far = HALF_LENGTH + BACK_RUNOFF;
  if (p.side === 'near') p.z = Math.min(far, Math.max(near, p.z));
  else p.z = Math.min(-near, Math.max(-far, p.z));
}
