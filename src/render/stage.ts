import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import data from '../../shared/court.json';

const PAL = data.palette;

/** Direction the sunlight comes from: low, behind the far court and to the left. */
export const SUN_DIRECTION = new THREE.Vector3(-0.55, 0.32, -0.77).normalize();

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
}

export function createStage(canvas: HTMLCanvasElement): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PAL.skyHorizon);
  scene.fog = new THREE.Fog(PAL.fog, 30, 190);

  // Warm sky fill from above, sandy bounce from below: keeps shadows soft and never black.
  scene.add(new THREE.HemisphereLight(PAL.skyHorizon, PAL.concrete, 1.4));

  const sun = new THREE.DirectionalLight(PAL.sun, 3.2);
  sun.position.copy(SUN_DIRECTION).multiplyScalar(30);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -17;
  sc.right = 17;
  sc.top = 17;
  sc.bottom = -17;
  sc.near = 1;
  sc.far = 70;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 4;
  scene.add(sun, sun.target);

  return { renderer, scene, sun };
}

/** Loads the Blender blockout and sets up shadows and the see-through net. */
export async function loadRooftop(scene: THREE.Scene): Promise<THREE.Object3D> {
  const gltf = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}assets/rooftop_blockout.glb`);
  const root = gltf.scene;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const isCity = obj.name.startsWith('City');
    obj.castShadow = !isCity && !obj.name.startsWith('Court') && obj.name !== 'Roof_Floor';
    obj.receiveShadow = !isCity;
    if (obj.name === 'Net_Mesh') {
      const m = obj.material as THREE.MeshStandardMaterial;
      m.transparent = true;
      m.opacity = 0.55;
      m.depthWrite = false;
      obj.castShadow = true;
    }
    if (isCity) obj.matrixAutoUpdate = false;
  });
  scene.add(root);
  return root;
}
