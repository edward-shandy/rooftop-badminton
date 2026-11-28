import './style.css';
import * as THREE from 'three';
import data from '../shared/court.json';
import { Ai } from './game/ai';
import { Game, type GameConfig } from './game/game';
import type { PlayerInput } from './game/rally';
import { SIM_DT } from './game/shuttle';
import { Keyboard } from './input/keyboard';
import { BroadcastCamera } from './render/camera';
import { loadCharacterAsset, PlayerView } from './render/playerView';
import { ShuttleView } from './render/shuttleView';
import { createPost } from './render/post';
import { createSky } from './render/sky';
import { createStage, loadRooftop, SUN_DIRECTION } from './render/stage';
import { Hud } from './ui/hud';
import { Menu } from './ui/menu';
import { Zoom } from './ui/zoom';

const PAL = data.palette;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const loading = document.querySelector<HTMLElement>('#loading')!;
const hudRoot = document.querySelector<HTMLElement>('#hud')!;
const params = new URLSearchParams(location.search);
const debug = params.has('debug');
/** ?demo: the computer plays the near side too, in an endless match. */
const demo = params.has('demo');

const { renderer, scene } = createStage(canvas);
const sky = createSky({ top: PAL.skyTop, mid: PAL.skyMid, horizon: PAL.skyHorizon, sun: PAL.sun, sunDirection: SUN_DIRECTION });
scene.add(sky);

const zoom = new Zoom();
const view = new BroadcastCamera(innerWidth / innerHeight, zoom.get());
zoom.onChange((z) => view.setZoom(z));
/** ?low: no ambient occlusion or bloom, for slower devices (a proper setting comes in M6). */
const post = createPost(renderer, scene, view.camera, params.has('low') ? 'low' : 'high');
const keyboard = new Keyboard();
const hud = new Hud(hudRoot);
const menu = new Menu(hudRoot);
if (!debug) zoom.wire(canvas, hudRoot);

const shuttleView = new ShuttleView();
scene.add(shuttleView.root);

let game: Game | null = null;
let lastConfig: GameConfig | null = null;
let paused = false;
let demoAi: Ai | null = null;

function startGame(config: GameConfig): void {
  lastConfig = config;
  game = new Game(config, (Date.now() & 0xffff) + 1);
  demoAi = demo ? new Ai('near', 'hard', 3) : null;
  paused = false;
  hud.setMode(config.mode, config.level);
  shuttleView.resetTrail();
  keyboard.takePresses();
}

// Exposed for debugging in the console and for automated checks.
Object.assign(window, {
  __rb: {
    get game() {
      return game;
    },
    view,
    scene,
    renderer,
    hud,
    menu,
  },
});

menu.onStart = startGame;
menu.onResume = () => {
  paused = false;
  menu.hide();
};
hud.onAgain = () => {
  (document.activeElement as HTMLElement | null)?.blur();
  if (lastConfig) startGame(lastConfig);
};
hud.onMenu = () => {
  game = null;
  menu.show(false);
};

addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Escape') {
    if (menu.visible && paused) menu.onResume();
    else if (game && game.state !== 'over') {
      paused = true;
      menu.show(true);
    }
  } else if (e.code === 'Enter') {
    if (hud.resultVisible) hud.onAgain();
    else if (menu.visible) menu.start('match');
  }
});

let orbit: { update(): void } | null = null;
if (debug) {
  const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
  const c = new OrbitControls(view.camera, canvas);
  c.target.set(0, 0.5, -1.5);
  orbit = c;
  Object.assign((window as unknown as { __rb: object }).__rb, { orbit: c });
}

function resize(): void {
  renderer.setSize(innerWidth, innerHeight, false);
  post.setSize(innerWidth, innerHeight);
  view.setAspect(innerWidth / innerHeight);
}
addEventListener('resize', resize);
resize();

const [, characters] = await Promise.all([loadRooftop(scene, renderer), loadCharacterAsset()]);
const nearView = new PlayerView('near', characters, 'skaterMaleA');
const farView = new PlayerView('far', characters, 'skaterFemaleA');
scene.add(nearView.root, farView.root);
nearView.attach(scene);
farView.attach(scene);
// Stand them in their halves for the menu backdrop.
nearView.update(0, 5.1, null, 0);
farView.update(0, -5.1, null, 0);
loading.hidden = true;
if (demo) startGame({ mode: 'match', level: 'normal', match: { pointsToWin: 11, bestOf: 3 } });
else menu.show(false);

function nearInput(g: Game, dt: number): PlayerInput {
  const presses = keyboard.takePresses();
  if (demoAi) return demoAi.step(g.rally, dt);
  return { move: keyboard.move(), presses };
}

function handleEvents(g: Game): void {
  for (const e of g.drain()) {
    if (e.type === 'hit') hud.hit(e.side, e.shot, e.quality);
    else if (e.type === 'whiff' && e.side === 'near') hud.whiff();
    else if (e.type === 'serveReady') shuttleView.resetTrail();
    else if (e.type === 'point') {
      const last = g.match?.history.at(-1);
      const score = e.result?.gameWinner && last ? `${last.near}–${last.far}` : '';
      hud.point(e.winner, e.reason, g.config.mode, e.result?.gameWinner ?? null, score);
    } else if (e.type === 'matchOver') {
      if (demo) startGame(lastConfig!);
      else hud.showResult(g.match!);
    }
  }
}

const clock = new THREE.Clock();
let acc = 0;

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  const g = game;
  if (g && !paused) {
    acc += dt;
    while (acc >= SIM_DT) {
      g.step(SIM_DT, nearInput(g, SIM_DT));
      acc -= SIM_DT;
    }
    handleEvents(g);
  } else {
    acc = 0;
    keyboard.takePresses();
  }

  shuttleView.root.visible = g !== null;
  if (g) {
    const r = g.rally;
    const { near, far } = r.players;
    const vdt = paused ? 0 : dt;
    nearView.update(near.x, near.z, r.swings.near, vdt);
    farView.update(far.x, far.z, r.swings.far, vdt);
    shuttleView.update(r.pos, r.vel, r.flight?.landing ?? null, r.phase === 'play', view.camera, paused ? 0 : dt);
    if (g.match) hud.setScore(g.match, r.phase === 'serve');
    else hud.setRally(r.hits, r.best);
    hud.showServeHint(!paused && !demo && r.phase === 'serve' && r.server === 'near' && g.state === 'playing');
    if (orbit) orbit.update();
    else view.update(near.x, near.z, dt);
  } else {
    nearView.update(0, 5.1, null, dt);
    farView.update(0, -5.1, null, dt);
    if (!orbit) view.update(0, 0, dt);
  }
  hud.update(dt);
  (sky.material as THREE.ShaderMaterial).uniforms.uTime.value += dt;
  post.render(dt);
});
