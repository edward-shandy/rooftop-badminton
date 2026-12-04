import * as THREE from 'three';
import data from '../../shared/court.json';
import type { Side } from '../game/court';
import type { Swing } from '../game/rally';
import { CONTACT_DELAY, SWING_TIME } from '../game/shots';
import { mergeRigid, Rig, wrapAngle, type CharacterAsset, type Look, type V } from './character';

const PAL = data.palette;

/** How high a smash jump lifts the player, metres. */
const JUMP_HEIGHT = 0.45;
/** Ground speed at which the run clip plays at normal speed, m/s. */
const RUN_CLIP_SPEED = 4.6;

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

/**
 * A racket-arm pose as directions in the model frame (the character faces +z, its right side
 * is -x, up is +y): where the upper arm points, where the forearm points, and a spine twist.
 * The racket always continues the forearm.
 */
export interface ArmPose {
  upper: V;
  fore: V;
  twist: number;
}

const READY: ArmPose = { upper: [-0.75, -0.45, 0.5], fore: [-0.2, 0.85, 0.5], twist: 0 };
const POWER_WIND: ArmPose = { upper: [-0.9, 0.35, -0.25], fore: [0.15, 0.55, -0.8], twist: -0.45 };
const POWER_HIT: ArmPose = { upper: [-0.35, 0.93, 0.1], fore: [-0.15, 0.85, 0.5], twist: 0.1 };
const POWER_FOLLOW: ArmPose = { upper: [0.15, -0.35, 0.92], fore: [0.55, -0.65, 0.5], twist: 0.4 };
const SOFT_BACK: ArmPose = { upper: [-0.85, -0.35, 0.35], fore: [-0.7, 0.35, -0.6], twist: -0.2 };
const SOFT_HIT: ArmPose = { upper: [-0.5, -0.2, 0.85], fore: [-0.25, 0.25, 0.95], twist: 0.1 };
/** Celebrating: racket thrust up. */
const RAISED: ArmPose = { upper: [-0.3, 0.95, 0.05], fore: [-0.1, 1, 0.15], twist: 0 };
/** Dejected: racket hanging by the leg. */
const HANGING: ArmPose = { upper: [-0.2, -1, 0.08], fore: [-0.1, -1, 0.25], twist: 0 };

/** Racket-arm pose for a moment of the swing (null = ready position). */
export function armPose(swing: Swing | null): ArmPose {
  if (!swing) return READY;
  const t = swing.t;
  const after = Math.min(1, (t - CONTACT_DELAY) / (SWING_TIME - CONTACT_DELAY));
  if (swing.button === 'power') {
    if (t < CONTACT_DELAY * 0.65) return mix(READY, POWER_WIND, t / (CONTACT_DELAY * 0.65));
    if (t < CONTACT_DELAY) return mix(POWER_WIND, POWER_HIT, (t - CONTACT_DELAY * 0.65) / (CONTACT_DELAY * 0.35));
    return after < 0.6 ? mix(POWER_HIT, POWER_FOLLOW, after / 0.6) : mix(POWER_FOLLOW, READY, (after - 0.6) / 0.4);
  }
  if (t < CONTACT_DELAY * 0.6) return mix(READY, SOFT_BACK, t / (CONTACT_DELAY * 0.6));
  if (t < CONTACT_DELAY) return mix(SOFT_BACK, SOFT_HIT, (t - CONTACT_DELAY * 0.6) / (CONTACT_DELAY * 0.4));
  return mix(SOFT_HIT, READY, after);
}

const lerp = THREE.MathUtils.lerp;

function mix(a: ArmPose, b: ArmPose, k: number): ArmPose {
  const e = k * k * (3 - 2 * k); // smoothstep
  const v = (x: V, y: V): V => [lerp(x[0], y[0], e), lerp(x[1], y[1], e), lerp(x[2], y[2], e)];
  return { upper: v(a.upper, b.upper), fore: v(a.fore, b.fore), twist: lerp(a.twist, b.twist, e) };
}

/** `point`: a quick fist pump. `win`: arms up and hopping. `lose`: head and shoulders down. */
export type Celebration = 'point' | 'win' | 'lose';

/**
 * A rigged player with a cap and a racket. Locomotion blends the idle and run clips by ground
 * speed and turns the body towards where it runs (backpedalling keeps it facing the net).
 * The racket swing is animated on the right arm on top of the clips, timed by the rally's
 * swing timer; a smash adds a jump. Celebrations pose the arms, spine and head on top.
 */
export class PlayerView {
  readonly root = new THREE.Group();
  private readonly rig: Rig;
  private readonly arm: THREE.Bone;
  private readonly foreArm: THREE.Bone;
  private readonly hand: THREE.Bone;
  private readonly leftArm: THREE.Bone;
  private readonly leftForeArm: THREE.Bone;
  private readonly leftHand: THREE.Bone;
  private readonly spine: THREE.Bone;
  private readonly neck: THREE.Bone;
  private readonly racket = new THREE.Group();
  /** Direction the player faces when standing: towards the net. */
  private readonly baseYaw: number;
  private yaw: number;
  private readonly lastPos = new THREE.Vector2(NaN, NaN);
  private speed = 0;
  private wasJumping = false;
  private celebration: Celebration | null = null;
  /** Set while standing in the room's line-up: where, and facing which way. */
  private faceYaw: number | null = null;
  private standX = 0;
  private standZ = 0;
  private celebrationT = 0;

  constructor(side: Side, asset: CharacterAsset, look: Look) {
    this.rig = new Rig(asset, look);
    this.root.add(this.rig.model);
    this.arm = this.rig.bone('RightArm');
    this.foreArm = this.rig.bone('RightForeArm');
    this.hand = this.rig.bone('RightHand');
    this.leftArm = this.rig.bone('LeftArm');
    this.leftForeArm = this.rig.bone('LeftForeArm');
    this.leftHand = this.rig.bone('LeftHand');
    this.spine = this.rig.bone('Spine');
    this.neck = this.rig.bone('Neck');
    this.buildRacket();

    // The model faces +z; the near player faces the net at -z.
    this.baseYaw = side === 'near' ? Math.PI : 0;
    this.yaw = this.baseYaw;
    this.root.rotation.y = this.yaw;
  }

  /** The racket is a separate object, placed every frame from the forearm and hand bones. */
  private buildRacket(): void {
    const mat = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.26, 8), mat(PAL.netDark));
    handle.position.y = 0.1;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 6), mat('#d9d2c4'));
    shaft.position.y = 0.33;
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.012, 8, 28), mat(PAL.terracotta));
    frame.position.y = 0.53;
    frame.scale.set(0.8, 1.05, 1);
    const strings = new THREE.Mesh(
      new THREE.CircleGeometry(0.115, 24),
      new THREE.MeshStandardMaterial({ color: PAL.cream, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
    );
    strings.position.y = 0.53;
    strings.scale.set(0.8, 1.05, 1);
    for (const m of [handle, shaft, frame]) m.castShadow = true;
    this.racket.add(handle, shaft, frame, strings);
    // Handle, shaft and frame as one draw call (the see-through strings stay apart).
    mergeRigid(this.racket);
  }

  /** Adds the racket to the scene; call once after adding `root`. */
  attach(scene: THREE.Object3D): void {
    scene.add(this.racket);
  }

  /**
   * Stands the player at a spot, turned to `yaw` (0 faces the camera end, +z), without the
   * jump counting as running: for the room's line-up. `update` keeps the stance.
   */
  standAt(x: number, z: number, yaw: number): void {
    if (this.faceYaw === null || Math.hypot(x - this.root.position.x, z - this.root.position.z) > 0.01) this.lastPos.set(NaN, NaN);
    this.faceYaw = yaw;
    this.standX = x;
    this.standZ = z;
  }

  /** Back to match play: face the net when standing. */
  play(): void {
    this.faceYaw = null;
  }

  /** Shows or hides the player and their racket (a doubles partner sits out singles). */
  setVisible(on: boolean): void {
    this.root.visible = on;
    this.racket.visible = on;
  }

  /** Removes the player and racket from the scene and frees their materials. */
  dispose(): void {
    this.root.parent?.remove(this.root);
    this.racket.parent?.remove(this.racket);
    this.racket.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        if (!m.userData.sharedMaterial) (m.material as THREE.Material).dispose();
      }
    });
    this.rig.dispose();
  }

  /** Starts a celebration, or stops it with null. */
  celebrate(kind: Celebration | null): void {
    this.celebration = kind;
    this.celebrationT = 0;
  }

  update(x: number, z: number, swing: Swing | null, dt: number): void {
    const rig = this.rig;
    if (this.faceYaw !== null) {
      x = this.standX;
      z = this.standZ;
    }
    // Ground speed from the position change, smoothed.
    let mx = 0;
    let mz = 0;
    if (!Number.isNaN(this.lastPos.x) && dt > 0) {
      mx = (x - this.lastPos.x) / dt;
      mz = (z - this.lastPos.y) / dt;
      const s = Math.hypot(mx, mz);
      this.speed += (s - this.speed) * Math.min(1, dt * 12);
    }
    this.lastPos.set(x, z);
    this.root.position.set(x, 0, z);

    // Locomotion: idle <-> run by speed.
    const runW = THREE.MathUtils.clamp((this.speed - 0.4) / 1.8, 0, 1);
    rig.run.setEffectiveWeight(runW);
    rig.idle.setEffectiveWeight(1 - runW);
    rig.run.timeScale = THREE.MathUtils.clamp(this.speed / RUN_CLIP_SPEED, 0.6, 1.5);

    // Turn towards the run, but keep facing the net when standing, swinging or backpedalling.
    let target = this.faceYaw ?? this.baseYaw;
    if (!swing && this.speed > 1 && this.faceYaw === null) {
      const diff = wrapAngle(Math.atan2(mx, mz) - this.baseYaw);
      if (Math.abs(diff) < 1.9) target = this.baseYaw + diff * 0.8;
    }
    this.yaw += wrapAngle(target - this.yaw) * Math.min(1, dt * 10);
    this.root.rotation.y = this.yaw;

    // Smash jump plays the jump clip over the swing.
    const jumping = !!swing?.jump;
    if (jumping && !this.wasJumping) {
      rig.jump.reset();
      rig.jump.timeScale = rig.jump.getClip().duration / SWING_TIME;
      rig.jump.setEffectiveWeight(1).fadeIn(0.05).play();
    } else if (!jumping && this.wasJumping) {
      rig.jump.fadeOut(0.15);
    }
    this.wasJumping = jumping;
    let lift = jumping ? JUMP_HEIGHT * Math.sin(Math.PI * Math.min(1, swing!.t / SWING_TIME)) : 0;

    this.celebrationT += dt;
    if (this.celebration === 'point' && this.celebrationT > 1.1) this.celebration = null;
    if (this.celebration === 'win') lift = 0.28 * Math.abs(Math.sin(this.celebrationT * 5.5));
    // (Metres in the root's space; the model's own scale does not apply here.)
    rig.model.position.y = lift - rig.groundDrop;

    this.root.updateMatrixWorld(true);
    rig.updateClips(dt);
    this.pose(swing);
    this.placeRacket();
  }

  private pose(swing: Swing | null): void {
    const rig = this.rig;
    let p = armPose(swing);
    const c = this.celebration;
    const t = this.celebrationT;
    if (c === 'point') {
      // Up fast, hold, and back down.
      const k = t < 0.15 ? t / 0.15 : t < 0.8 ? 1 : Math.max(0, 1 - (t - 0.8) / 0.3);
      p = mix(p, RAISED, k);
    } else if (c === 'win') {
      p = RAISED;
      const wave = 0.25 * Math.sin(t * 9);
      rig.aim(this.leftArm, this.leftForeArm, [0.35, 0.93, 0.05]);
      rig.aim(this.leftForeArm, this.leftHand, [0.2 + wave, 1, 0.1]);
    } else if (c === 'lose') {
      p = HANGING;
      const k = Math.min(1, t / 0.6);
      rig.turn(this.spine, X, 0.32 * k);
      rig.turn(this.neck, X, 0.4 * k);
    }
    rig.turn(this.spine, Y, p.twist);
    rig.aim(this.arm, this.foreArm, p.upper);
    rig.aim(this.foreArm, this.hand, p.fore);
  }

  /** Puts the racket in the hand, pointing along the forearm, strings facing forward. */
  private placeRacket(): void {
    const elbow = this.foreArm.getWorldPosition(_v1);
    const wrist = this.hand.getWorldPosition(_v2);
    const dir = _v3.subVectors(wrist, elbow).normalize();
    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const zAxis = forward.sub(dir.clone().multiplyScalar(forward.dot(dir))).normalize();
    if (zAxis.lengthSq() < 1e-6) zAxis.set(0, 0, 1);
    const xAxis = new THREE.Vector3().crossVectors(dir, zAxis);
    _m.makeBasis(xAxis, dir, zAxis);
    this.racket.quaternion.setFromRotationMatrix(_m);
    this.racket.position.copy(wrist).addScaledVector(dir, -0.04);
  }
}
