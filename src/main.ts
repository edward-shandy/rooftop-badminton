import './style.css';
import * as THREE from 'three';
import data from '../shared/court.json';
import { createFeederMemory, stepFeeder } from './game/feeder';
import { Rally, type PlayerInput } from './game/rally';
import { createRng } from './game/rng';
import { SIM_DT } from './game/shuttle';
import { Keyboard } from './input/keyboard';
import { BroadcastCamera } from './render/camera';
import { PlayerView } from './render/playerView';
import { ShuttleView } from './render/shuttleView';
import { createSky } from './render/sky';
import { createStage, loadRooftop, SUN_DIRECTION } from './render/stage';
import { Hud } from './ui/hud';

const PAL = data.palette;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const loading = document.querySelector<HTMLElement>('#loading')!;
const params = new URLSearchParams(location.search);
const debug = params.has('debug');
/** ?demo lets the feeder play the near side too, for watching and testing. */
const demo = params.has('demo');

const { renderer, scene } = createStage(canvas);
scene.add(createSky({ top: PAL.skyTop, horizon: PAL.skyHorizon, sun: PAL.sun, sunDirection: SUN_DIRECTION }));

const view = new BroadcastCamera(innerWidth / innerHeight);
const keyboard = new Keyboard();
const hud = new Hud(document.querySelector<HTMLElement>('#hud')!);

const rally = new Rally(Date.now() & 0xffff);
const nearView = new PlayerView('near', PAL.cream, PAL.terracotta);
const farView = new PlayerView('far', PAL.terracotta, PAL.cream);
const shuttleView = new ShuttleView();
scene.add(nearView.root, farView.root, shuttleView.root);

const demoMemory = createFeederMemory();
const demoRng = createRng(99);
let demoServeIn = 1;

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
Object.assign(window, { __rb: { rally, view, scene, renderer } });

await loadRooftop(scene);
loading.hidden = true;

function nearInput(dt: number): PlayerInput {
  if (!demo) return { move: keyboard.move(), presses: keyboard.takePresses() };
  keyboard.takePresses();
  if (rally.phase === 'serve') {
    demoServeIn -= dt;
    if (demoServeIn <= 0) {
      demoServeIn = 1;
      return { move: { x: 0, forward: 0, run: false }, presses: [demoRng() < 0.5 ? 'power' : 'soft'] };
    }
  }
  return stepFeeder(rally, 'near', demoMemory, demoRng, dt);
}

const clock = new THREE.Clock();
let acc = 0;

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  acc += dt;
  while (acc >= SIM_DT) {
    rally.step(SIM_DT, nearInput(SIM_DT));
    acc -= SIM_DT;
  }

  for (const e of rally.drain()) {
    if (e.type === 'hit') hud.hit(e.side, e.shot, e.quality);
    else if (e.type === 'whiff' && e.side === 'near') hud.whiff();
    else if (e.type === 'land') hud.land(e.reason, e.winner);
    else if (e.type === 'serveReady') shuttleView.resetTrail();
  }

  const { near, far } = rally.players;
  nearView.update(near.x, near.z, rally.swings.near);
  farView.update(far.x, far.z, rally.swings.far);
  shuttleView.update(rally.pos, rally.vel, rally.flight?.landing ?? null, rally.phase === 'play', view.camera, dt);
  hud.setRally(rally.hits, rally.best);
  hud.showServeHint(rally.phase === 'serve' && rally.server === 'near' && !demo);
  hud.update(dt);

  if (orbit) orbit.update();
  else view.update(near.x, near.z, dt);

  renderer.render(scene, view.camera);
});
