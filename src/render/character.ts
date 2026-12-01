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
export type StyleName = keyof typeof characters.styles;
export const STYLES = characters.styles;
export const STYLE_NAMES = Object.keys(characters.styles) as StyleName[];

/** How a pickable character (shared/characters.json `people`) looks in a style. */
export interface Look {
  skin: SkinName;
  cap: string | null;
  chibi: boolean;
}

export function lookOf(person: string, style: StyleName): Look {
  const p = characters.people.find((x) => x.id === person) ?? characters.people[0];
  const st = STYLES[style];
  return st.caps ? { skin: p.skin as SkinName, cap: p.cap, chibi: st.chibi } : { skin: p.classic as SkinName, cap: null, chibi: st.chibi };
}

/**
 * Chibi proportions, as bone scales on top of the clips: a big head on a short body with
 * stubby arms and legs. The rig and every animation stay the same.
 */
const CHIBI: Record<string, number> = {
  LeftUpLeg: 0.72,
  RightUpLeg: 0.72,
  Spine: 0.88,
  LeftArm: 0.86,
  RightArm: 0.86,
  Head: 1.62,
};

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
  /** Bone scales for chibi proportions, or null for the model as made. */
  private readonly proportions: [THREE.Bone, number][] | null;
  /**
   * How far the model must sit below its origin to keep the feet on the floor, metres (the
   * chibi legs are shorter than the model's own).
   */
  readonly groundDrop: number;

  constructor(asset: CharacterAsset, skin: SkinName, cap: string | null, chibi = false) {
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

    this.model.updateMatrixWorld(true);
    // The cap is fitted to the head as modelled, before any chibi scaling, so it grows with
    // the head bone it hangs from.
    if (cap) this.addCap(cap);
    if (chibi) {
      this.proportions = Object.entries(CHIBI).map(([name, s]) => [this.bone(name), s]);
      // Legs hang straight in the bind pose: the hip joint's height is the leg's length.
      const hipY = this.bone('LeftUpLeg').getWorldPosition(new THREE.Vector3()).y;
      this.groundDrop = hipY * (1 - CHIBI.LeftUpLeg);
      this.applyProportions();
    } else {
      this.proportions = null;
      this.groundDrop = 0;
    }
  }

  private applyProportions(): void {
    if (!this.proportions) return;
    for (const [bone, s] of this.proportions) bone.scale.setScalar(s);
    this.model.updateMatrixWorld(true);
  }

  /**
   * Frees what this rig made (materials, cap, the skeleton's bone texture on the GPU);
   * shared textures and geometry stay.
   */
  dispose(): void {
    this.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) (m as THREE.SkinnedMesh).skeleton.dispose();
      else m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
    this.mixer.stopAllAction();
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
    // The clips write bone scales too, so chibi proportions go back on after them.
    this.applyProportions();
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
   * A sporty baseball cap sized to this head: a snug dome over the top of the head and a
   * short, slightly dipped brim. The hair under it is tucked in (see `capFitFor`) so the cap
   * can stay small without hair poking through. Built in the bind pose, then parented to the
   * head bone so it follows every animation and any chibi scaling.
   */
  private addCap(color: string): void {
    this.model.updateMatrixWorld(true);
    const head = this.bone('Head');
    let mesh: THREE.SkinnedMesh | null = null;
    this.model.traverse((o) => {
      if (!mesh && (o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
    });
    if (!mesh) return;
    const skinned = mesh as THREE.SkinnedMesh;
    const fit = capFitFor(skinned, head);
    skinned.geometry = fit.geometry;

    // Dome size and place in the model's world space.
    const s = skinned.getWorldScale(new THREE.Vector3()).x;
    const rx = fit.r.x * s;
    const ry = fit.r.y * s;
    const rz = fit.r.z * s;
    const centre = skinned.localToWorld(fit.c.clone());

    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
    const dark = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.82), roughness: 0.75 });
    const cap = new THREE.Group();
    const crown = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat);
    crown.scale.set(rx, ry, rz);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 28, 1, true), dark);
    band.scale.set(rx * 1.01, ry * 0.09, rz * 1.01);
    band.position.y = ry * 0.045;
    const button = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), dark);
    button.scale.setScalar(Math.min(rx, rz) * 0.09);
    button.position.y = ry * 0.98;
    // Brim: a flat half-disc in front, dipped a little like a worn-in cap.
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 24, 1, false, -Math.PI / 2, Math.PI), dark);
    brim.scale.set(rx * 0.8, ry * 0.06, rz * 0.62);
    brim.position.set(0, ry * 0.02, rz * 0.8);
    brim.rotation.x = 0.16;
    for (const m of [crown, band, button, brim]) {
      m.castShadow = true;
      cap.add(m);
    }
    // (The model has no parent yet, so its world space is its own scaled space; the cap,
    // parentless too, lives in that same space until attach() converts it.)
    cap.position.copy(centre);
    this.model.getWorldQuaternion(cap.quaternion);
    cap.updateMatrixWorld(true);
    head.attach(cap);
  }
}

/** A cap's dome (centre at its base and radii, in the skinned mesh's local space) and the
 *  mesh geometry with the hair tucked under it. Shared by every capped clone. */
interface CapFit {
  geometry: THREE.BufferGeometry;
  c: THREE.Vector3;
  r: THREE.Vector3;
}

const capFits = new WeakMap<THREE.BufferGeometry, CapFit>();

/**
 * Fits a cap dome to the head as modelled (every vertex above the head joint, hair included)
 * and makes a copy of the geometry where any vertex inside the dome's height that sticks out
 * of it is pulled back just inside. The Kenney heads are rounded boxes, so without this the
 * corners of the hair would poke through any cap small enough to look sporty.
 */
function capFitFor(mesh: THREE.SkinnedMesh, head: THREE.Bone): CapFit {
  const source = mesh.geometry;
  const cached = capFits.get(source);
  if (cached) return cached;

  mesh.updateMatrixWorld(true);
  const neck = mesh.worldToLocal(head.getWorldPosition(new THREE.Vector3()));
  const pos = source.attributes.position;
  const v = new THREE.Vector3();
  const box = new THREE.Box3();
  // Local "up" is the axis the head joint sits along from the origin (glTF meshes are y-up).
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (v.y > neck.y) box.expandByPoint(v);
  }
  const size = box.getSize(new THREE.Vector3());
  // The dome covers the top 40% of the head.
  const r = new THREE.Vector3(size.x * 0.5, size.y * 0.4, size.z * 0.5);
  const c = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y + size.y * 0.01 - r.y, (box.min.z + box.max.z) / 2);

  const geometry = source.clone();
  const out = geometry.attributes.position as THREE.BufferAttribute;
  const d = new THREE.Vector3();
  for (let i = 0; i < out.count; i++) {
    v.fromBufferAttribute(out, i);
    if (v.y <= c.y) continue;
    d.set((v.x - c.x) / r.x, (v.y - c.y) / r.y, (v.z - c.z) / r.z);
    const len = d.length();
    const limit = 0.96;
    if (len <= limit) continue;
    d.multiplyScalar(limit / len);
    out.setXYZ(i, c.x + d.x * r.x, c.y + d.y * r.y, c.z + d.z * r.z);
  }
  out.needsUpdate = true;
  geometry.computeVertexNormals();
  const fit = { geometry, c, r };
  capFits.set(source, fit);
  return fit;
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
