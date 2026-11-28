import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import data from '../../shared/court.json';

const PAL = data.palette;

/**
 * Direction the sunlight comes from: low (about 14°), behind the far court on the right, as
 * in the references. Must match SUN_DIR in blender/build_rooftop.py.
 */
export const SUN_DIRECTION = new THREE.Vector3(0.5, 0.25, -0.83).normalize();

export interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
}

export function createStage(canvas: HTMLCanvasElement): Stage {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false, // SMAA in the post chain
    stencil: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PAL.skyHorizon);
  // Orange haze: the far city fades into the glow on the horizon.
  scene.fog = new THREE.Fog(PAL.fog, 30, 230);

  // Cool mauve sky fill from above, warm bounce from the sunlit roof below: the warm/cool
  // split that makes golden hour read.
  scene.add(new THREE.HemisphereLight(PAL.skyFill, '#d79a6e', 1.25));

  const sun = new THREE.DirectionalLight(PAL.sun, 3.6);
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

const ROOFTOP = `${import.meta.env.BASE_URL}assets/rooftop/`;

/**
 * Brightness of the baked textures. Blender bakes them a little dark so sunlit concrete
 * does not clip in an 8-bit PNG; this brings them back up before tone mapping.
 */
export const BAKE_GAIN = 1.6;

/**
 * Loads the rooftop built by blender/build_rooftop.py. Objects with a `lightmap` extra are
 * merged into one mesh each and drawn unlit with their baked texture (albedo, sun, sky and
 * bounce light, soft shadows, leaf shadows). The net, bulbs, bunting and city are lit in
 * real time. A transparent shadow catcher on the floor takes the real-time shadows of the
 * players and the shuttle, which the bake cannot know about.
 */
export async function loadRooftop(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Promise<THREE.Object3D> {
  const gltf = await new GLTFLoader().loadAsync(`${ROOFTOP}rooftop.glb`);
  const root = gltf.scene;
  const tl = new THREE.TextureLoader();
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  root.updateMatrixWorld(true);

  const baked: { node: THREE.Object3D; file: string }[] = [];
  root.traverse((obj) => {
    const file = obj.userData.lightmap as string | undefined;
    if (file) baked.push({ node: obj, file });
  });

  const merged = await Promise.all(
    baked.map(async ({ node, file }) => {
      const tex = await tl.loadAsync(`${ROOFTOP}${file}`);
      tex.flipY = false; // glTF UV convention
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = anisotropy;
      const geoms: THREE.BufferGeometry[] = [];
      node.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          const g = (o as THREE.Mesh).geometry.clone();
          g.applyMatrix4(o.matrixWorld);
          for (const name of Object.keys(g.attributes)) {
            if (name !== 'position' && name !== 'uv') g.deleteAttribute(name);
          }
          geoms.push(g);
        }
      });
      const geometry = mergeGeometries(geoms, false);
      geoms.forEach((g) => g.dispose());
      const material = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color().setScalar(BAKE_GAIN) });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = node.name;
      mesh.matrixAutoUpdate = false;
      return { node, mesh };
    }),
  );
  for (const { node, mesh } of merged) {
    node.parent?.remove(node);
    node.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
    });
    root.add(mesh);
  }

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || obj.userData.lightmap) return;
    obj.castShadow = false;
    obj.receiveShadow = false;
    if (obj.name.startsWith('City') || obj.name === 'RoofEdge') obj.matrixAutoUpdate = false;
    if (obj.name.startsWith('Net_Mesh')) {
      const m = obj.material as THREE.MeshStandardMaterial;
      m.transparent = true;
      m.opacity = 0.5;
      m.depthWrite = false;
    }
    if (obj.name.startsWith('Bunting')) (obj.material as THREE.Material).side = THREE.DoubleSide;
  });

  // Real-time shadows of the moving things land on this see-through layer over the floor.
  const catcher = new THREE.Mesh(
    new THREE.PlaneGeometry(data.roof.maxX - data.roof.minX, data.roof.maxZ - data.roof.minZ),
    new THREE.ShadowMaterial({ color: '#3a2440', opacity: 0.45, depthWrite: false }),
  );
  catcher.rotation.x = -Math.PI / 2;
  catcher.position.set((data.roof.maxX + data.roof.minX) / 2, 0.012, (data.roof.maxZ + data.roof.minZ) / 2);
  catcher.receiveShadow = true;
  catcher.renderOrder = 1;
  root.add(catcher);

  scene.add(root);
  return root;
}
