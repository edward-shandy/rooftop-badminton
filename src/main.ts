import './style.css';
import * as THREE from 'three';
import data from '../shared/court.json';
import { Ambience } from './audio/ambience';
import { audio } from './audio/audio';
import { Music } from './audio/music';
import { isIn, type Side } from './game/court';
import type { PlayerState } from './game/player';
import { Ai, HUMAN_BIAS } from './game/ai';
import { Game, seatOf, sideOfSeat, slotOfSeat, type Format, type GameConfig, type GameEvent } from './game/game';
import { applyEdit, cleanName, createRoom, gameConfig, humans, isRoomCode, newCode, PEOPLE, setFormat, type Room, type RoomEdit, type SeatId } from './game/room';
import { other, type PlayerInput, type Rally } from './game/rally';
import { SIM_DT, type Vec3 } from './game/shuttle';
import { toWire } from './net/host';
import { Online, roomBeforeReload, type Refusal } from './net/online';
import { Predictor } from './net/predict';
import type { ServerMessage, WireInput, WireMove } from './net/protocol';
import { Tutorial } from './game/tutorial';
import {
  champion,
  createCup,
  entrantOf,
  isOut,
  matchesToSimulate,
  MatchSim,
  nextMatchOf,
  recordResult,
  roundName,
  soloEntrants,
  YOU,
  type Cup,
  type CupSetup,
} from './game/cup';
import type { Lobby } from './game/lobby';
import { racketColumn } from './game/shots';
import { buzzHit } from './input/haptics';
import { Keyboard } from './input/keyboard';
import { preventPageZoom, TouchControls } from './input/touch';
import { AdaptiveResolution, resolutionLevels } from './render/adaptive';
import { BroadcastCamera } from './render/camera';
import { loadCharacterAsset, loadKayKit, lookOf, lookReady, type CharacterAsset } from './render/character';
import { Crowd } from './render/crowd';
import { Particles } from './render/particles';
import { PlayerView } from './render/playerView';
import { Scoreboard } from './render/scoreboard';
import { ShuttleView } from './render/shuttleView';
import { createPost } from './render/post';
import { createSky } from './render/sky';
import { portraits } from './render/portraits';
import { createStage, loadRooftop, SUN_DIRECTION } from './render/stage';
import { Hud } from './ui/hud';
import { Coach } from './ui/coach';
import { Menu } from './ui/menu';
import { PerfMeter } from './ui/perfMeter';
import { loadPrefs, savePrefs } from './ui/prefs';
import { QuickMenu } from './ui/quickMenu';
import { RoomScreen } from './ui/roomScreen';
import { CupScreen, type CupAction, type LiveScore } from './ui/cupScreen';
import { loadCup, loadCupSetup, saveCup, saveCupSetup, type SavedCup } from './ui/cupStore';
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
/** What the player last picked: format, level, match length, look, name and character. */
const prefs = loadPrefs();
menu.lastFormat = prefs.format;
/** The room between the start menu and a match (seats, settings, characters). */
const roomScreen = new RoomScreen(hudRoot);
/**
 * The Cup page, the cup you are playing (kept in the browser), and while one of its
 * matches is on, which match it is and who is on court.
 */
const cupScreen = new CupScreen(hudRoot);
let cupSave: SavedCup | null = loadCup();
let cupMatch: string | null = null;
let cupCast: Record<SeatId, string> | null = null;
/**
 * Online: the room's cup as the server last sent it, a finished one already left for the
 * room, and for the match being played who is who (the server decides, in a cup not
 * always your room seat).
 */
let netCup: Extract<ServerMessage, { type: 'cup' }> | null = null;
/** Online: the cup lobby you are in, which person in it you are, and the match you said you are ready for. */
let lobby: Lobby | null = null;
let lobbyYou: string | null = null;
let matchReadyFor: string | null = null;
/** Opening a lobby of your own (its code may be taken: then another). */
let creatingLobby: CupSetup | null = null;
let netCupSeen: Cup | null = null;
let netCupMatch: string | null = null;
let netCast: Record<SeatId, string> | null = null;
let netNames: Partial<Record<SeatId, string>> | null = null;
/** Matches on the other courts, played a slice per frame while the draw is shown. */
const cupSims: MatchSim[] = [];
let cupRedrawIn = 0;
let room: Room | null = null;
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
/** The four player models, by where they are drawn: your team near the camera. */
let nearView!: PlayerView;
let farView!: PlayerView;
/** Doubles partners: yours (near) and the far team's second player. Hidden in singles. */
let nearMate!: PlayerView;
let farMate!: PlayerView;

/**
 * Online: the room's server connection, your seat, and the match running ahead of the
 * server (src/net). Offline you are near0 and `net` is null.
 */
const online = new Online();
let mySeat: SeatId = 'near0';
let net: Predictor | null = null;
/**
 * You play the far team (online): everything is drawn turned around, so you always look
 * from behind your own team. Game positions are flipped on the way to the screen and your
 * movement on the way back; the game itself never changes.
 */
let flip = false;
const mySide = (): Side => sideOfSeat(mySeat);
const mySlot = (): number => slotOfSeat(mySeat);
const isMe = (side: Side, slot: number) => side === mySide() && slot === mySlot();
/** A game side as drawn: 'near' is always your team. */
const shownSide = (side: Side): Side => (flip ? other(side) : side);
const shownX = (x: number) => (flip ? -x : x);
const shownXZ = (p: { x: number; z: number }) => (flip ? { x: -p.x, z: -p.z } : { x: p.x, z: p.z });
const shown3 = (p: Vec3): Vec3 => (flip ? { x: -p.x, y: p.y, z: -p.z } : p);
/** The seat drawn in a spot: the same seat, or its opposite number when turned around. */
const seatIn = (spot: SeatId): SeatId => (flip ? seatOf(other(sideOfSeat(spot)), slotOfSeat(spot)) : spot);
/** The models of a team (by game side), first player first. */
const viewsOf = (side: Side) => (shownSide(side) === 'near' ? [nearView, nearMate] : [farView, farMate]);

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
  // A match in this browser: you in the seat the config gives you (near0 unless you sat
  // elsewhere in your room), the computer everywhere else.
  net = null;
  setSeat(config.humans?.[0] ?? 'near0');
  beginGame(new Game(config, (Date.now() & 0xffff) + 1), config);
}

/** Puts a game on court: the models, the HUD and the counters. */
function beginGame(g: Game, config: GameConfig): void {
  const cupOn = (cupMatch !== null || netCupMatch !== null) && config.mode === 'match';
  if (cupOn) hud.setResultButtons(T.backToDraw, null);
  else hud.setResultButtons(T.playAgain, config.mode === 'match' && room ? T.backToRoom : T.backToMenu);
  ensureCast();
  tutorial = null;
  afterTutorial = null;
  coach.hide();
  lastConfig = config;
  Object.assign(stats, { longest: 0, perfect: 0, smashes: 0, winners: 0 });
  game = g;
  demoAi = demo ? new Ai('near', 'hard', 3, 0, -HUMAN_BIAS) : null;
  paused = false;
  hud.setMode(config.mode, config.level);
  showTeams();
  quick.setRestartable(!net);
  if (cupOn && cupSave) {
    const m = nextMatchOf(cupSave.cup, YOU);
    const rival = m && entrantOf(cupSave.cup, m.a === YOU ? m.b : m.a);
    if (m && rival) hud.announce(roundName(cupSave.cup, m.round).toUpperCase(), T.cupVs(rival.name));
  }
  shuttleView.resetTrail();
  keyboard.takePresses();
  for (const v of [nearView, farView, nearMate, farMate]) {
    v?.celebrate(null);
    v?.play();
  }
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
    get net() {
      return net;
    },
    online,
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

const practiceConfig = (): GameConfig => ({ mode: 'practice', level: prefs.level, match: { pointsToWin: prefs.points, bestOf: prefs.bestOf } });
/** Starts a game, with the tutorial first if it has never been played. */
const play = (config: GameConfig) => (tutorialDone() || demo ? startGame(config) : startTutorial(config));
quick.onHowTo = () => {
  if (net) leaveGame(); // the computer takes your seat in the online match
  const next = afterTutorial ?? (game && lastConfig ? lastConfig : room ? gameConfig(room) : practiceConfig());
  menu.hide();
  roomScreen.hide();
  startTutorial(next);
};
menu.onResume = () => {
  paused = false;
  menu.hide();
};
// Opening the hamburger menu pauses a game; closing it carries on.
quick.onToggle = (open) => {
  // Online the match goes on for everyone: the menu opens over it.
  if (game && game.state !== 'over' && !net) paused = open;
};
quick.onRestart = () => {
  if (net) return;
  if (tutorial && afterTutorial) startTutorial(afterTutorial);
  else if (lastConfig) startGame(lastConfig);
};
/** Leaves a game: back to the room it came from, or to the start menu. */
function leaveGame(): void {
  const fromCup = cupMatch !== null;
  const fromLobby = !fromCup && online.active && lobby !== null;
  const fromRoom = !fromCup && !fromLobby && lastConfig?.mode === 'match' && room !== null;
  cupMatch = null;
  cupCast = null;
  netCupMatch = null;
  netCast = null;
  netNames = null;
  if (net) {
    // The computer plays your seat until the match ends; you wait in the room.
    if (game && game.state !== 'over') online.send({ type: 'leave' });
    net = null;
  }
  game = null;
  hud.hideAll();
  hideDoubles();
  tutorial = null;
  coach.hide();
  paused = false;
  if (fromCup) showCup();
  else if (fromLobby) showLobby();
  else if (fromRoom) showRoom();
  else showHome();
}
quick.onQuit = leaveGame;
hud.onAgain = () => {
  (document.activeElement as HTMLElement | null)?.blur();
  // Online, everyone gathers in the room again before the next match; a cup goes back
  // to its draw.
  if (net || cupMatch) leaveGame();
  else if (lastConfig) startGame(lastConfig);
};
hud.onMenu = leaveGame;

addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'KeyM') setSound(!audio.isEnabled('sound'));
  if (e.code === 'Escape') {
    if (quick.open) quick.setOpen(false);
    else if (roomScreen.visible) roomScreen.onBack();
    // Esc leaves a cup page you are on alone; it never walks you out of an online lobby.
    else if (cupScreen.visible && !online.active) cupScreen.onBack();
    else if (game && game.state !== 'over' && !menu.visible) quick.setOpen(true);
  } else if (e.code === 'Enter') {
    if (coach.finished && !quick.open) coach.onPlay();
    else if (hud.resultVisible) hud.onAgain();
    else if (roomScreen.visible && !roomScreen.typing) roomScreen.onStart();
    else if (cupScreen.lobbyShown && !cupScreen.typing) cupScreen.lobbyEnter();
    else if (cupScreen.visible && online.active && lobby && netCup?.cup && netCupAction().kind === 'starting') cupScreen.onMatchReady();
    else if (cupScreen.visible && cupSave && !online.active && cupAction().kind === 'play') cupScreen.onPlay();
    else if (cupScreen.visible && !cupSave && !online.active) cupScreen.startSetup();
    else if (menu.visible) menu.start();
  }
});

// Leaving the tab (or locking the phone) pauses the match behind the menu and silences
// the sound until the player comes back.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (game && game.state !== 'over' && !menu.visible && !roomScreen.visible && !demo && !net) quick.setOpen(true);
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
/** Who plays each seat: the room's picks, or (without a room) you and a few defaults. */
function castOf(): Record<SeatId, string> {
  if (net && netCast) return netCast;
  if (cupMatch && cupCast) return cupCast;
  const mine = room?.seats.find((x) => x.id === mySeat)?.character ?? prefs.character;
  const others = PEOPLE.map((p) => p.id).filter((id) => id !== mine);
  const cast: Record<SeatId, string> = { near0: mine, near1: others[2], far0: others[0], far1: others[1] };
  for (const seat of room?.seats ?? []) cast[seat.id] = seat.character;
  return cast;
}

let castKey = '';

/** Builds the four players (and, for a new look, the crowd) unless they are already right. */
function ensureCast(): void {
  const cast = castOf();
  const key = `${characters.kaykit ? 'k' : ''}${flip ? 'f' : ''}${JSON.stringify(cast)}`;
  if (key === castKey) return;
  castKey = key;
  dressCast(characters, cast);
}

function dressCast(asset: CharacterAsset, cast: Record<SeatId, string>): void {
  for (const v of [nearView, farView, nearMate, farMate]) v?.dispose();
  const make = (side: Side, spot: SeatId) => {
    // A Chef Intern character still loading stands in as Ace until the crew arrives.
    const l = lookOf(cast[seatIn(spot)]);
    return new PlayerView(side, asset, lookReady(asset, l) ? l : lookOf('ace'));
  };
  nearView = make('near', 'near0');
  farView = make('far', 'far0');
  nearMate = make('near', 'near1');
  farMate = make('far', 'far1');
  for (const v of [nearView, farView, nearMate, farMate]) {
    scene.add(v.root);
    v.attach(scene);
  }
  const doubles = !!game?.rally.doubles;
  nearMate.setVisible(doubles);
  farMate.setVisible(doubles);
  if (!crowd) {
    crowd = new Crowd(asset, 'chibi');
    scene.add(crowd.root);
  }
}
ensureCast();

const pictures = () => portraits(characters, PEOPLE.map((p) => p.id));

/** The home screen, with your name and picture on the profile chip. */
function showHome(): void {
  const waiting = cupSave && !champion(cupSave.cup) ? nextMatchOf(cupSave.cup, YOU) : null;
  menu.setCupLabel(waiting && cupSave ? T.cupResume(roundName(cupSave.cup, waiting.round)) : T.cupSub);
  menu.setProfile(prefs.name, portraits(characters, [prefs.character])[prefs.character]);
  menu.show(false);
}

/** Your seat changed (joined a room, moved, or back offline): turn the view to match. */
function setSeat(seat: SeatId): void {
  mySeat = seat;
  flip = sideOfSeat(seat) === 'far';
}

/** The other team by name when people play in it (online), or null against the computer. */
function rivalNames(): string | null {
  const people = lastConfig?.humans ?? [];
  if (!net) return null;
  const theirs = (['near0', 'near1', 'far0', 'far1'] as SeatId[]).filter((seat) => sideOfSeat(seat) !== mySide());
  // People who play in this match on the other side; in a room match only those still here.
  const still = (seat: SeatId) => netCupMatch !== null || !room || room.seats.some((s) => s.id === seat && s.human);
  if (!theirs.some((seat) => people.includes(seat) && still(seat))) return null;
  return theirs
    .filter((seat) => netNames?.[seat])
    .map((seat) => netNames![seat])
    .join(' & ');
}

/** The scoreboard's faces: your team's portraits on the left, the other team's on the right. */
function showTeams(): void {
  const g = game;
  if (!g) return;
  const cast = castOf();
  const pics = portraits(characters, [...new Set(g.seats.map((seat) => cast[seat]))]);
  const face = (seat: SeatId) => {
    if (net && netNames) return { name: netNames[seat] || T.namePlaceholder, picture: pics[cast[seat]], you: seat === mySeat };
    const s = cupMatch ? undefined : room?.seats.find((x) => x.id === seat);
    const fallback = seat === mySeat ? prefs.name || T.you : (PEOPLE.find((p) => p.id === cast[seat])?.name ?? T.cpu);
    return { name: (s && (s.name || (s.human ? T.namePlaceholder : ''))) || fallback, picture: pics[cast[seat]], you: seat === mySeat };
  };
  const team = (side: Side) =>
    g.seats
      .filter((seat) => sideOfSeat(seat) === side)
      .map(face)
      .sort((a, b) => Number(b.you) - Number(a.you));
  hud.setTeams({ near: team(mySide()), far: team(other(mySide())) }, rivalNames() !== null);
}

function showRoom(): void {
  menu.hide();
  setSeat(online.active && online.you ? online.you : 'near0');
  cupScreen.hide();
  roomScreen.setStatus(online.connected ? 'online' : online.active ? 'connecting' : 'offline');
  roomScreen.show(room!, pictures(), mySeat);
  ensureCast();
}

const hello = () => ({ name: prefs.name, character: prefs.character });

/**
 * Opens the room for a format: a new one the first time, the same one after that. It goes
 * online at once so friends can join with the code; without a server it stays in this
 * browser and plays exactly as before.
 */
function openRoom(format: Format): void {
  prefs.format = format;
  savePrefs(prefs);
  if (room && online.active) {
    roomScreen.onEdit({ kind: 'format', format });
  } else if (!room) {
    setSeat('near0');
    room = createRoom(newCode(), format, { name: prefs.name, character: prefs.character }, prefs.level);
    room.pointsToWin = prefs.points;
    room.bestOf = prefs.bestOf;
    goOnline();
  } else setFormat(room, format);
  showRoom();
}

/** Opens the local room on the server under its code. */
function goOnline(): void {
  const r = room!;
  online.connect(r.code, 'create', { ...hello(), format: r.format, level: prefs.level, points: r.pointsToWin, bestOf: r.bestOf });
}

/** Joining a friend's room from the home screen. */
let joining: string | null = null;

online.onRoom = (r, you) => {
  const first = joining !== null;
  joining = null;
  room = r;
  lobby = null;
  setSeat(you);
  if (first) {
    menu.showJoinNote(null);
    menu.hide();
    roomScreen.setStatus('online');
    roomScreen.show(r, pictures(), you);
  } else if (roomScreen.visible) roomScreen.update(r, pictures(), you);
  // The server has no match running (it restarted, or the match was ended while we were
  // away): an online match still on screen is over, back to the room.
  if (net && !r.playing && game && game.state !== 'over' && !hud.resultVisible) leaveGame();
  else if (net) showTeams();
  ensureCast();
};
online.onLobby = (l, you) => {
  const first = joining !== null || creatingLobby !== null;
  joining = null;
  creatingLobby = null;
  lobby = l;
  lobbyYou = you;
  room = null;
  if (first) menu.showJoinNote(null);
  // A cup that ended while a match of it was on screen: the result stays until you leave it.
  if (net && game && l.state === 'open' && game.state !== 'over' && !hud.resultVisible) leaveGame();
  else if (!game) showLobby();
};
online.onStatus = (status) => {
  if (roomScreen.visible) roomScreen.setStatus(status === 'open' ? 'online' : 'connecting');
};
online.onRefused = (why: Refusal) => {
  const code = joining ?? room?.code ?? '';
  if (joining) {
    joining = null;
    const note = why === 'missing' ? T.roomMissing(code) : why === 'full' ? T.roomFull(code) : T.unreachable;
    menu.showJoinNote(note, 'warn');
    return;
  }
  if (creatingLobby) {
    const setup = creatingLobby;
    if (why === 'taken') {
      // Someone else's already has this code: another.
      online.connect(newCode(), 'create', { ...hello(), cup: setup });
      return;
    }
    creatingLobby = null;
    cupScreen.setupNote(T.unreachable);
    return;
  }
  if (lobby) {
    // Lost the lobby (connection gone for good, or another tab took over): home, and say so.
    lobby = null;
    net = null;
    if (game) {
      game = null;
      hud.hideAll();
      hideDoubles();
    }
    cupScreen.hide();
    showHome();
    menu.showJoinNote(why === 'replaced' ? T.replaced : T.connectionLost, 'warn');
    return;
  }
  if (why === 'taken' && room) {
    // Someone else's room already has this code: same room, new code.
    room.code = newCode();
    goOnline();
    if (roomScreen.visible) roomScreen.update(room, pictures(), mySeat);
    return;
  }
  if (why === 'unreachable' && room && !game) {
    // No server (or no network): the room carries on in this browser only.
    roomScreen.setStatus('offline');
    return;
  }
  // Lost the room (connection gone for good, or another tab took over): home, and say so.
  const wasOnline = net !== null || (room !== null && humans(room).length > 1) || why === 'replaced';
  net = null;
  if (room && wasOnline) {
    room = null;
    setSeat('near0');
    if (game) {
      game = null;
      hud.hideAll();
      hideDoubles();
    }
    roomScreen.hide();
    showHome();
    menu.showJoinNote(why === 'replaced' ? T.replaced : T.connectionLost, 'warn');
  } else if (room) roomScreen.setStatus('offline');
};
online.onMessage = (m: ServerMessage) => {
  if (m.type === 'start') startOnline(m);
  else if (m.type === 'cup') {
    netCup = m;
    if (!m.cup) netCupSeen = null;
    // On the lobby page or the draw: show what is on now (the draw once the cup starts).
    if (!game && lobby && cupScreen.visible) showLobby();
  }
  else if (m.type === 'state') {
    if (!net) return;
    net.receive(m);
    serverClock = { tick: m.tick, at: performance.now() };
    // The server's word on everything but your own hits, which were shown as you made them.
    let events = m.events
      .filter(({ tick, event: e }) => !((e.type === 'hit' || e.type === 'whiff') && isMe(e.side, e.slot) && shownMine.has(`${e.type}@${tick}`)))
      .map((e) => e.event);
    for (const key of shownMine) if (Number(key.split('@')[1]) < m.tick - 240) shownMine.delete(key);
    // A tab in the background draws nothing: keep only what it must show on coming back,
    // not a burst of every hit sound since.
    if (performance.now() - lastFrameAt > 500) events = events.filter((e) => e.type === 'matchOver');
    pendingServerEvents.push(...events);
  } else if (m.type === 'end') {
    // The match was abandoned (everyone else left): back to the room. A finished match
    // keeps its result card up until you leave it.
    if (net && game && game.state !== 'over' && !hud.resultVisible) leaveGame();
  }
};

roomScreen.onEdit = (edit: RoomEdit) => {
  const r = room!;
  // Your own picks are remembered for next time, online or not.
  if (edit.kind === 'format') prefs.format = menu.lastFormat = edit.format;
  else if (edit.kind === 'level' && edit.seat === seatOf(other(mySide()), 0)) prefs.level = edit.level;
  else if (edit.kind === 'points') prefs.points = edit.points;
  else if (edit.kind === 'bestOf') prefs.bestOf = edit.bestOf;
  else if (edit.kind === 'name') prefs.name = cleanName(edit.name);
  else if (edit.kind === 'character') prefs.character = edit.character;
  savePrefs(prefs);
  if (online.connected) {
    // The server applies it and sends the room back to everyone.
    online.send({ type: 'edit', edit });
    if (edit.kind !== 'name') return;
  }
  setSeat(applyEdit(r, mySeat, edit));
  // The name box redraws itself as you type; everything else redraws from the room.
  roomScreen.update(r, pictures(), mySeat);
  ensureCast();
  // Your new character steps up with a racket raised.
  if (edit.kind === 'character') viewsOf(mySide())[mySlot()].celebrate('point');
};
roomScreen.onStart = () => {
  if (!roomScreen.canStart) return;
  // With friends in the room the server runs the match; alone, it runs right here.
  if (online.connected && humans(room!).length > 1) {
    online.send({ type: 'start' });
    return;
  }
  roomScreen.hide();
  play(gameConfig(room!));
};
roomScreen.onBack = () => {
  roomScreen.hide();
  if (online.active) {
    // Leaving an online room frees your seat; the next room gets a new code.
    online.leave();
    room = null;
    setSeat('near0');
  }
  showHome();
};
roomScreen.onCopy = () => {
  const link = `${location.origin}${location.pathname}?room=${room!.code}`;
  navigator.clipboard?.writeText(link).then(
    () => roomScreen.copied(),
    () => prompt(T.copyInvite, link),
  );
};
menu.onRoom = openRoom;
// Joining by code: your own room opens; anyone else's is looked up on the server.
menu.onJoin = (code) => {
  if (room?.code === code) {
    menu.hide();
    showRoom();
    return;
  }
  if (online.active) online.leave();
  room = null;
  joining = code;
  menu.showJoinNote(T.joining(code));
  online.connect(code, 'join', hello());
};
menu.onHowTo = () => quick.onHowTo();
menu.onPractice = () => play(practiceConfig());
// The Cup card always opens the setup (a cup going on your own can be continued from there).
menu.onCup = () => showCupSetup();

/** The Cup setup: a new cup on your own or with friends, or back into the one going. */
function showCupSetup(): void {
  menu.hide();
  roomScreen.hide();
  const waiting = cupSave && !champion(cupSave.cup) ? nextMatchOf(cupSave.cup, YOU) : null;
  const label = cupSave && !champion(cupSave.cup) ? (waiting ? roundName(cupSave.cup, waiting.round) : T.cupOtherCourts) : null;
  cupScreen.showSetup(loadCupSetup(), { name: prefs.name, picture: portraits(characters, [prefs.character])[prefs.character] }, label);
}

/** Every character in the cup, drawn as portraits for the draw. */
const cupPictures = () => portraits(characters, [...new Set(cupSave!.cup.entrants.flatMap((e) => e.characters))]);

/** What the draw's dock offers now. */
function cupAction(): CupAction {
  const cup = cupSave!.cup;
  const champ = champion(cup);
  if (champ) return { kind: 'done', youWon: champ.id === YOU, champion: champ.name };
  const mine = nextMatchOf(cup, YOU);
  // Your match can start whenever it is ready; the other courts wait while you play.
  if (mine) {
    const rival = entrantOf(cup, mine.a === YOU ? mine.b : mine.a)!;
    return { kind: 'play', round: roundName(cup, mine.round), rival: rival.name };
  }
  if (isOut(cup, YOU) && !cupSave!.watching && !cupSims.length) return { kind: 'out' };
  return cupSave!.watching ? { kind: 'watching' } : { kind: 'simulating' };
}

/** Starts the matches on other courts that are due (this round's, or every round when watching). */
function queueCupSims(): void {
  if (!cupSave || cupSims.length) return;
  const cup = cupSave.cup;
  for (const m of matchesToSimulate(cup, YOU, cupSave.watching)) cupSims.push(new MatchSim(cup, m.id, cupSave.nextSeed++));
}

/** The live scores of the matches on other courts. */
function cupLive(): Map<string, LiveScore> {
  return new Map(cupSims.map((sim) => [sim.matchId, sim.score]));
}

/** The Cup page: the draw of the cup in progress, or the setup for a new one. */
function showCup(): void {
  menu.hide();
  roomScreen.hide();
  if (!cupSave) {
    showCupSetup();
    return;
  }
  queueCupSims();
  cupScreen.showDraw(cupSave.cup, YOU, cupPictures(), cupLive(), cupAction());
}

/**
 * Plays the matches on other courts a slice per frame (a few milliseconds in all, so the
 * page never stalls), counting their scores up on the draw, and records each as it ends.
 */
function stepCup(dt: number): void {
  if (!cupSave || !cupScreen.visible || !cupSims.length || online.active) return;
  // About 6 ms of every 16: the same pace when the draw is drawn at fewer frames a second.
  const budget = Math.min(12, 6 * dt * 60) / cupSims.length;
  for (const sim of cupSims) sim.run(budget);
  finishCupSims(false);
  cupRedrawIn -= dt;
  if (cupRedrawIn <= 0 && cupSims.length) {
    cupRedrawIn = 0.15;
    cupScreen.updateLive(cupSave.cup, YOU, cupLive());
  }
}

/** Records the simulated matches that have ended (all of them at once with `now`). */
function finishCupSims(now: boolean): void {
  const save = cupSave!;
  let changed = false;
  for (;;) {
    for (let i = cupSims.length - 1; i >= 0; i--) {
      const sim = cupSims[i];
      if (now) sim.run();
      const result = sim.result;
      if (!result) continue;
      recordResult(save.cup, sim.matchId, result.winner, result.games);
      cupSims.splice(i, 1);
      changed = true;
    }
    if (cupSims.length) break;
    // A round done: the next one's computer matches follow on when watching to the end.
    queueCupSims();
    if (!now || !cupSims.length) break;
  }
  if (!changed) return;
  saveCup(save);
  cupScreen.showDraw(save.cup, YOU, cupPictures(), cupLive(), cupAction());
  if (champion(save.cup) && !cupSims.length) {
    crowd.cheer(0.8, 2.5);
    audio.crowd('cheer', 0.8, 2.5);
  }
}

cupScreen.onResume = () => showCup();
cupScreen.onStart = (setup: CupSetup) => {
  saveCupSetup(setup);
  const seed = (Date.now() & 0x7fffffff) | 1;
  const specs = soloEntrants(setup, { name: prefs.name, character: prefs.character }, seed);
  cupSave = { cup: createCup(specs, setup.format, setup.match, seed), nextSeed: seed + 1, watching: false };
  saveCup(cupSave);
  showCup();
};
cupScreen.onPlay = () => {
  const save = cupSave;
  const m = save && nextMatchOf(save.cup, YOU);
  if (!save || !m) return;
  const me = entrantOf(save.cup, YOU)!;
  const rival = entrantOf(save.cup, m.a === YOU ? m.b : m.a)!;
  cupMatch = m.id;
  cupCast = { near0: me.characters[0], near1: me.characters[1] ?? me.characters[0], far0: rival.characters[0], far1: rival.characters[1] ?? rival.characters[0] };
  cupScreen.hide();
  if (online.active) {
    // A cup against the computer is played on your own.
    online.leave();
    room = null;
  }
  play({
    mode: 'match',
    level: rival.level,
    match: save.cup.match,
    format: save.cup.format,
    seatLevels: { near1: me.level, far0: rival.level, far1: rival.level },
  });
};
cupScreen.onSkip = () => finishCupSims(true);
cupScreen.onWatch = () => {
  cupSave!.watching = true;
  saveCup(cupSave);
  showCup();
};
cupScreen.onNew = () => {
  cupSims.length = 0;
  cupSave = null;
  saveCup(null);
  showCup();
};
cupScreen.onLeave = () => {
  cupSims.length = 0;
  cupSave = null;
  saveCup(null);
  cupScreen.hide();
  showHome();
};
cupScreen.onBack = () => {
  cupScreen.hide();
  // Online, Home leaves the lobby (your place in it goes, the cup plays on without you).
  if (online.active) {
    online.leave();
    lobby = null;
    room = null;
    creatingLobby = null;
  }
  showHome();
};
cupScreen.onRoom = () => {
  netCupSeen = netCup?.cup ?? null;
  showLobby();
};

// A cup with friends: open a lobby under a new code, with you as its host.
cupScreen.onCreateLobby = (setup: CupSetup) => {
  saveCupSetup(setup);
  if (online.active) online.leave();
  room = null;
  lobby = null;
  creatingLobby = setup;
  cupScreen.setupNote(T.cupConnecting);
  online.connect(newCode(), 'create', { ...hello(), cup: setup });
};
cupScreen.onLobbyEdit = (edit) => {
  // Your own picks are remembered for next time.
  if (edit.kind === 'name') prefs.name = cleanName(edit.name);
  else if (edit.kind === 'character') prefs.character = edit.character;
  savePrefs(prefs);
  online.send({ type: 'lobbyEdit', edit });
};
cupScreen.onLobbyStart = () => online.send({ type: 'start' });
cupScreen.onCopy = () => {
  const code = lobby?.code ?? room?.code ?? '';
  const link = `${location.origin}${location.pathname}?room=${code}`;
  navigator.clipboard?.writeText(link).then(
    () => cupScreen.copied(),
    () => prompt(T.copyInvite, link),
  );
};
cupScreen.onMatchReady = () => {
  const c = netCup?.cup;
  const me = myNetEntrant();
  const m = c && me ? nextMatchOf(c, me) : null;
  if (!m) return;
  matchReadyFor = m.id;
  online.send({ type: 'matchReady' });
  showLobby();
};

/** The lobby page, or the cup's draw while it is on (and after, until you go back). */
function showLobby(): void {
  const l = lobby;
  if (!l || !lobbyYou) return;
  menu.hide();
  roomScreen.hide();
  const c = netCup?.cup;
  if (c && (l.state === 'playing' || (champion(c) && c !== netCupSeen))) {
    showNetCup();
    return;
  }
  netCupKey = '';
  cupScreen.showLobby(l, lobbyYou, pictures());
}

/** Your entrant in the lobby's cup (your team when it started), if you are in it. */
function myNetEntrant(): string | null {
  const c = netCup?.cup;
  const me = lobby?.people.find((p) => p.id === lobbyYou);
  if (!c || !me) return null;
  const id = `team:${me.team}`;
  return c.entrants.some((e) => e.id === id) ? id : null;
}

/** What the online draw's dock says: a countdown (with Ready), waiting, out, watching, or the champion. */
function netCupAction(): CupAction {
  const n = netCup!;
  const c = n.cup!;
  const me = myNetEntrant();
  const champ = champion(c);
  if (champ) return { kind: 'doneOnline', youWon: champ.id === me, champion: champ.name };
  if (!me) return { kind: 'spectating' };
  const m = nextMatchOf(c, me);
  if (m) {
    const rival = entrantOf(c, m.a === me ? m.b : m.a)!;
    const seconds = n.starts[m.id];
    if (seconds !== undefined) {
      return { kind: 'starting', round: roundName(c, m.round), rival: rival.name, seconds, ready: n.ready[m.id] ?? [0, 0], youReady: matchReadyFor === m.id };
    }
    return { kind: 'waiting' };
  }
  return isOut(c, me) ? { kind: 'outOnline' } : { kind: 'waiting' };
}

/** The lobby's cup draw, with what is being played and when your match starts. */
function showNetCup(): void {
  const n = netCup!;
  const c = n.cup!;
  menu.hide();
  // The same draw already up: just the live scores and the dock, so scrolling it is never cut short.
  const key = JSON.stringify(c.rounds.map((r) => r.map((m) => [m.a, m.b, m.winner])));
  if (cupScreen.visible && !cupScreen.lobbyShown && key === netCupKey) {
    cupScreen.updateLive(c, myNetEntrant() ?? '', new Map(Object.entries(n.live)));
    cupScreen.setAction(netCupAction());
    return;
  }
  netCupKey = key;
  const pics = portraits(characters, [...new Set(c.entrants.flatMap((e) => e.characters))]);
  cupScreen.showDraw(c, myNetEntrant() ?? '', pics, new Map(Object.entries(n.live)), netCupAction(), true);
}
let netCupKey = '';

/** Your cup match ended: its result goes into the draw. */
function recordCupMatch(g: Game): void {
  const save = cupSave;
  const m = save && cupMatch ? save.cup.rounds.flat().find((x) => x.id === cupMatch) : null;
  if (!save || !m || !g.match?.winner) return;
  const rival = m.a === YOU ? m.b! : m.a!;
  const youFirst = m.a === YOU;
  const games = g.match.history.map((h): [number, number] => (youFirst ? [h.near, h.far] : [h.far, h.near]));
  recordResult(save.cup, m.id, g.match.winner === 'near' ? YOU : rival, games);
  saveCup(save);
}

/** An online match starts (or carries on, after a reconnect) from the server's state. */
function startOnline(m: Extract<ServerMessage, { type: 'start' }>): void {
  if (!m.config.humans?.includes(m.you)) return; // not yours (you left it)
  // Your seat in this match (in a cup not always your room seat), and who is who.
  setSeat(m.you);
  netCupMatch = m.matchId ?? null;
  netCast = m.cast;
  netNames = m.names;
  net = new Predictor(m.config, m.seed, mySeat, m.tick, m.snap);
  serverClock = { tick: m.tick, at: performance.now() };
  pendingServerEvents.length = 0;
  shownMine.clear();
  outbox.length = 0;
  lastSent = null;
  menu.hide();
  roomScreen.hide();
  cupScreen.hide();
  quick.setOpen(false);
  beginGame(net.game, m.config);
  // A cup match opens with its round.
  const c = netCup?.cup;
  const cm = c && m.matchId ? c.rounds.flat().find((x) => x.id === m.matchId) : null;
  if (c && cm) {
    const theirs = net.game.seats.filter((seat) => sideOfSeat(seat) !== mySide()).map((seat) => m.names[seat]);
    hud.announce(roundName(c, cm.round).toUpperCase(), T.cupVs(theirs.filter(Boolean).join(' & ')));
  }
}

const scoreboard = new Scoreboard();
scene.add(scoreboard.root);
// Stand them in their halves for the menu backdrop.
nearView.update(0, 5.1, null, 0);
farView.update(0, -5.1, null, 0);
loading.hidden = true;
// An invite link (?room=CODE) fills in the code box on the home screen; a broken one says so.
if (params.has('room')) {
  // Strict: the link must carry a whole code (case, spaces and dashes aside), not
  // something that merely cleans up into one.
  const invited = (params.get('room') ?? '').toUpperCase().replace(/[\s-]/g, '');
  // The link has done its job: a reload should not join it again (the tab remembers its room).
  params.delete('room');
  history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
  if (isRoomCode(invited)) {
    menu.setJoinCode(invited);
    menu.onJoin(invited);
  } else menu.showJoinNote(T.badInvite, 'warn');
} else {
  // Reloaded while in an online room: straight back into it (and its match, if one is on).
  const before = roomBeforeReload();
  if (before && isRoomCode(before)) menu.onJoin(before);
}
// The Chef Intern crew (2.7 MB) loads behind the first screen; until then anyone who picked
// one of them is drawn as Ace.
loadKayKit(characters)
  .then(() => {
    ensureCast();
    if (roomScreen.visible && room) roomScreen.update(room, pictures());
    if (menu.visible) showHome();
  })
  .catch((err) => console.warn('Chef Intern characters failed to load', err));
if (demo) startGame({ mode: 'match', level: 'normal', match: { pointsToWin: 11, bestOf: 3 } });
else showHome();

/**
 * Your input for the next step, in game terms. Turned around (you on the far team) the
 * keys still mean screen directions: left/right and towards/away are flipped for the game,
 * and the aim (always from your own view) is given explicitly.
 */
function myInput(g: Game, dt: number): PlayerInput {
  const presses = [...keyboard.takePresses(), ...touch.takePresses()];
  if (demoAi) return demoAi.step(g.rally, dt);
  // The joystick wins while it is held; otherwise the keys.
  const stick = touch.move();
  const move = stick.x !== 0 || stick.forward !== 0 ? stick : keyboard.move();
  lastMove = move;
  if (!flip) return { move, presses };
  return { move: { x: -move.x, forward: -move.forward, run: move.run }, presses, aim: move.x || null };
}

/**
 * Online timing. The browser runs ahead of the server by the round trip plus a little, so
 * an input for tick t reaches the server before it plays tick t. `serverClock` is the
 * server's tick when its last state arrived.
 */
let serverClock = { tick: 0, at: 0 };
const LEAD_TICKS = 3;
/** Ticks the browser should have simulated by now. */
function targetTick(now: number): number {
  return serverClock.tick + (online.rtt + (now - serverClock.at)) / 1000 / SIM_DT + LEAD_TICKS;
}
/** Server events waiting for the next frame, and inputs waiting to be sent. */
const pendingServerEvents: GameEvent[] = [];
const outbox: WireInput[] = [];
let lastSent: WireMove | null = null;

/** One online step: your input goes into the game here and out to the server. */
function stepOnline(n: Predictor, input: PlayerInput): GameEvent[] {
  const w = toWire(input);
  const changed = !lastSent || w.x !== lastSent.x || w.f !== lastSent.f || w.r !== lastSent.r || w.a !== lastSent.a;
  if (changed || input.presses.length) {
    outbox.push({ t: n.tick, ...w, ...(input.presses.length ? { p: [...input.presses] } : {}) });
    lastSent = w;
  }
  // Only your own hits and misses show at once; the server tells about everything else.
  const tick = n.tick;
  const mine = n.advance(input).filter((e) => (e.type === 'hit' || e.type === 'whiff') && isMe(e.side, e.slot));
  for (const e of mine) shownMine.add(`${e.type}@${tick}`);
  return mine;
}

/**
 * Your own hits and misses already shown, by tick, so the server's word on them is not
 * shown twice. One the browser got wrong (the server saw a hit where it predicted a miss,
 * say) still shows when the server's word arrives.
 */
const shownMine = new Set<string>();

/** Runs the online match up to where it should be; returns what happened. */
function runOnline(n: Predictor, dt: number): GameEvent[] {
  const events: GameEvent[] = [];
  const behind = targetTick(performance.now()) - n.tick;
  let steps: number;
  if (behind > 24) steps = Math.min(Math.floor(behind), 60); // catch up at once
  else if (behind < -24) steps = 0; // far ahead: wait for the server
  else {
    // Close: run a touch faster or slower until in step.
    acc += dt * (1 + Math.max(-0.25, Math.min(0.25, behind * 0.03)));
    steps = Math.floor(acc / SIM_DT);
    acc -= steps * SIM_DT;
  }
  for (let i = 0; i < steps; i++) events.push(...stepOnline(n, myInput(n.game, SIM_DT)));
  if (outbox.length) {
    online.send({ type: 'input', inputs: outbox.splice(0) });
  }
  n.ease(dt);
  events.push(...pendingServerEvents.splice(0));
  return events;
}

/** Left/right placement of a sound from its court x. */
const panOf = (x: number) => Math.max(-0.8, Math.min(0.8, x / 5));

/** Seconds the simulation stays frozen for a hit-stop. */
let freeze = 0;

function handleEvents(g: Game, events: GameEvent[]): GameEvent[] {
  for (const e of events) {
    if (e.type === 'hit') {
      // Call-outs, stats and the buzz are for your own hits, not your doubles partner's.
      const mine = isMe(e.side, e.slot);
      if (mine && !e.shot.startsWith('serve')) {
        if (e.quality === 'perfect') stats.perfect++;
        if (e.shot === 'smash') stats.smashes++;
      }
      hud.hit(mine ? 'near' : 'far', e.shot, e.quality);
      if (mine && touch.active && quick.settings.vibration && !demo) buzzHit(e.shot, e.quality);
      audio.hit(e.shot, e.quality, panOf(shownX(e.at.x)), shownSide(e.side) === 'far');
      const hard = e.shot === 'smash' ? 1 : e.shot === 'clear' || e.shot === 'serveHigh' ? 0.55 : 0.2;
      particles.feathers(shown3(e.at), Math.min(1, hard + (e.quality === 'perfect' ? 0.3 : 0)));
      // Hit-stop and a jolt: the game holds its breath on a smash (online the game cannot
      // stop, so only the jolt).
      if (e.shot === 'smash' && net) view.shake(e.quality === 'perfect' ? 0.12 : 0.07);
      else if (e.shot === 'smash') {
        freeze = Math.max(freeze, e.quality === 'perfect' ? 0.09 : 0.05);
        view.shake(e.quality === 'perfect' ? 0.12 : 0.07);
      } else if (e.quality === 'perfect' && e.shot === 'clear' && mine && !net) {
        freeze = Math.max(freeze, 0.04);
      }
    } else if (e.type === 'whiff') {
      if (isMe(e.side, e.slot)) hud.whiff();
      audio.whiff(panOf(shownX(g.rally.teams[e.side][e.slot].x)));
    } else if (e.type === 'net') audio.net(panOf(shownX(e.at.x)));
    else if (e.type === 'land') {
      stats.longest = Math.max(stats.longest, g.rally.hits);
      if (e.reason === 'in' && e.winner === mySide()) stats.winners++;
      audio.land(panOf(shownX(e.at.x)), shownSide(e.side) === 'far');
      particles.dust(shownXZ(e.at));
    } else if (e.type === 'serveReady') shuttleView.resetTrail();
    else if (e.type === 'point') {
      // Everything from your team's point of view: 'near' is you.
      const winner = shownSide(e.winner);
      const last = g.match?.history.at(-1);
      const gameWon = e.result?.gameWinner ? shownSide(e.result.gameWinner) : null;
      const score = gameWon && last ? (flip ? `${last.far}–${last.near}` : `${last.near}–${last.far}`) : '';
      hud.point(winner, e.reason, g.config.mode, gameWon, score);
      for (const v of viewsOf(e.winner)) v.celebrate('point');
      // The crowd is on the player's side: louder for their points and for games.
      const power = gameWon ? 1 : winner === 'near' ? 0.9 : 0.45;
      const seconds = gameWon ? 2.6 : 1.4;
      crowd.cheer(power, seconds);
      if (e.reason === 'out' || e.reason === 'net') audio.crowd('ooh', 0.9);
      if (winner === 'near' || gameWon) audio.crowd('cheer', power, seconds);
      if (!e.result?.matchWinner) {
        if (gameWon) audio.fanfare('game');
        else audio.pointChime(winner === 'near');
      }
    } else if (e.type === 'matchOver') {
      const won = e.winner === mySide();
      for (const v of viewsOf(mySide())) v.celebrate(won ? 'win' : 'lose');
      for (const v of viewsOf(other(mySide()))) v.celebrate(won ? 'lose' : 'win');
      crowd.cheer(won ? 1 : 0.6, 5);
      audio.fanfare(won ? 'win' : 'lose');
      audio.crowd('cheer', won ? 1 : 0.5, 4);
      if (won) particles.confetti();
      if (demo) setTimeout(() => startGame(lastConfig!), 3000);
      else {
        if (cupMatch) recordCupMatch(g);
        hud.showResult(flip ? g.match!.mirrored() : g.match!, stats);
      }
    }
  }
  return events;
}

const _ring = new THREE.Vector3();
/** The tutorial card and the timing ring, every frame. */
/** Puts the timing ring over where the racket would meet the shuttle, or hides it. */
function showRing(guide: ReturnType<Rally['timingGuide']>): void {
  if (!guide) {
    coach.ring(null);
    return;
  }
  const at = shown3(guide.at);
  _ring.set(at.x, at.y, at.z).project(view.camera);
  coach.ring({ x: ((_ring.x + 1) / 2) * innerWidth, y: ((1 - _ring.y) / 2) * innerHeight }, guide.in, guide.quality, guide.smash);
}

/**
 * The tutorial card and the timing ring, every frame. Outside the tutorial the ring helps
 * in every match and practice (online, each player sees their own) unless switched off in
 * the menu.
 */
function updateTutorial(g: Game, events: GameEvent[], dt: number): void {
  const t = tutorial;
  if (!t) {
    const r = g.rally;
    const on = quick.settings.ring && !paused && !demo && g.state !== 'over' && !r.swing(mySide(), mySlot());
    showRing(on ? r.timingGuide(mySide(), 1, mySlot()) : null);
    return;
  }
  if (t.update(dt, lastMove, events)) {
    if (t.step === 'done') markTutorialDone();
    showCoach();
  } else if (t.step === 'return') coach.setProgress(t);
  coach.tip(t.tip);
  coach.update(dt);
  const teachesTiming = t.step === 'return' || t.step === 'perfect' || t.step === 'shots' || t.step === 'done';
  showRing(teachesTiming && !paused && !g.rally.swings.near ? g.rally.timingGuide('near') : null);
}

/**
 * Slow motion for a decisive moment: at game or match point, the last half second of a
 * shuttle that will end the rally (going out, or landing where the receiver cannot reach).
 */
let flightId = -1;
let flightClock = 0;
function slowMo(g: Game): boolean {
  const r = g.rally;
  if (net) return false; // online the game keeps the server's time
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
      audio.squeak(panOf(shownX(p.x)), shownSide(side) === 'far');
      f.cool = 0.35;
    }
    Object.assign(f, { x: p.x, z: p.z, vx, vz });
  }
}

let lastBoard = '';

const clock = new THREE.Clock();
let acc = 0;

/** Where a player is drawn: online with what is left of a correction, turned around for the far team. */
function drawnAt(r: Rally, side: Side, slot: number): { x: number; z: number } {
  return shownXZ(net && r === net.game.rally ? net.player(side, slot) : r.teams[side][slot]);
}

/** Moves the four player models to where the rally has them. */
function updatePlayers(r: Rally, dt: number): void {
  for (const side of ['near', 'far'] as const) {
    for (let slot = 0; slot < r.size; slot++) {
      const at = drawnAt(r, side, slot);
      viewsOf(side)[slot].update(at.x, at.z, r.swing(side, slot), dt);
    }
  }
}

/** Where each seat stands in the room's line-up (x, z, and a slight turn), by format. */
const LINEUP: Record<Format, Partial<Record<SeatId, [number, number, number]>>> = {
  singles: { near0: [0, 5.2, 0.15], far0: [0, -2.4, -0.1] },
  doubles: { near0: [-0.75, 5.2, 0.3], near1: [0.75, 5.2, -0.3], far0: [-0.9, -2.4, 0.15], far1: [0.9, -2.4, -0.15] },
};

/**
 * The room's line-up: everyone in their picked character, standing on court facing the
 * camera, your team close in front and the rivals across the net. A yellow ring marks you.
 */
function stageLobby(dt: number): void {
  const spots = LINEUP[room?.format ?? 'singles'];
  const views: Record<SeatId, PlayerView> = { near0: nearView, near1: nearMate, far0: farView, far1: farMate };
  for (const id of ['near0', 'near1', 'far0', 'far1'] as SeatId[]) {
    const spot = spots[id];
    const v = views[id];
    v.setVisible(!!spot);
    if (!spot) continue;
    v.standAt(spot[0], spot[1], spot[2]);
    v.update(spot[0], spot[1], null, dt);
  }
  const mine = spots[seatOf('near', mySlot())] ?? spots.near0!;
  youRing.visible = true;
  youRing.position.set(mine[0], 0.02, mine[1]);
}

/**
 * Attract mode: a doubles match between four computer players, played behind the home
 * screen and the room. A new one starts whenever it ends. Only feathers, dust, the odd
 * cheer and quiet hit sounds come out of it; no score or call-outs.
 */
let attract: { game: Game; near: Ai; acc: number } | null = null;
function stepAttract(dt: number): Game | null {
  if (demo) return null;
  if (!attract || attract.game.state === 'over') {
    const seed = (Date.now() & 0xffff) + 1;
    attract = {
      game: new Game({ mode: 'match', level: 'hard', match: { pointsToWin: 21, bestOf: 1 }, format: 'doubles' }, seed),
      near: new Ai('near', 'hard', seed + 7, 0, -HUMAN_BIAS),
      acc: 0,
    };
    ensureCast();
    nearMate.setVisible(true);
    farMate.setVisible(true);
    youRing.visible = false;
  }
  const a = attract;
  a.acc += dt;
  while (a.acc >= SIM_DT) {
    a.game.step(SIM_DT, a.near.step(a.game.rally, SIM_DT));
    a.acc -= SIM_DT;
  }
  for (const e of a.game.drain()) {
    if (e.type === 'hit') {
      particles.feathers(e.at, e.shot === 'smash' ? 0.9 : 0.3);
      audio.hit(e.shot, e.quality, panOf(e.at.x) * 0.5, true);
    } else if (e.type === 'land') particles.dust(e.at);
    else if (e.type === 'point' && e.reason === 'in') crowd.cheer(0.5, 1.2);
  }
  return a.game;
}

/** When the last frame ran (frames stop while the tab is in the background). */
let lastFrameAt = 0;

/**
 * Frames a second while a page covers the rooftop: the bit of scene that peeks out does
 * not need 60, and phones stay cooler. Null: as fast as the screen goes.
 */
function frameCap(): number | null {
  if (game) return null;
  if (cupScreen.coversScene) return 20;
  if (cupScreen.visible) return 30; // the draw, with the rooftop dimmed behind it
  return null;
}

renderer.setAnimationLoop((time: number) => {
  const cap = frameCap();
  // Skipped frames add their time to the next one drawn (the clock keeps running).
  if (cap && time - lastFrameAt < 1000 / cap - 4) return;
  lastFrameAt = performance.now();
  const raw = clock.getDelta();
  const dt = Math.min(raw, 0.1);
  // A capped frame rate is not the device struggling: leave the resolution alone.
  if (!document.hidden && !cap) {
    adaptive.sample(raw);
    perf.setPing(online.connected ? online.rtt : null);
    perf.sample(raw, adaptive.pixelRatio);
  }
  const g = game;
  // Game time runs slower in slow motion and stops during a hit-stop; the camera and the
  // HUD keep real time.
  let scale = 1;
  if (g && net) {
    // Online: the match keeps the server's time; no pause, slow motion or hit-stop.
    updateTutorial(g, handleEvents(g, runOnline(net, dt)), dt);
  } else if (g && !paused) {
    if (freeze > 0) {
      freeze -= dt;
      scale = 0;
    } else if (slowMo(g)) scale = 0.4;
    acc += dt * scale;
    while (acc >= SIM_DT) {
      g.step(SIM_DT, { [mySeat]: myInput(g, SIM_DT) });
      acc -= SIM_DT;
      if (g.rally.flightId !== flightId) {
        flightId = g.rally.flightId;
        flightClock = 0;
      } else flightClock += SIM_DT;
    }
    updateTutorial(g, handleEvents(g, g.drain()), dt);
  } else {
    acc = 0;
    keyboard.takePresses();
  }
  const gdt = paused ? 0 : dt * scale;

  // The room stages its line-up; otherwise the home screen's backdrop plays whenever no
  // match is on.
  stepCup(dt);
  const lineup = !g && roomScreen.visible && !demo;
  const shown = g ?? (lineup ? null : stepAttract(dt));
  shuttleView.root.visible = shown !== null;
  if (lineup) {
    stageLobby(dt);
    if (!orbit) view.lobby(clock.elapsedTime, innerWidth <= 720 ? 'top' : 'center');
  } else if (!g && shown) {
    for (const v of [nearView, farView, nearMate, farMate]) {
      v.play();
      v.setVisible(true);
    }
    youRing.visible = false;
    const r = shown.rally;
    updatePlayers(r, dt);
    shuttleView.update(r.pos, r.vel, null, r.phase === 'play', view.camera, dt);
    if (shown.match) scoreboard.set(shown.match.score.near, shown.match.score.far);
    if (!orbit) view.home(clock.elapsedTime, innerWidth > 720 && innerWidth / innerHeight > 1.2 ? 'left' : 'bottom');
  } else if (g) {
    const r = g.rally;
    const me = drawnAt(r, mySide(), mySlot());
    updatePlayers(r, gdt);
    if (r.doubles) youRing.position.set(me.x, 0.02, me.z);
    const landing = r.flight?.landing;
    shuttleView.update(shown3(net ? net.shuttle() : r.pos), shown3(r.vel), landing ? shownXZ(landing) : null, r.phase === 'play', view.camera, gdt);
    squeaks(g, gdt);
    const m = g.match && flip ? g.match.mirrored() : g.match;
    const board = m ? [m.score.near, m.score.far] : [r.hits, r.best];
    scoreboard.set(board[0], board[1]);
    const boardKey = board.join('-');
    if (lastBoard && boardKey !== lastBoard && g.match) audio.flip();
    lastBoard = boardKey;
    if (m) hud.setScore(m, r.phase === 'serve');
    else hud.setRally(r.hits, r.best);
    hud.showServeHint(!paused && !demo && r.phase === 'serve' && isMe(r.server, r.serverSlot) && g.state === 'playing' && tutorial?.step !== 'serve' && tutorial?.step !== 'move', g.autoServeIn);
    if (orbit) orbit.update();
    else view.update(me.x, me.z, dt);
  } else {
    nearView.update(0, 5.1, null, dt);
    farView.update(0, -5.1, null, dt);
    if (!orbit) view.update(0, 0, dt);
  }
  if (g) attract = null;
  else coach.ring(null);
  crowd.update(paused ? 0 : dt);
  particles.update(paused ? 0 : g ? gdt : dt);
  scoreboard.update(dt);
  ambience.update();
  music.update();
  touch.setVisible(!!g && !paused && !menu.visible && !roomScreen.visible && !cupScreen.visible && !hud.resultVisible && g.state !== 'over');
  quick.setInGame(!!g && g.state !== 'over');
  document.body.classList.toggle('overlay', roomScreen.visible || cupScreen.visible || hud.resultVisible);
  hud.update(dt);
  (sky.material as THREE.ShaderMaterial).uniforms.uTime.value += dt;
  post.render(dt);
});
