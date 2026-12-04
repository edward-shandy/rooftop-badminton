// Shared character pieces: loading the two character families and their outfits, cloning a
// rigged copy with its own animation mixer, and helpers to pose bones on top of the clips.
//
// Kenney Protagonists: one model, painted outfits, an optional cap and chibi proportions.
// KayKit Adventurers (the Chef Intern crew): four bodies (knight, barbarian, mage, rogue),
// animal heads and tails from Chef Intern, dressed in badminton kit: a coloured jersey,
// shorts and socks, and a headband. Both are posed through the same canonical bone names
// (the Kenney ones), so the swing and celebration code works on either.

import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import characters from '../../shared/characters.json';

/** Character height on court, metres. Contact heights in shots.ts assume about this. */
export const HEIGHT = 1.5;

export type SkinName = keyof typeof characters.skins;
export type StyleName = keyof typeof characters.styles;
export const STYLES = characters.styles;
export const STYLE_NAMES = Object.keys(characters.styles) as StyleName[];

export type KayBase = 'knight' | 'barbarian' | 'mage' | 'rogue';
const KAY_BASES: KayBase[] = ['knight', 'barbarian', 'mage', 'rogue'];

/** How a character looks (shared/characters.json `people`). */
export type Look =
  | { model: 'kenney'; skin: SkinName; cap: string | null; chibi: boolean }
  | { model: 'kaykit'; base: KayBase; head: string | null; hips: string | null; jersey: string; arms: string | null; legs: string; band: string | null };

type PersonData = { model: string; skin?: string; cap?: string | null; chibi?: boolean; base?: string; head?: string | null; hips?: string | null; jersey?: string; arms?: string | null; legs?: string; band?: string | null };

export function lookOf(person: string): Look {
  const p = (characters.people.find((x) => x.id === person) ?? characters.people[0]) as PersonData;
  if (p.model === 'kaykit') {
    return { model: 'kaykit', base: p.base as KayBase, head: p.head ?? null, hips: p.hips ?? null, jersey: p.jersey!, arms: p.arms ?? null, legs: p.legs!, band: p.band ?? null };
  }
  return { model: 'kenney', skin: p.skin as SkinName, cap: p.cap ?? null, chibi: !!p.chibi };
}

/** Whether a look can be built yet: the KayKit crew loads after the first screen. */
export const lookReady = (asset: CharacterAsset, look: Look) => look.model === 'kenney' || asset.kaykit !== null;

/** The canonical (Kenney) bone names, as named in the KayKit rig (the loader drops dots). */
const KAY_BONES: Record<string, string> = {
  RightArm: 'upperarmr',
  RightForeArm: 'lowerarmr',
  RightHand: 'wristr',
  LeftArm: 'upperarml',
  LeftForeArm: 'lowerarml',
  LeftHand: 'wristl',
  Spine: 'spine',
  Neck: 'head',
  Head: 'head',
  LeftUpLeg: 'upperlegl',
  RightUpLeg: 'upperlegr',
  Hips: 'hips',
};
/** KayKit height on court, metres: chibi, so a little shorter than the Kenney model. */
const KAY_HEIGHT = 1.42;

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
  /** The KayKit crew, once loaded (see loadKayKit). */
  kaykit: KayAsset | null;
}

export interface KayAsset {
  bases: Record<KayBase, GLTF>;
  /** Scale that makes each body KAY_HEIGHT tall. */
  scales: Record<KayBase, number>;
  /** Animal heads, tails and Icy's skirt, in the pack's head- and hip-bone units. */
  props: Map<string, THREE.Object3D>;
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
  return { gltf, skins, scale: HEIGHT / (box.max.y - box.min.y), kaykit: null };
}

/**
 * Loads the Chef Intern crew into `asset.kaykit`: the four KayKit bodies (CC0, trimmed in
 * Chef Intern) and every animal head and tail. Icy's crown and skirt are Draco-compressed,
 * so the decoder in public/draco comes along.
 */
export async function loadKayKit(asset: CharacterAsset): Promise<void> {
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
  loader.setDRACOLoader(draco);
  const kay = `${BASE}kaykit/`;
  const propNames = [...new Set(characters.people.flatMap((p) => [(p as PersonData).head, (p as PersonData).hips]).filter((x): x is string => !!x))];
  const [bases, props] = await Promise.all([
    Promise.all(KAY_BASES.map((b) => loader.loadAsync(`${kay}chef_${b}.glb`))),
    Promise.all(propNames.map((n) => loader.loadAsync(`${kay}props/${n}.glb`))),
  ]);
  draco.dispose();
  const out: KayAsset = { bases: {} as Record<KayBase, GLTF>, scales: {} as Record<KayBase, number>, props: new Map() };
  KAY_BASES.forEach((b, i) => {
    out.bases[b] = bases[i];
    const box = new THREE.Box3().setFromObject(bases[i].scene);
    out.scales[b] = KAY_HEIGHT / (box.max.y - box.min.y);
  });
  propNames.forEach((n, i) => {
    mergeRigid(props[i].scene);
    props[i].scene.traverse((o) => {
      o.userData.shared = true; // geometry and materials belong to every copy
      o.castShadow = true;
    });
    out.props.set(n, props[i].scene);
  });
  asset.kaykit = out;
}

/**
 * Bakes a rigid prop (an animal head is dozens of fur tufts, spines and whiskers; Icy's head
 * a piece per colour) into as few meshes as it can, in the prop's own frame. It all rides
 * one bone, so it looks the same, but each piece was a draw call of its own, twice with
 * shadows, for every player and every frame. Plain colour materials become one mesh whose
 * colour, roughness, metalness and glow go per vertex (see `surfaceMaterial`); anything
 * else merges with the pieces sharing its material; what does not merge stays as it was.
 */
export function mergeRigid(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const inRoot = (m: THREE.Mesh) => new THREE.Matrix4().multiplyMatrices(toRoot, m.matrixWorld);
  const plain = new Map<string, THREE.Mesh[]>();
  const shared = new Map<string, THREE.Mesh[]>();
  const add = (map: Map<string, THREE.Mesh[]>, key: string, m: THREE.Mesh) => map.set(key, [...(map.get(key) ?? []), m]);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh || Array.isArray(mesh.material) || mesh.morphTargetInfluences) return;
    const g = mesh.geometry;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const maps = mat.map || mat.normalMap || mat.roughnessMap || mat.metalnessMap || mat.emissiveMap || mat.aoMap || mat.alphaMap || mat.bumpMap;
    if (mat.type === 'MeshStandardMaterial' && !maps && !mat.transparent && mat.opacity === 1 && !g.attributes.color && g.attributes.normal) {
      add(plain, `${mat.side}|${mat.flatShading}`, mesh);
    } else add(shared, `${mat.uuid}|${Object.keys(g.attributes).sort().join(',')}|${g.index ? 'i' : 'n'}`, mesh);
  });
  const replace = (meshes: THREE.Mesh[], geometry: THREE.BufferGeometry | null, material: THREE.Material) => {
    if (!geometry) return;
    const one = new THREE.Mesh(geometry, material);
    one.name = `${meshes[0].name}_merged`;
    one.castShadow = meshes.some((m) => m.castShadow);
    // Per-vertex surface materials are kept for every rig: not this one's to free.
    if (material.name === 'prop_surface') one.userData.sharedMaterial = true;
    root.add(one);
    // (Their geometry was never drawn, and pieces can share one, so nothing to free.)
    for (const m of meshes) m.removeFromParent();
  };
  for (const meshes of plain.values()) {
    if (meshes.length < 2) continue;
    const indexed = meshes.every((m) => m.geometry.index);
    const geoms = meshes.map((m) => {
      const src = m.geometry.clone().applyMatrix4(inRoot(m));
      const g = new THREE.BufferGeometry();
      const flat = indexed ? src : src.index ? src.toNonIndexed() : src;
      g.setAttribute('position', flat.attributes.position);
      g.setAttribute('normal', flat.attributes.normal);
      if (indexed) g.setIndex(src.index);
      const mat = m.material as THREE.MeshStandardMaterial;
      const n = g.attributes.position.count;
      const color = new Float32Array(n * 3);
      const surf = new Float32Array(n * 2);
      const glow = new Float32Array(n * 3);
      const e = mat.emissive.clone().multiplyScalar(mat.emissiveIntensity);
      for (let i = 0; i < n; i++) {
        color.set([mat.color.r, mat.color.g, mat.color.b], i * 3);
        surf.set([mat.roughness, mat.metalness], i * 2);
        glow.set([e.r, e.g, e.b], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(color, 3));
      g.setAttribute('surf', new THREE.BufferAttribute(surf, 2));
      g.setAttribute('glow', new THREE.BufferAttribute(glow, 3));
      return g;
    });
    const first = meshes[0].material as THREE.MeshStandardMaterial;
    replace(meshes, mergeGeometries(geoms, false), surfaceMaterial(first.side, first.flatShading));
  }
  for (const meshes of shared.values()) {
    if (meshes.length < 2) continue;
    const geoms = meshes.map((m) => m.geometry.clone().applyMatrix4(inRoot(m)));
    replace(meshes, mergeGeometries(geoms, false), meshes[0].material as THREE.Material);
  }
  // Groups left empty by the merge go too.
  const empty: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o !== root && !(o as THREE.Mesh).isMesh && o.children.length === 0) empty.push(o);
  });
  for (const o of empty) o.removeFromParent();
}

/**
 * A standard material taking its colour (`color`), roughness and metalness (`surf`) and
 * glow (`glow`) from each vertex, so pieces of many plain colours draw as one.
 */
const surfaceMaterials = new Map<string, THREE.MeshStandardMaterial>();
function surfaceMaterial(side: THREE.Side, flatShading: boolean): THREE.MeshStandardMaterial {
  const key = `${side}|${flatShading}`;
  let mat = surfaceMaterials.get(key);
  if (mat) return mat;
  mat = new THREE.MeshStandardMaterial({ vertexColors: true, side, flatShading, roughness: 1, metalness: 0 });
  mat.name = 'prop_surface';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', 'attribute vec2 surf;\nattribute vec3 glow;\nvarying vec2 vSurf;\nvarying vec3 vGlow;\n#include <common>')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf;\nvGlow = glow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 'varying vec2 vSurf;\nvarying vec3 vGlow;\n#include <common>')
      .replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = vGlow;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;');
  };
  mat.customProgramCacheKey = () => 'prop_surface';
  surfaceMaterials.set(key, mat);
  return mat;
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
  /** Canonical bone name -> this rig's own name (KayKit), or none (Kenney). */
  private readonly alias: Record<string, string> | null;

  constructor(asset: CharacterAsset, look: Look) {
    if (look.model === 'kaykit') {
      const k = this.buildKayKit(asset, look);
      this.model = k.model;
      this.mixer = k.mixer;
      this.idle = k.idle;
      this.run = k.run;
      this.jump = k.jump;
      this.alias = KAY_BONES;
      this.proportions = null;
      this.groundDrop = 0;
      return;
    }
    this.alias = null;
    const { skin, cap, chibi } = look;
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
      if (!m.isMesh || m.userData.shared) return;
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) (m as THREE.SkinnedMesh).skeleton.dispose();
      else if (!m.userData.sharedGeometry) m.geometry.dispose();
      if (!m.userData.sharedMaterial) (m.material as THREE.Material).dispose();
    });
    this.mixer.stopAllAction();
  }

  /** A bone by its canonical (Kenney) name. */
  bone(name: string): THREE.Bone {
    const b = this.bones.get(this.alias?.[name] ?? name);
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
   * A KayKit body in badminton kit: the jersey on the body, shorts and socks on the legs,
   * the arms as fur, gloves or the base's own, an animal head and tail or skirt where the
   * character has them, and a headband. Clips: Idle and Running_A; the smash jump is the
   * idle pose lifted by the player view (the pack has no jump).
   */
  private buildKayKit(asset: CharacterAsset, look: Extract<Look, { model: 'kaykit' }>) {
    const kay = asset.kaykit!;
    const src = kay.bases[look.base];
    const model = cloneSkinned(src.scene);
    model.scale.setScalar(kay.scales[look.base]);
    const flat = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.78 });
    model.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones.set(o.name, o as THREE.Bone);
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.userData.sharedGeometry = true;
      const own = (mesh.material as THREE.MeshStandardMaterial).clone();
      if (mesh.name.endsWith('_Head')) {
        mesh.material = own;
        mesh.visible = !look.head; // an animal head replaces it
      } else if (mesh.name.endsWith('_Body')) mesh.material = flat(look.jersey);
      else if (mesh.name.includes('_Arm')) mesh.material = look.arms ? flat(look.arms) : own;
      else if (mesh.name.includes('_Leg')) mesh.material = flat(look.legs);
      else mesh.material = own;
    });
    const head = model.getObjectByName('head');
    const hips = model.getObjectByName('hips');
    const prop = (name: string | null) => (name ? (kay.props.get(name)?.clone() ?? null) : null);
    const animal = prop(look.head);
    if (animal) head?.add(animal);
    const tail = prop(look.hips);
    if (tail) hips?.add(tail);
    if (look.band && head) head.add(headband(look.band));

    const mixer = new THREE.AnimationMixer(model);
    const find = (name: string) => {
      const c = src.animations.find((a) => a.name === name);
      if (!c) throw new Error(`missing clip ${name}`);
      return c;
    };
    const idle = mixer.clipAction(find('Idle'));
    const run = mixer.clipAction(find('Running_A'));
    const jump = mixer.clipAction(find('Idle').clone(), undefined);
    jump.setLoop(THREE.LoopOnce, 1);
    jump.clampWhenFinished = true;
    idle.play();
    run.play();
    run.setEffectiveWeight(0);
    model.updateMatrixWorld(true);
    return { model, mixer, idle, run, jump };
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
    // One draw call instead of four (13 capped people watch every match).
    mergeRigid(cap);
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

/**
 * A terry headband for a KayKit head, in the head bone's units (the pack's): a flattened
 * ring round the forehead, tilted a touch towards the back, with a darker stripe.
 */
function headband(color: string): THREE.Group {
  const band = new THREE.Group();
  const main = new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
  const stripe = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.7), roughness: 0.9 });
  // Hugging the forehead: just wider than the head there, a thin strip of cloth.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.535, 0.045, 8, 48), main);
  ring.rotation.x = Math.PI / 2;
  ring.scale.set(1.02, 0.95, 1.5);
  const line = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.012, 6, 48), stripe);
  line.rotation.x = Math.PI / 2;
  line.scale.set(1.02, 0.95, 1);
  for (const m of [ring, line]) {
    m.castShadow = true;
    band.add(m);
  }
  mergeRigid(band);
  band.position.set(0, 0.6, 0.02);
  band.rotation.x = -0.14;
  return band;
}
