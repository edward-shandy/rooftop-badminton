// Head-and-shoulders pictures of every pickable character for the room screen, drawn once
// per character style with a small renderer of their own and kept as data URLs.

import * as THREE from 'three';
import { lookOf, Rig, type CharacterAsset, type StyleName } from './character';

const SIZE = 192;
const cache = new Map<StyleName, Record<string, string>>();

export function portraits(asset: CharacterAsset, style: StyleName, people: string[]): Record<string, string> {
  const hit = cache.get(style);
  if (hit) return hit;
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

  const out: Record<string, string> = {};
  for (const id of people) {
    const look = lookOf(id, style);
    const rig = new Rig(asset, look.skin, look.cap, look.chibi);
    rig.updateClips(0.4);
    rig.model.position.y = -rig.groundDrop;
    rig.model.rotation.y = 0.35; // a three-quarter view
    scene.add(rig.model);
    rig.model.updateMatrixWorld(true);
    rig.bone('Head').getWorldPosition(head);
    // Chibi heads are bigger, so step back a little further.
    const back = look.chibi ? 1.75 : 1.35;
    camera.position.set(head.x + 0.25, head.y + 0.08, head.z + back);
    camera.lookAt(head.x, head.y - (look.chibi ? 0.02 : 0.1), head.z);
    renderer.render(scene, camera);
    out[id] = renderer.domElement.toDataURL('image/png');
    scene.remove(rig.model);
    rig.dispose();
  }
  renderer.dispose();
  renderer.forceContextLoss();
  cache.set(style, out);
  return out;
}
