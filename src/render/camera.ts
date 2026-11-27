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
  /** Past this depth the camera dollies back with the player so their feet stay in frame. */
  private readonly dollyFrom = 4.2;
  private readonly dollyAmount = 0.9;
  private x = 0;
  private z = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(38, aspect, 0.1, 900);
    this.update(0, 0, 1);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    // Keep the whole court width in view on tall (portrait) screens.
    this.camera.fov = aspect < 1 ? 38 / Math.max(aspect, 0.55) : 38;
    this.camera.updateProjectionMatrix();
  }

  /** Eases towards the player's position. `dt` in seconds. */
  update(playerX: number, playerZ: number, dt: number): void {
    const k = 1 - Math.exp(-dt * 4);
    this.x += (playerX - this.x) * k;
    this.z += (playerZ - this.z) * k;
    const back = Math.max(0, this.z - this.dollyFrom) * this.dollyAmount;
    this.camera.position.set(this.base.x + this.x * this.followPos, this.base.y + back * 0.25, this.base.z + back);
    this.camera.lookAt(this.aim.x + this.x * this.followAim, this.aim.y, this.aim.z + back * 0.6);
  }
}
