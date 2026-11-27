import * as THREE from 'three';

/**
 * The broadcast camera: fixed high behind the near baseline, looking down the court like a
 * TV shot. It only slides a little sideways to follow the player and never rotates freely.
 */
export class BroadcastCamera {
  readonly camera: THREE.PerspectiveCamera;

  /** Camera position when the player stands on the centre line. */
  private readonly base = new THREE.Vector3(0, 6.0, 15.0);
  /** Point the camera aims at when the player stands on the centre line. */
  private readonly aim = new THREE.Vector3(0, 0.9, -3.0);
  /** How much of the player's sideways offset the camera and its aim follow. */
  private readonly followPos = 0.3;
  private readonly followAim = 0.18;
  private x = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(38, aspect, 0.1, 900);
    this.update(0, 1);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    // Keep the whole court width in view on tall (portrait) screens.
    this.camera.fov = aspect < 1 ? 38 / Math.max(aspect, 0.55) : 38;
    this.camera.updateProjectionMatrix();
  }

  /** Eases towards the player's x. `dt` in seconds. */
  update(playerX: number, dt: number): void {
    const k = 1 - Math.exp(-dt * 4);
    this.x += (playerX - this.x) * k;
    this.camera.position.set(this.base.x + this.x * this.followPos, this.base.y, this.base.z);
    this.camera.lookAt(this.aim.x + this.x * this.followAim, this.aim.y, this.aim.z);
  }
}
