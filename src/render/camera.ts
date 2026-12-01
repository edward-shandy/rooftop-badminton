import * as THREE from 'three';

export const MIN_ZOOM = 0.8;
export const MAX_ZOOM = 1.8;

/**
 * The broadcast camera: fixed high behind the near baseline, looking down the court like a
 * TV shot. It only slides a little sideways to follow the player and never rotates freely.
 * The player's zoom moves it closer to or further from the court along its line of sight;
 * close up it follows the player more.
 */
export class BroadcastCamera {
  readonly camera: THREE.PerspectiveCamera;

  /** Camera position at zoom 1 when the player stands on the centre line. */
  private readonly base = new THREE.Vector3(0, 6.8, 16.5);
  /**
   * Point the camera aims at when the player stands on the centre line. Aimed a little high
   * so the frame shows a strip of sunset sky above the skyline, as in the references.
   */
  private readonly aim = new THREE.Vector3(0, 1.6, -4.5);
  /**
   * Vertical field of view on landscape screens. Wide on purpose: it shows the skyline and
   * the sky above it, like the portrait view does. Portrait screens widen it further so the
   * whole court width fits.
   */
  private static readonly FOV = 54;
  /** Past this depth the camera dollies back with the player so their feet stay in frame. */
  private readonly dollyFrom = 4.2;
  private readonly dollyAmount = 0.9;
  private x = 0;
  private z = 0;
  private zoom = 1;
  private readonly tmp = new THREE.Vector3();
  /** Current shake strength (metres of jitter) and how long it lasts. */
  private shakeAmp = 0;
  private shakeT = 0;
  private shakeLen = 0;

  constructor(aspect: number, zoom = 1) {
    this.camera = new THREE.PerspectiveCamera(BroadcastCamera.FOV, aspect, 0.1, 900);
    this.zoom = zoom;
    this.setAspect(aspect);
    this.update(0, 0, 1);
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    // Portrait: keep the whole court width in view. Very wide screens (phones held
    // sideways) get a tighter view, or the court ends up a small strip in the middle.
    if (aspect < 1) this.camera.fov = 42 / Math.max(aspect, 0.55);
    else this.camera.fov = BroadcastCamera.FOV - THREE.MathUtils.clamp((aspect - 1.8) * 25, 0, 10);
    this.camera.updateProjectionMatrix();
  }

  /**
   * The home screen's shot: a slow drift around the court from behind the near baseline,
   * swaying a little side to side and up and down. `panel` says where the home panel is:
   * on the left (wide screens) the court is framed to its right; at the bottom (phones held
   * upright) the camera looks further down so the court sits above it. `t` is in seconds.
   */
  home(t: number, panel: 'left' | 'bottom'): void {
    const yaw = Math.sin(t * 0.045) * 0.24;
    const radius = 15.5;
    const height = 6.4 + Math.sin(t * 0.07) * 0.5;
    const cx = 0;
    const cz = 0.5;
    this.camera.position.set(cx + Math.sin(yaw) * radius, height, cz + Math.cos(yaw) * radius);
    // Aim past the court's centre (and to the left of it beside the panel), turned with the
    // camera so the drift reads as one smooth move.
    const side = panel === 'left' ? -2.8 : 0;
    const ahead = panel === 'left' ? -6 : 3;
    const ax = cx + side * Math.cos(yaw) + Math.sin(yaw) * ahead;
    const az = cz - side * Math.sin(yaw) + Math.cos(yaw) * ahead;
    this.camera.lookAt(ax, panel === 'left' ? 1.2 : -1.2, az);
    // Snap the follow state back to the middle, so the first match frame starts centred.
    this.x = 0;
    this.z = 0;
  }

  /**
   * The room's shot: standing on the near half facing the line-up, your team close in
   * front and the rivals across the net. `top` (phones held upright, with the panels in a
   * sheet below) raises the frame so the players sit above the sheet.
   */
  lobby(t: number, layout: 'center' | 'top'): void {
    const sway = Math.sin(t * 0.25) * 0.12;
    if (layout === 'top') {
      this.camera.position.set(sway, 2.5, 12.2);
      this.camera.lookAt(0, -1.7, 3.2);
    } else {
      this.camera.position.set(sway, 1.6, 9.4);
      this.camera.lookAt(0, 0.75, 3.6);
    }
    this.x = 0;
    this.z = 0;
  }

  /** A short jolt, e.g. on a smash. Stronger shakes override weaker ones. */
  shake(amount: number, seconds = 0.25): void {
    const left = this.shakeLen > 0 ? this.shakeAmp * Math.max(0, 1 - this.shakeT / this.shakeLen) : 0;
    if (amount < left) return;
    this.shakeAmp = amount;
    this.shakeT = 0;
    this.shakeLen = seconds;
  }

  setZoom(zoom: number): void {
    this.zoom = THREE.MathUtils.clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  }

  /** Eases towards the player's position. `dt` in seconds. */
  update(playerX: number, playerZ: number, dt: number): void {
    const k = 1 - Math.exp(-dt * 4);
    this.x += (playerX - this.x) * k;
    this.z += (playerZ - this.z) * k;
    const back = Math.max(0, this.z - this.dollyFrom) * this.dollyAmount;
    // Close up, the camera tracks the player more so they stay in frame.
    const close = THREE.MathUtils.clamp((this.zoom - 1) / (MAX_ZOOM - 1), 0, 1);
    const followPos = 0.3 + 0.5 * close;
    const followAim = 0.18 + 0.6 * close;
    const aimX = this.aim.x + this.x * followAim;
    const aimZ = this.aim.z + back * 0.6 + (this.z - this.aim.z) * 0.45 * close;
    const aimY = this.aim.y - 0.4 * close;
    // Slide along the line of sight: zoom 2 halves the distance to the aim point.
    this.tmp.set(this.base.x + this.x * followPos, this.base.y + back * 0.25, this.base.z + back);
    this.tmp.sub(this.aim).multiplyScalar(1 / this.zoom);
    this.camera.position.set(aimX + this.tmp.x, aimY + this.tmp.y, aimZ + this.tmp.z);
    this.camera.lookAt(aimX, aimY, aimZ);
    if (this.shakeLen > 0) {
      this.shakeT += dt;
      const k = Math.max(0, 1 - this.shakeT / this.shakeLen);
      const a = this.shakeAmp * k * k;
      this.camera.position.x += (Math.random() - 0.5) * 2 * a;
      this.camera.position.y += (Math.random() - 0.5) * 2 * a;
      if (k === 0) this.shakeLen = 0;
    }
  }
}
