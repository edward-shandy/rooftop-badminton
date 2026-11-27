import './style.css';
import * as THREE from 'three';
import data from '../shared/court.json';
import { createPlayer, stepPlayer } from './game/player';
import { Keyboard } from './input/keyboard';
import { BroadcastCamera } from './render/camera';
import { createPlaceholderPlayer } from './render/playerView';
import { createSky } from './render/sky';
import { createStage, loadRooftop, SUN_DIRECTION } from './render/stage';

const PAL = data.palette;
const STEP = 1 / 120; // fixed game tick, seconds

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const loading = document.querySelector<HTMLElement>('#loading')!;
const debug = new URLSearchParams(location.search).has('debug');

const { renderer, scene } = createStage(canvas);
scene.add(createSky({ top: PAL.skyTop, horizon: PAL.skyHorizon, sun: PAL.sun, sunDirection: SUN_DIRECTION }));

const view = new BroadcastCamera(innerWidth / innerHeight);
const keyboard = new Keyboard();

const me = createPlayer('near');
const opponent = createPlayer('far');
const meMesh = createPlaceholderPlayer(PAL.cream, PAL.terracotta);
const opponentMesh = createPlaceholderPlayer(PAL.terracotta, PAL.cream);
opponentMesh.rotation.y = Math.PI; // faces the camera
scene.add(meMesh, opponentMesh);

let orbit: { update(): void } | null = null;
if (debug) {
  const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
  const c = new OrbitControls(view.camera, canvas);
  c.target.set(0, 0.5, -1.5);
  orbit = c;
}

function resize(): void {
  renderer.setSize(innerWidth, innerHeight, false);
  view.setAspect(innerWidth / innerHeight);
}
addEventListener('resize', resize);
resize();

// Exposed for debugging in the console and for automated checks.
Object.assign(window, { __rb: { me, opponent, view, scene, renderer } });

await loadRooftop(scene);
loading.hidden = true;

const clock = new THREE.Clock();
let acc = 0;

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  acc += dt;
  const input = keyboard.move();
  while (acc >= STEP) {
    stepPlayer(me, input, STEP);
    acc -= STEP;
  }

  meMesh.position.set(me.x, 0, me.z);
  opponentMesh.position.set(opponent.x, 0, opponent.z);

  if (orbit) orbit.update();
  else view.update(me.x, dt);

  renderer.render(scene, view.camera);
});
