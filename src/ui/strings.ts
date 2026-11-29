// Every piece of player-facing text, in one place. English is the default; another
// language can be added later by swapping this object.

import type { Level } from '../game/game';

const kbd = (k: string) => `<kbd>${k}</kbd>`;

/** Primary keys shown in the UI (src/input/keyboard.ts also accepts J/K and Z/X). */
export const KEYS = { move: 'WASD', run: 'Shift', smash: 'F', drop: 'Space' } as const;

export const T = {
  loading: 'Heading up to the roof…',
  tagline: 'Golden-hour badminton on a city rooftop.',

  // Menu
  opponent: 'Opponent',
  pointsPerGame: 'Points per game',
  games: 'Games',
  characters: 'Characters',
  sound: 'Sound',
  music: 'Music',
  on: 'On',
  off: 'Off',
  toggleSound: 'Sound on/off',
  pause: 'Pause',
  highGraphics: 'High graphics',
  vibration: 'Vibration',
  showFps: 'Show FPS',
  fullscreen: 'Fullscreen',
  exitFullscreen: 'Exit fullscreen',
  install: 'Install as app',
  iosInstall: 'For full screen on iPhone: tap Share, then Add to Home Screen.',
  zoom: 'Zoom',
  zoomHint: 'Scroll or pinch the court to zoom; close up, the camera follows you.',
  restart: 'Restart match',
  quit: 'Quit to main menu',
  graphics: 'Graphics',
  high: 'High',
  low: 'Low',
  level: { easy: 'Easy', normal: 'Normal', hard: 'Hard' } satisfies Record<Level, string>,
  oneGame: '1 game',
  bestOf3: 'Best of 3',
  play: 'Play',
  practice: 'Practice',
  resume: 'Resume',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  controls:
    `${kbd(KEYS.move)} move · ${kbd(KEYS.run)} run · ${kbd(KEYS.smash)} smash / clear · ` +
    `${kbd(KEYS.drop)} drop / net shot · hit just before the shuttle reaches you`,

  // Key hints in the corner
  hintMove: 'Move',
  hintRun: 'Run',
  hintSmash: 'Smash',
  hintDrop: 'Drop',
  serveHint: `${kbd(KEYS.smash)} high serve &nbsp;·&nbsp; ${kbd(KEYS.drop)} short serve`,
  serveHintTouch: `Tap ${kbd('SMASH')} to serve high, ${kbd('DROP')} to serve short`,

  // Score and rally
  you: 'You',
  cpu: 'CPU',
  rally: 'Rally',
  best: (n: number) => `Best ${n}`,
  deuce: 'Deuce',
  gamePoint: 'Game point!',
  cpuGamePoint: 'CPU game point',
  matchPoint: 'Match point!',
  cpuMatchPoint: 'CPU match point',

  // Hit call-outs
  perfect: 'PERFECT!',
  smash: 'SMASH!',
  late: 'Late!',
  miss: 'Miss!',

  // Point results
  fault: 'FAULT!',
  net: 'NET!',
  out: 'OUT!',
  in: 'IN!',
  missed: 'Missed…',
  point: 'POINT!',
  cpuPoint: 'CPU POINT',
  yourPoint: 'Your point',
  cpusPoint: "CPU's point",
  faultSub: 'Serve landed outside the box',
  game: 'GAME!',
  gameSub: (youWon: boolean, score: string) => `${youWon ? 'You take' : 'CPU takes'} the game · ${score}`,

  // End of match
  win: 'YOU WIN!',
  lose: 'You lost…',
  playAgain: 'Play again',
  stats: (s: { longest: number; perfect: number; smashes: number; winners: number }) =>
    `Longest rally <b>${s.longest}</b> · Perfect hits <b>${s.perfect}</b> · Smashes <b>${s.smashes}</b> · Winners <b>${s.winners}</b>`,
  menu: 'Menu',
};
