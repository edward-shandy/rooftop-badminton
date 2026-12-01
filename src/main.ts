import './style.css';
import * as THREE from 'three';
import data from '../shared/court.json';
import { Ambience } from './audio/ambience';
import { audio } from './audio/audio';
import { Music } from './audio/music';
import { isIn, type Side } from './game/court';
import type { PlayerState } from './game/player';
import { Ai, HUMAN_BIAS } from './game/ai';
import { Game, type GameConfig, type GameEvent } from './game/game';
import type { PlayerInput } from './game/rally';
import { SIM_DT } from './game/shuttle';
import { Tutorial } from './game/tutorial';
import { racketColumn } from './game/shots';
import { buzzHit } from './input/haptics';
import { Keyboard } from './input/keyboard';
import { preventPageZoom, TouchControls } from './input/touch';
import { AdaptiveResolution, resolutionLevels } from './render/adaptive';
import { BroadcastCamera } from './render/camera';
import { loadCharacterAsset, STYLE_NAMES, STYLES, type CharacterAsset, type SkinName, type StyleName } from './render/character';
import { Crowd } from './render/crowd';
import { Particles } from './render/particles';
import { PlayerView } from './render/playerView';
import { Scoreboard } from './render/scoreboard';
import { ShuttleView } from './render/shuttleView';
import { createPost } from './render/post';
import { createSky } from './render/sky';
import { createStage, loadRooftop, SUN_DIRECTION } from './render/stage';
import { Hud } from './ui/hud';
import { Coach } from './ui/coach';
import { Menu } from './ui/menu';
import { PerfMeter } from './ui/perfMeter';
import { QuickMenu } from './ui/quickMenu';
import { T } from './ui/strings';
import { Zoom } from './ui/zoom';

const PAL = data.palette;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const loading = document.querySelector<HTMLElement>('#loading')!;
const hudRoot = document.querySelector<HTMLElement>('#hud')!;
const params = new URLSearchParams(location.search);
const debug = params.has('debug');
/** ?demo: the computer plays the near side too, in an endless match. */
const demo = params.has('demo');

// Loading progress for everything the loaders fetch (rooftop, characters, textures).
THREE.DefaultLoadingManager.onProgress = (_url, loaded, total) => {
  loading.textContent = `${T.loading} ${Math.round((loaded / Math.max(1, total)) * 100)}%`;
};
preventPageZoom();

const { renderer, scene, sun } = createStage(canvas);
const sky = createSky({ top: PAL.skyTop, mid: PAL.skyMid, horizon: PAL.skyHorizon, sun: PAL.sun, sunDirection: SUN_DIRECTION });
scene.add(sky);

const zoom = new Zoom();
const view = new BroadcastCamera(innerWidth / innerHeight, zoom.get());
/** ?low: no ambient occlusion or bloom, for slower devices (a proper setting comes in M6). */
let post = createPost(renderer, scene, view.camera, 'high');
const keyboard = new Keyboard();
const hud = new Hud(hudRoot);
const menu = new Menu(hudRoot);
/** The hamburger menu: sound, music, graphics, zoom, and pause/restart/quit in a game. */
const quick = new QuickMenu(hudRoot);
quick.showZoom(zoom.get());
zoom.onChange((z) => {
  view.setZoom(z);
  quick.showZoom(z);
});
quick.onZoom = (z) => zoom.set(z);

/** The FPS read-out under the menu button. */
const perf = new PerfMeter(hudRoot);
perf.setVisible(quick.settings.fps);
quick.onFps = (on) => perf.setVisible(on);

/**
 * Render resolution follows the device: it steps down when frames run slow and back up
 * when there is room (src/render/adaptive.ts). `?noadapt` keeps it fixed, for measuring.
 */
const adaptive = new AdaptiveResolution((px) => {
  renderer.setPixelRatio(px);
  renderer.setSize(innerWidth, innerHeight, false);
  post.setSize(innerWidth, innerHeight);
});
const adapt = !params.has('noadapt');

/**
 * Graphics quality. High: resolution up to 1.5x (a retina laptop at 2x fell below 60 fps),
 * 2048 px sun shadows, bloom and SMAA. Low (phones by default, or ?low): resolution up to
 * 1x, 1024 px shadows, no bloom or SMAA. Either may drop lower on a struggling device.
 */
function applyGraphics(q: 'high' | 'low'): void {
  post.dispose();
  post = createPost(renderer, scene, view.camera, q);
  const size = q === 'low' ? 1024 : 2048;
  if (sun.shadow.mapSize.x !== size) {
    sun.shadow.mapSize.set(size, size);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  const levels = resolutionLevels(q, devicePixelRatio);
  adaptive.setLevels(adapt ? levels : levels.slice(0, 1));
}
applyGraphics(params.has('low') ? 'low' : quick.settings.graphics);
quick.onGraphics = applyGraphics;

const touch = new TouchControls(document.body);
touch.onShow = () => {
  hud.setTouch();
  showCoach(); // swap key names for button names on the tutorial card
};
// On a touch screen the controls show up while being built, before onShow is set.
if (touch.active) hud.setTouch();
if (!debug) zoom.wire(canvas);

const shuttleView = new ShuttleView();
scene.add(shuttleView.root);
const particles = new Particles();
scene.add(particles.mesh);

// Sound: everything is synthesized (src/audio). It starts on the first click or key press.
const ambience = new Ambience(audio);
const music = new Music(audio);
audio.setEnabled('sound', quick.settings.sound);
audio.setEnabled('music', quick.settings.music);
quick.onSound = (on) => audio.setEnabled('sound', on);
quick.onMusic = (on) => audio.setEnabled('music', on);
function setSound(on: boolean): void {
  audio.setEnabled('sound', on);
  quick.setSound(on);
}
// A soft click for every button.
hudRoot.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('button')) audio.click();
});

let game: Game | null = null;
let lastConfig: GameConfig | null = null;
let paused = false;
let demoAi: Ai | null = null;
let nearView!: PlayerView;
let farView!: PlayerView;
/** Doubles partners: yours (near) and the far team's second player. Hidden in singles. */
let nearMate!: PlayerView;
let farMate!: PlayerView;
/** Every player view of a side, first player first. */
const viewsOf = (side: Side) => (side === 'near' ? [nearView, nearMate] : [farView, farMate]);

/** A ring at your feet in doubles, so you can tell yourself from your partner. */
const youRing = new THREE.Mesh(
  new THREE.RingGeometry(0.42, 0.53, 48),
  new THREE.MeshBasicMaterial({ color: 0xffd45a, transparent: true, opacity: 0.85, depthWrite: false }),
);
youRing.rotation.x = -Math.PI / 2;
youRing.renderOrder = 1;
youRing.visible = false;
scene.add(youRing);

/** This match's numbers for the result screen. */
const stats = { longest: 0, perfect: 0, smashes: 0, winners: 0 };

/**
 * The first-rally tutorial (src/game/tutorial.ts): practice rallies with a card saying what
 * to try and a timing ring. It runs the first time Play or Practice is pressed, then goes
 * on to what was picked; "How to play" in the hamburger menu runs it again.
 */
const coach = new Coach(hudRoot);
const TUTORIAL_KEY = 'rooftop-badminton:tutorial-done';
let tutorial: Tutorial | null = null;
/** The game to start when the tutorial ends or is skipped. */
let afterTutorial: GameConfig | null = null;
/** The latest movement input, for the tutorial's move step. */
let lastMove = { x: 0, forward: 0, run: false };
const tutorialDone = () => {
  try {
    return localStorage.getItem(TUTORIAL_KEY) === '1';
  } catch {
    return false;
  }
};
function markTutorialDone(): void {
  try {
    localStorage.setItem(TUTORIAL_KEY, '1');
  } catch {
    // not fatal: it will just show again next time
  }
}
const showCoach = () => {
  if (tutorial) coach.show(tutorial, touch.active, afterTutorial?.mode === 'practice');
};

function startTutorial(next: GameConfig): void {
  startGame({ mode: 'practice', level: next.level, match: next.match });
  tutorial = new Tutorial();
  afterTutorial = next;
  showCoach();
}

/** Leaves the tutorial for the game that was picked (practice simply carries on). */
function endTutorial(): void {
  markTutorialDone();
  const next = afterTutorial;
  if (next && next.mode !== 'practice') startGame(next);
  else {
    tutorial = null;
    afterTutorial = null;
    coach.hide();
    if (next) lastConfig = next;
  }
}
coach.onSkip = endTutorial;
coach.onPlay = endTutorial;
coach.onKeepPractising = () => {
  markTutorialDone();
  tutorial = null;
  coach.hide();
};

/** Back to a singles look for the menu backdrop. */
function hideDoubles(): void {
  nearMate.setVisible(false);
  farMate.setVisible(false);
  youRing.visible = false;
}

function startGame(config: GameConfig): void {
  tutorial = null;
  afterTutorial = null;
  coach.hide();
  lastConfig = config;
  Object.assign(stats, { longest: 0, perfect: 0, smashes: 0, winners: 0 });
  game = new Game(config, (Date.now() & 0xffff) + 1);
  demoAi = demo ? new Ai('near', 'hard', 3, 0, -HUMAN_BIAS) : null;
  paused = false;
  hud.setMode(config.mode, config.level);
  shuttleView.resetTrail();
  keyboard.takePresses();
  for (const v of [nearView, farView, nearMate, farMate]) v?.celebrate(null);
  const doubles = game.rally.doubles;
  nearMate?.setVisible(doubles);
  farMate?.setVisible(doubles);
  youRing.visible = doubles;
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
    audio,
    get views() {
      return { nearView, farView, nearMate, farMate, crowd, scoreboard };
    },
  },
});

menu.onStart = (config) => (tutorialDone() || demo ? startGame(config) : startTutorial(config));
quick.onHowTo = () => {
  const next = afterTutorial ?? (game && lastConfig ? lastConfig : menu.config('match'));
  menu.hide();
  startTutorial(next);
};
menu.onResume = () => {
  paused = false;
  menu.hide();
};
// Opening the hamburger menu pauses a game; closing it carries on.
quick.onToggle = (open) => {
  if (game && game.state !== 'over') paused = open;
};
quick.onRestart = () => {
  if (tutorial && afterTutorial) startTutorial(afterTutorial);
  else if (lastConfig) startGame(lastConfig);
};
quick.onQuit = () => {
  game = null;
  hideDoubles();
  tutorial = null;
  coach.hide();
  paused = false;
  menu.show(false);
};
hud.onAgain = () => {
  (document.activeElement as HTMLElement | null)?.blur();
  if (lastConfig) startGame(lastConfig);
};
hud.onMenu = () => {
  game = null;
  hideDoubles();
  tutorial = null;
  coach.hide();
  menu.show(false);
};

addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyM') setSound(!audio.isEnabled('sound'));
  if (e.code === 'Escape') {
    if (quick.open) quick.setOpen(false);
    else if (game && game.state !== 'over' && !menu.visible) quick.setOpen(true);
  } else if (e.code === 'Enter') {
    if (coach.finished && !quick.open) coach.onPlay();
    else if (hud.resultVisible) hud.onAgain();
    else if (menu.visible) menu.start('match');
  }
});

// Leaving the tab (or locking the phone) pauses the match behind the menu and silences
// the sound until the player comes back.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (game && game.state !== 'over' && !menu.visible && !demo) quick.setOpen(true);
    void audio.ctx?.suspend();
  } else void audio.ctx?.resume();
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
let crowd!: Crowd;
/** Builds (or rebuilds) both players and the crowd in a character style. */
function dressCast(asset: CharacterAsset, style: StyleName): void {
  for (const v of [nearView, farView, nearMate, farMate]) v?.dispose();
  crowd?.dispose();
  const look = STYLES[style];
  nearView = new PlayerView('near', asset, look.player.skin as SkinName, look.player.cap, look.chibi);
  farView = new PlayerView('far', asset, look.cpu.skin as SkinName, look.cpu.cap, look.chibi);
  // Partners wear their team's kit with a different cap; the classic look has no kits, so
  // they are two other characters.
  const mate = look.caps
    ? { near: [look.player.skin, '#3f8f86'], far: [look.cpu.skin, '#e0b04a'] }
    : { near: ['criminalMaleA', null], far: ['cyborgFemaleA', null] };
  nearMate = new PlayerView('near', asset, mate.near[0] as SkinName, mate.near[1], look.chibi);
  farMate = new PlayerView('far', asset, mate.far[0] as SkinName, mate.far[1], look.chibi);
  for (const v of [nearView, farView, nearMate, farMate]) {
    scene.add(v.root);
    v.attach(scene);
  }
  const doubles = !!game?.rally.doubles;
  nearMate.setVisible(doubles);
  farMate.setVisible(doubles);
  crowd = new Crowd(asset, style);
  scene.add(crowd.root);
}
/** ?style=classic|sporty|chibi overrides the menu choice (handy for A/B links). */
const styleParam = params.get('style') as StyleName | null;
dressCast(characters, styleParam && STYLE_NAMES.includes(styleParam) ? styleParam : menu.style);
menu.onStyle = (style) => dressCast(characters, style);
const scoreboard = new Scoreboard();
scene.add(scoreboard.root);
// Stand them in their halves for the menu backdrop.
nearView.update(0, 5.1, null, 0);
farView.update(0, -5.1, null, 0);
loading.hidden = true;
if (demo) startGame({ mode: 'match', level: 'normal', match: { pointsToWin: 11, bestOf: 3 } });
else menu.show(false);

function nearInput(g: Game, dt: number): PlayerInput {
  const presses = [...keyboard.takePresses(), ...touch.takePresses()];
  if (demoAi) return demoAi.step(g.rally, dt);
  // The joystick wins while it is held; otherwise the keys.
  const stick = touch.move();
  const move = stick.x !== 0 || stick.forward !== 0 ? stick : keyboard.move();
  lastMove = move;
  return { move, presses };
}

/** Left/right placement of a sound from its court x. */
const panOf = (x: number) => Math.max(-0.8, Math.min(0.8, x / 5));

/** Seconds the simulation stays frozen for a hit-stop. */
let freeze = 0;

function handleEvents(g: Game): GameEvent[] {
  const events = g.drain();
  for (const e of events) {
    if (e.type === 'hit') {
      // Call-outs, stats and the buzz are for your own hits, not your doubles partner's.
      const mine = e.side === 'near' && e.slot === 0;
      if (mine && !e.shot.startsWith('serve')) {
        if (e.quality === 'perfect') stats.perfect++;
        if (e.shot === 'smash') stats.smashes++;
      }
      hud.hit(mine ? 'near' : 'far', e.shot, e.quality);
      if (mine && touch.active && quick.settings.vibration && !demo) buzzHit(e.shot, e.quality);
      audio.hit(e.shot, e.quality, panOf(e.at.x), e.side === 'far');
      const hard = e.shot === 'smash' ? 1 : e.shot === 'clear' || e.shot === 'serveHigh' ? 0.55 : 0.2;
      particles.feathers(e.at, Math.min(1, hard + (e.quality === 'perfect' ? 0.3 : 0)));
      // Hit-stop and a jolt: the game holds its breath on a smash.
      if (e.shot === 'smash') {
        freeze = Math.max(freeze, e.quality === 'perfect' ? 0.09 : 0.05);
        view.shake(e.quality === 'perfect' ? 0.12 : 0.07);
      } else if (e.quality === 'perfect' && e.shot === 'clear' && e.side === 'near') {
        freeze = Math.max(freeze, 0.04);
      }
    } else if (e.type === 'whiff') {
      if (e.side === 'near' && e.slot === 0) hud.whiff();
      audio.whiff(panOf(g.rally.teams[e.side][e.slot].x));
    } else if (e.type === 'net') audio.net(panOf(e.at.x));
    else if (e.type === 'land') {
      stats.longest = Math.max(stats.longest, g.rally.hits);
      if (e.reason === 'in' && e.winner === 'near') stats.winners++;
      audio.land(panOf(e.at.x), e.side === 'far');
      particles.dust(e.at);
    } else if (e.type === 'serveReady') shuttleView.resetTrail();
    else if (e.type === 'point') {
      const last = g.match?.history.at(-1);
      const gameWon = e.result?.gameWinner ?? null;
      const score = gameWon && last ? `${last.near}–${last.far}` : '';
      hud.point(e.winner, e.reason, g.config.mode, gameWon, score);
      for (const v of viewsOf(e.winner)) v.celebrate('point');
      // The crowd is on the player's side: louder for their points and for games.
      const power = gameWon ? 1 : e.winner === 'near' ? 0.9 : 0.45;
      const seconds = gameWon ? 2.6 : 1.4;
      crowd.cheer(power, seconds);
      if (e.reason === 'out' || e.reason === 'net') audio.crowd('ooh', 0.9);
      if (e.winner === 'near' || gameWon) audio.crowd('cheer', power, seconds);
      if (!e.result?.matchWinner) {
        if (gameWon) audio.fanfare('game');
        else audio.pointChime(e.winner === 'near');
      }
    } else if (e.type === 'matchOver') {
      const won = e.winner === 'near';
      for (const v of viewsOf('near')) v.celebrate(won ? 'win' : 'lose');
      for (const v of viewsOf('far')) v.celebrate(won ? 'lose' : 'win');
      crowd.cheer(won ? 1 : 0.6, 5);
      audio.fanfare(won ? 'win' : 'lose');
      audio.crowd('cheer', won ? 1 : 0.5, 4);
      if (won) particles.confetti();
      if (demo) setTimeout(() => startGame(lastConfig!), 3000);
      else hud.showResult(g.match!, stats);
    }
  }
  return events;
}

const _ring = new THREE.Vector3();
/** The tutorial card and the timing ring, every frame. */
function updateTutorial(g: Game, events: GameEvent[], dt: number): void {
  const t = tutorial;
  if (!t) return;
  if (t.update(dt, lastMove, events)) {
    if (t.step === 'done') markTutorialDone();
    showCoach();
  } else if (t.step === 'return') coach.setProgress(t);
  coach.tip(t.tip);
  coach.update(dt);
  const teachesTiming = t.step === 'return' || t.step === 'perfect' || t.step === 'shots' || t.step === 'done';
  const guide = teachesTiming && !paused && !g.rally.swings.near ? g.rally.timingGuide('near') : null;
  if (!guide) {
    coach.ring(null);
    return;
  }
  _ring.set(guide.at.x, guide.at.y, guide.at.z).project(view.camera);
  coach.ring({ x: ((_ring.x + 1) / 2) * innerWidth, y: ((1 - _ring.y) / 2) * innerHeight }, guide.in, guide.quality, guide.button);
}

/**
 * Slow motion for a decisive moment: at game or match point, the last half second of a
 * shuttle that will end the rally (going out, or landing where the receiver cannot reach).
 */
let flightId = -1;
let flightClock = 0;
function slowMo(g: Game): boolean {
  const r = g.rally;
  if (!g.match || g.match.gamePoint === null || r.phase !== 'play' || !r.flight || r.flight.hitNet) return false;
  const remaining = r.flight.time - flightClock;
  if (remaining <= 0 || remaining > 0.55) return false;
  const { x, z } = r.flight.landing;
  if (!isIn(x, z, r.doubles ? 'doubles' : 'singles')) return true;
  const receiver: Side = z > 0 ? 'near' : 'far';
  // Out of reach of every player of the receiving team.
  return r.teams[receiver].every((p) => {
    const col = racketColumn(p.x, p.z, receiver);
    return Math.hypot(col.x - x, col.z - z) > 1.6;
  });
}

/** Shoe squeaks on sharp stops and turns. */
const feet = new Map<PlayerState, { x: number; z: number; vx: number; vz: number; cool: number }>();
function squeaks(g: Game, dt: number): void {
  if (dt <= 0) return;
  for (const p of [...g.rally.teams.near, ...g.rally.teams.far]) {
    const side = p.side;
    let f = feet.get(p);
    if (!f) feet.set(p, (f = { x: p.x, z: p.z, vx: 0, vz: 0, cool: 0 }));
    const vx = (p.x - f.x) / dt;
    const vz = (p.z - f.z) / dt;
    const accel = Math.hypot(vx - f.vx, vz - f.vz) / dt;
    const fast = Math.max(Math.hypot(vx, vz), Math.hypot(f.vx, f.vz));
    f.cool -= dt;
    if (accel > 28 && fast > 2.2 && f.cool <= 0) {
      audio.squeak(panOf(p.x), side === 'far');
      f.cool = 0.35;
    }
    Object.assign(f, { x: p.x, z: p.z, vx, vz });
  }
}

let lastBoard = '';

const clock = new THREE.Clock();
let acc = 0;

renderer.setAnimationLoop(() => {
  const raw = clock.getDelta();
  const dt = Math.min(raw, 0.1);
  if (!document.hidden) {
    adaptive.sample(raw);
    perf.sample(raw, adaptive.pixelRatio);
  }
  const g = game;
  // Game time runs slower in slow motion and stops during a hit-stop; the camera and the
  // HUD keep real time.
  let scale = 1;
  if (g && !paused) {
    if (freeze > 0) {
      freeze -= dt;
      scale = 0;
    } else if (slowMo(g)) scale = 0.4;
    acc += dt * scale;
    while (acc >= SIM_DT) {
      g.step(SIM_DT, nearInput(g, SIM_DT));
      acc -= SIM_DT;
      if (g.rally.flightId !== flightId) {
        flightId = g.rally.flightId;
        flightClock = 0;
      } else flightClock += SIM_DT;
    }
    updateTutorial(g, handleEvents(g), dt);
  } else {
    acc = 0;
    keyboard.takePresses();
  }
  const gdt = paused ? 0 : dt * scale;

  shuttleView.root.visible = g !== null;
  if (g) {
    const r = g.rally;
    const { near, far } = r.players;
    nearView.update(near.x, near.z, r.swings.near, gdt);
    farView.update(far.x, far.z, r.swings.far, gdt);
    if (r.doubles) {
      const [nm, fm] = [r.teams.near[1], r.teams.far[1]];
      nearMate.update(nm.x, nm.z, r.swing('near', 1), gdt);
      farMate.update(fm.x, fm.z, r.swing('far', 1), gdt);
      youRing.position.set(near.x, 0.02, near.z);
    }
    shuttleView.update(r.pos, r.vel, r.flight?.landing ?? null, r.phase === 'play', view.camera, gdt);
    squeaks(g, gdt);
    const board = g.match ? [g.match.score.near, g.match.score.far] : [r.hits, r.best];
    scoreboard.set(board[0], board[1]);
    const boardKey = board.join('-');
    if (lastBoard && boardKey !== lastBoard && g.match) audio.flip();
    lastBoard = boardKey;
    if (g.match) hud.setScore(g.match, r.phase === 'serve');
    else hud.setRally(r.hits, r.best);
    hud.showServeHint(!paused && !demo && r.phase === 'serve' && r.server === 'near' && r.serverSlot === 0 && g.state === 'playing' && tutorial?.step !== 'serve' && tutorial?.step !== 'move');
    if (orbit) orbit.update();
    else view.update(near.x, near.z, dt);
  } else {
    nearView.update(0, 5.1, null, dt);
    farView.update(0, -5.1, null, dt);
    if (!orbit) view.update(0, 0, dt);
  }
  crowd.update(paused ? 0 : dt);
  particles.update(paused ? 0 : (g ? gdt : dt));
  scoreboard.update(dt);
  ambience.update();
  music.update();
  touch.setVisible(!!g && !paused && !menu.visible && !hud.resultVisible && g.state !== 'over');
  quick.setInGame(!!g && g.state !== 'over');
  hud.update(dt);
  (sky.material as THREE.ShaderMaterial).uniforms.uTime.value += dt;
  post.render(dt);
});
