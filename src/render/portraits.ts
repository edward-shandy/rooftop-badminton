// Head-and-shoulders pictures of every pickable character for the room screen, drawn once
// with a small renderer of their own and kept as data URLs.

import * as THREE from 'three';
import { lookOf, lookReady, Rig, type CharacterAsset } from './character';

const SIZE = 192;
const cache: Record<string, string> = {};

/** Pictures of the given characters, drawing only the ones not drawn before. */
export function portraits(asset: CharacterAsset, people: string[]): Record<string, string> {
  const todo = people.filter((id) => !cache[id]);
  if (todo.length === 0) return cache;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x8a6a5a, 2.4));
  const key = new THREE.DirectionalLight(0xffd2a0, 2.2);
  key.position.set(1.5, 2, 2.5);
  scene.add(key);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
  const head = new THREE.Vector3();

  for (const id of todo) {
    const look = lookOf(id);
    if (!lookReady(asset, look)) continue; // drawn once the crew has loaded
    const rig = new Rig(asset, look);
    rig.updateClips(0.4);
    rig.model.position.y = -rig.groundDrop;
    rig.model.rotation.y = 0.35; // a three-quarter view
    scene.add(rig.model);
    rig.model.updateMatrixWorld(true);
    rig.bone('Head').getWorldPosition(head);
    // Chibi heads are bigger, so step back a little further. The KayKit head bone sits at
    // the neck with the (big) head above it, so look higher there.
    const kay = look.model === 'kaykit';
    const big = kay || look.chibi;
    const back = kay ? 2.05 : big ? 1.75 : 1.35;
    const lift = kay ? 0.22 : big ? -0.02 : -0.1;
    camera.position.set(head.x + 0.25, head.y + lift + 0.1, head.z + back);
    camera.lookAt(head.x, head.y + lift, head.z);
    renderer.render(scene, camera);
    cache[id] = renderer.domElement.toDataURL('image/png');
    scene.remove(rig.model);
    rig.dispose();
  }
  renderer.dispose();
  renderer.forceContextLoss();
  return cache;
}
