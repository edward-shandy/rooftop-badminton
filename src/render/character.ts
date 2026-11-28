// Shared character pieces: loading the Kenney Protagonists model and its outfits, cloning a
// rigged copy with its own animation mixer, a cap on the head, and helpers to pose bones on
// top of the animation clips.

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import characters from '../../shared/characters.json';

/** Character height on court, metres. Contact heights in shots.ts assume about this. */
export const HEIGHT = 1.5;

export type SkinName = keyof typeof characters.skins;

export interface CharacterAsset {
  gltf: GLTF;
  skins: Record<SkinName, THREE.Texture>;
  /** Uniform scale that makes the model HEIGHT metres tall. */
  scale: number;
}

const BASE = `${import.meta.env.BASE_URL}assets/characters/`;

/**
 * Loads the model (converted by blender/build_characters.py: mesh, skeleton, idle/run/jump)
 * and every outfit painted by blender/build_skins.py.
 */
export async function loadCharacterAsset(): Promise<CharacterAsset> {
  const tl = new THREE.TextureLoader();
  const names = Object.keys(characters.skins) as SkinName[];
  const [gltf, ...textures] = await Promise.all([
    new GLTFLoader().loadAsync(`${BASE}protagonist.glb`),
    ...names.map((n) => tl.loadAsync(`${BASE}skins/${n}.png`)),
  ]);
  const skins = {} as Record<SkinName, THREE.Texture>;
  names.forEach((n, i) => {
    const t = textures[i];
    t.flipY = false; // glTF UV convention
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.NearestFilter; // flat colour atlas: keep edges crisp
    skins[n] = t;
  });
  const box = new THREE.Box3().setFromObject(gltf.scene);
  return { gltf, skins, scale: HEIGHT / (box.max.y - box.min.y) };
}

export type V = [number, number, number];

const _q = new THREE.Quaternion();
const _qp = new THREE.Quaternion();
const _qr = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _qk = new THREE.Quaternion();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();

/**
 * A rigged clone of the character. The model frame is the model's own: it faces +z, its
 * right side is -x, up is +y. Pose helpers take directions in that frame and work on top of
 * whatever the clips set this frame.
 */
export class Rig {
  readonly model: THREE.Object3D;
  readonly mixer: THREE.AnimationMixer;
  readonly idle: THREE.AnimationAction;
  readonly run: THREE.AnimationAction;
  readonly jump: THREE.AnimationAction;
  private readonly bones = new Map<string, THREE.Bone>();
  /** Clip pose of every bone posed by hand this frame, kept so it can be undone. */
  private readonly saved = new Map<THREE.Object3D, THREE.Quaternion>();

  constructor(asset: CharacterAsset, skin: SkinName, cap: string | null) {
    this.model = cloneSkinned(asset.gltf.scene);
    this.model.scale.setScalar(asset.scale);
    this.model.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones.set(o.name, o as THREE.Bone);
      if (!(o as THREE.SkinnedMesh).isSkinnedMesh) return;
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
    });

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
    this.idle.play();
    this.run.play();
    this.run.setEffectiveWeight(0);

    if (cap) this.addCap(cap);
  }

  bone(name: string): THREE.Bone {
    const b = this.bones.get(name);
    if (!b) throw new Error(`missing bone ${name}`);
    return b;
  }

  /**
   * Advances the clips. Hand posing from the last frame is undone first: the mixer does not
   * rewrite every bone on every frame (around the loop point it can skip some), and posing on
   * top of a bone it left alone would stack a second time and make the body jerk.
   */
  updateClips(dt: number): void {
    for (const [bone, q] of this.saved) bone.quaternion.copy(q);
    this.saved.clear();
    this.mixer.update(dt);
    this.model.updateMatrixWorld(true);
  }

  /** Rotates a bone by `rot`, given in the model frame, about the bone's own pivot. */
  rotate(bone: THREE.Object3D, rot: THREE.Quaternion): void {
    if (!this.saved.has(bone)) this.saved.set(bone, bone.quaternion.clone());
    bone.parent!.getWorldQuaternion(_qp);
    this.model.getWorldQuaternion(_qr);
    const parentInModel = _qr.invert().multiply(_qp); // model -> parent
    // local' = parentInModel⁻¹ · rot · parentInModel · local
    _q.copy(parentInModel).invert().multiply(rot).multiply(parentInModel);
    bone.quaternion.premultiply(_q);
    bone.updateMatrixWorld(true);
  }

  /** Turns `bone` (shortest arc) so the direction to `child` points along `dir`. */
  aim(bone: THREE.Object3D, child: THREE.Object3D, dir: V): void {
    this.model.getWorldQuaternion(_qr).invert();
    const from = child.getWorldPosition(_v1).sub(bone.getWorldPosition(_v2)).applyQuaternion(_qr).normalize();
    const to = _v3.set(dir[0], dir[1], dir[2]).normalize();
    this.rotate(bone, _qa.setFromUnitVectors(from, to));
  }

  /**
   * Like `aim`, but only part of the way: `k` = 0 leaves the bone where the clip (or earlier
   * posing) put it, 1 points it fully along `dir`. Use it to fade a pose in and out without
   * jumps.
   */
  aimToward(bone: THREE.Object3D, child: THREE.Object3D, dir: V, k: number): void {
    if (k <= 0) return;
    this.model.getWorldQuaternion(_qr).invert();
    const from = child.getWorldPosition(_v1).sub(bone.getWorldPosition(_v2)).applyQuaternion(_qr).normalize();
    const to = _v3.set(dir[0], dir[1], dir[2]).normalize();
    _qa.setFromUnitVectors(from, to);
    // (_qk, not _q: rotate() uses _q itself.)
    this.rotate(bone, _qk.identity().slerp(_qa, Math.min(1, k)));
  }

  /** Rotates a bone about an axis of the model frame, by an angle in radians. */
  turn(bone: THREE.Object3D, axis: THREE.Vector3, angle: number): void {
    if (angle) this.rotate(bone, _qa.setFromAxisAngle(axis, angle));
  }

  /**
   * A baseball cap fitted to the head in the bind pose, then parented to the head bone so it
   * follows every animation. Brim to the front.
   */
  private addCap(color: string): void {
    this.model.updateMatrixWorld(true);
    const head = this.bone('Head');
    const top = this.bone('Head_end');
    const base = head.getWorldPosition(new THREE.Vector3());
    const tip = top.getWorldPosition(new THREE.Vector3());
    const h = base.distanceTo(tip);
    const r = h * 0.66;
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.8 });
    const cap = new THREE.Group();
    const crown = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat);
    crown.scale.set(1.12, 0.76, 1.16);
    const button = new THREE.Mesh(new THREE.SphereGeometry(r * 0.1, 8, 6), mat);
    button.position.y = r * 0.76;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.78, r * 0.78, r * 0.07, 24, 1, false, -Math.PI / 2, Math.PI), mat);
    brim.scale.set(1.05, 1, 1.25);
    brim.position.set(0, r * 0.03, r * 0.74);
    for (const m of [crown, button, brim]) {
      m.castShadow = true;
      cap.add(m);
    }
    // Place it in world space over the top of the head, facing the model's forward, then
    // reparent to the head bone keeping that placement.
    // (The model has no parent yet, so its world space is its own scaled space; the cap,
    // parentless too, lives in that same space until attach() converts it.)
    cap.position.copy(base).lerp(tip, 0.6);
    this.model.getWorldQuaternion(cap.quaternion);
    cap.updateMatrixWorld(true);
    head.attach(cap);
  }
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
