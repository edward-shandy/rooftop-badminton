import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import data from '../../shared/court.json';
import type { Side } from '../game/court';
import type { Swing } from '../game/rally';
import { CONTACT_DELAY, SWING_TIME } from '../game/shots';

const PAL = data.palette;

/** Character height on court, metres. Contact heights in shots.ts assume about this. */
const HEIGHT = 1.5;
/** How high a smash jump lifts the player, metres. */
const JUMP_HEIGHT = 0.45;
/** Ground speed at which the run clip plays at normal speed, m/s. */
const RUN_CLIP_SPEED = 4.6;

export type Skin = 'skaterMaleA' | 'skaterFemaleA' | 'criminalMaleA' | 'cyborgFemaleA';

export interface CharacterAsset {
  gltf: GLTF;
  skins: Record<Skin, THREE.Texture>;
  /** Uniform scale that makes the model HEIGHT metres tall. */
  scale: number;
}

const BASE = `${import.meta.env.BASE_URL}assets/characters/`;

/**
 * Loads Kenney's Animated Characters Protagonists (CC0), converted by
 * blender/build_characters.py: one rigged model with idle/run/jump clips, plus PNG skins.
 */
export async function loadCharacterAsset(): Promise<CharacterAsset> {
  const tl = new THREE.TextureLoader();
  const names: Skin[] = ['skaterMaleA', 'skaterFemaleA', 'criminalMaleA', 'cyborgFemaleA'];
  const [gltf, ...textures] = await Promise.all([
    new GLTFLoader().loadAsync(`${BASE}protagonist.glb`),
    ...names.map((n) => tl.loadAsync(`${BASE}${n}.png`)),
  ]);
  const skins = {} as Record<Skin, THREE.Texture>;
  names.forEach((n, i) => {
    const t = textures[i];
    t.flipY = false; // glTF UV convention
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter; // flat colour atlas: keep edges crisp
    skins[n] = t;
  });
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const scale = HEIGHT / (box.max.y - box.min.y);
  return { gltf, skins, scale };
}

const _q = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _qr = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const Y = new THREE.Vector3(0, 1, 0);

/** Rotates `bone` by `rot`, given in the model root's frame, about the bone's own pivot. */
function rotateInModelFrame(bone: THREE.Object3D, model: THREE.Object3D, rot: THREE.Quaternion): void {
  bone.parent!.getWorldQuaternion(_qp);
  model.getWorldQuaternion(_qr);
  const parentInModel = _qr.invert().multiply(_qp); // model -> parent
  // local' = parentInModel⁻¹ · rot · parentInModel · local
  _q.copy(parentInModel).invert().multiply(rot).multiply(parentInModel);
  bone.quaternion.premultiply(_q);
}

type V = [number, number, number];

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

/**
 * Turns `bone` so the direction to `child` points along `dir` (model frame), rotating about
 * the bone's pivot by the shortest arc.
 */
function aimBone(bone: THREE.Object3D, child: THREE.Object3D, model: THREE.Object3D, dir: V): void {
  model.getWorldQuaternion(_qr).invert();
  const from = child.getWorldPosition(_v1).sub(bone.getWorldPosition(_v2)).applyQuaternion(_qr).normalize();
  const to = _v3.set(dir[0], dir[1], dir[2]).normalize();
  rotateInModelFrame(bone, model, _qa.setFromUnitVectors(from, to));
  bone.updateMatrixWorld(true);
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * A rigged character with a racket. Locomotion blends the idle and run clips by ground
 * speed and turns the body towards where it runs (backpedalling keeps it facing the net).
 * The racket swing is animated on the right arm on top of the clips, timed by the rally's
 * swing timer; a smash adds a jump.
 */
export class PlayerView {
  readonly root = new THREE.Group();
  private readonly model: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly idle: THREE.AnimationAction;
  private readonly run: THREE.AnimationAction;
  private readonly jump: THREE.AnimationAction;
  private readonly arm: THREE.Bone;
  private readonly foreArm: THREE.Bone;
  private readonly hand: THREE.Bone;
  private readonly spine: THREE.Bone;
  private readonly racket = new THREE.Group();
  /** Direction the player faces when standing: towards the net. */
  private readonly baseYaw: number;
  private yaw: number;
  private readonly lastPos = new THREE.Vector2(NaN, NaN);
  private speed = 0;
  private wasJumping = false;

  constructor(side: Side, asset: CharacterAsset, skin: Skin) {
    this.model = cloneSkinned(asset.gltf.scene);
    this.model.scale.setScalar(asset.scale);
    this.model.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
        const mesh = o as THREE.SkinnedMesh;
        const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
        mat.map = asset.skins[skin];
        mat.roughness = 0.85;
        mat.metalness = 0;
        mat.transparent = false;
        mat.opacity = 1;
        mat.alphaTest = 0;
        mat.side = THREE.FrontSide;
        mesh.material = mat;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false; // skinned bounds do not follow the animation
      }
    });
    this.root.add(this.model);

    const bone = (name: string) => {
      const b = this.model.getObjectByName(name);
      if (!b) throw new Error(`missing bone ${name}`);
      return b as THREE.Bone;
    };
    this.arm = bone('RightArm');
    this.foreArm = bone('RightForeArm');
    this.hand = bone('RightHand');
    this.spine = bone('Spine');

    this.mixer = new THREE.AnimationMixer(this.model);
    const clip = (name: string) => {
      const c = asset.gltf.animations.find((a) => a.name === name);
      if (!c) throw new Error(`missing clip ${name}`);
      return this.mixer.clipAction(c);
    };
    this.idle = clip('idle');
    this.run = clip('run');
    this.jump = clip('jump');
    this.jump.setLoop(THREE.LoopOnce, 1);
    this.jump.clampWhenFinished = true;
    for (const a of [this.idle, this.run]) a.play();
    this.run.setEffectiveWeight(0);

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
  }

  /** Adds the racket to the scene; call once after adding `root`. */
  attach(scene: THREE.Object3D): void {
    scene.add(this.racket);
  }

  update(x: number, z: number, swing: Swing | null, dt: number): void {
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
    this.run.setEffectiveWeight(runW);
    this.idle.setEffectiveWeight(1 - runW);
    this.run.timeScale = THREE.MathUtils.clamp(this.speed / RUN_CLIP_SPEED, 0.6, 1.5);

    // Turn towards the run, but keep facing the net when standing, swinging or backpedalling.
    let target = this.baseYaw;
    if (!swing && this.speed > 1) {
      const diff = wrapAngle(Math.atan2(mx, mz) - this.baseYaw);
      if (Math.abs(diff) < 1.9) target = this.baseYaw + diff * 0.8;
    }
    this.yaw += wrapAngle(target - this.yaw) * Math.min(1, dt * 10);
    this.root.rotation.y = this.yaw;

    // Smash jump plays the jump clip over the swing.
    const jumping = !!swing?.jump;
    if (jumping && !this.wasJumping) {
      this.jump.reset();
      this.jump.timeScale = this.jump.getClip().duration / SWING_TIME;
      this.jump.setEffectiveWeight(1).fadeIn(0.05).play();
    } else if (!jumping && this.wasJumping) {
      this.jump.fadeOut(0.15);
    }
    this.wasJumping = jumping;
    this.model.position.y = jumping ? (JUMP_HEIGHT / this.model.scale.y) * Math.sin(Math.PI * Math.min(1, swing!.t / SWING_TIME)) : 0;

    this.mixer.update(dt);
    this.root.updateMatrixWorld(true);
    this.poseArm(swing);
    this.placeRacket();
  }

  /**
   * Racket arm on top of the clip. In the model frame the character faces +z and its right
   * side is -x. `raise` turns the arm about +z (0 = hanging, -π/2 = out to the side, -π =
   * overhead); `chop` then tips it about +x (forward is positive).
   */
  private poseArm(swing: Swing | null): void {
    const p = armPose(swing);
    if (p.twist) {
      rotateInModelFrame(this.spine, this.model, _qb.setFromAxisAngle(Y, p.twist));
      this.spine.updateMatrixWorld(true);
    }
    aimBone(this.arm, this.foreArm, this.model, p.upper);
    aimBone(this.foreArm, this.hand, this.model, p.fore);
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
