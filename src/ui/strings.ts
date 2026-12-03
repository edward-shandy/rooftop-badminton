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
  format: 'Play',
  singles: 'Singles',
  doubles: 'Doubles',
  singlesSub: '1 vs 1',
  doublesSub: '2 vs 2 with a partner',

  playingAs: 'Playing as',
  joinRoom: 'Join a friend’s room',
  roomCode: 'Room code',
  join: 'Join',
  codeEmpty: 'Type the 4-character code your friend shared.',
  codeShort: 'Room codes have 4 characters.',
  codeLookalike: (chars: string[]) => `Room codes never use ${chars.join(', ')}: they look too much like other letters. Check the code with your friend.`,
  badInvite: 'That invite link has no valid room code. Ask your friend for the code.',
  joining: (code: string) => `Looking for room ${code}…`,
  roomMissing: (code: string) => `There is no room ${code} right now. Check the code, or ask your friend to open the room again.`,
  roomFull: (code: string) => `Room ${code} is full: every seat has a person in it.`,
  unreachable: 'Can’t reach the game server. Check your connection and try again.',
  connectionLost: 'Lost the connection to the room.',
  replaced: 'This room is open in another tab, so this one left it.',
  change: 'Change',
  changeCharacter: 'Change your name or character',

  // Cup
  cup: 'Cup',
  cupSub: 'A knockout draw, 2 to 16 players',
  cupResume: (round: string) => `Your cup is waiting: ${round.toLowerCase()}`,
  cupLead: 'A knockout cup with a BWF-style draw: seeds, byes for the strongest, lose once and you are out.',
  cupFacts: ['Seeds and byes placed like a BWF draw', 'Lose once and you are out', 'Matches on the other courts play out live', 'Your cup is saved: carry on any time'],
  cupSinglesSub: 'One against one',
  cupDoublesSub: 'You and a computer partner',
  cupCountNote: (doubles: boolean, max: number) => `${doubles ? 'Teams' : 'Players'} in the draw, you included: 2 to ${max}.`,
  cupQuickTitle: 'Quick',
  cupClassicTitle: 'Classic',
  cupFullTitle: 'Full',
  cupMixedSub: 'Strong to weak, the best seeded',
  cupEasySub: 'Relaxed rallies',
  cupNormalSub: 'A fair fight',
  cupHardSub: 'Tough from the first round',
  cupPreview: 'The draw',
  cupPreviewNote: (rounds: number, seeds: number, byes: number) =>
    `${rounds} ${rounds === 1 ? 'round' : 'rounds'} · ${seeds} seeds${byes ? ` · ${byes} ${byes === 1 ? 'bye' : 'byes'}` : ''}. Who goes where is drawn when you start.`,
  cupEvent: 'Event',
  cupPlayers: 'Players',
  cupTeams: 'Teams',
  fewer: 'Fewer',
  more: 'More',
  cupDrawNote: (size: number, byes: number) => `Draw of ${size}${byes ? ` · ${byes} ${byes === 1 ? 'bye' : 'byes'} for the top seeds` : ''}`,
  cupLength: 'Matches',
  cupQuick: '1 game to 11',
  cupOneGame: '1 game to 21',
  cupFull: 'Best of 3 to 21',
  cupRivals: 'Rivals',
  cupMixed: 'Mixed',
  cupStart: 'Make the draw',
  cupEntrantsShort: (n: number) => `${n} in the draw`,
  leaveCup: 'Leave cup',
  leaveCupAsk: 'Leave this cup for good?',
  leaveCupYes: 'Leave',
  leaveCupNo: 'Stay',
  champion: 'Champion',
  bye: 'Bye',
  cupPlay: (round: string) => `Play the ${round.toLowerCase()}`,
  cupVs: (name: string) => `against ${name}`,
  cupOtherCourts: 'Matches on the other courts…',
  cupSkip: 'Skip to results',
  cupOut: 'You are out of the cup.',
  cupWatch: 'Watch it to the end',
  cupNew: 'New cup',
  cupYouWon: 'You won the cup!',
  cupChampionIs: (name: string) => `${name} won the cup.`,
  backToDraw: 'Back to the draw',
  oneMatch: 'Match',
  otherTeam: 'Other team',
  openPlace: 'Open place',
  startCup: 'Start the cup',
  startAllCup: 'Starts the cup for everyone here. The computer fills the rest of the draw.',
  cupStartsIn: (round: string, s: number) => `Your ${round.toLowerCase()} starts in ${s}…`,
  cupWaiting: 'Waiting for the matches before yours…',
  cupOutOnline: 'You are out. The cup goes on.',
  cupSpectating: 'This cup started before you came in. You play in the next one.',
  backToRoom2: 'Back to the room',

  // Room
  room: 'Room',
  yourTeam: 'Your team',
  rivals: 'Rivals',
  youTag: 'You',
  cpuTag: 'CPU',
  yourName: 'Your name',
  namePlaceholder: 'Player',
  yourCharacter: 'Your character',
  look: 'Look',
  start: 'Start',
  backToMenu: 'Menu',
  home: 'Home',
  backToRoom: 'Back to room',
  roomNote: 'Friends join with this code, or with the invite link.',
  roomOffline: 'Offline: only you can play in this room. Friends can join when the server can be reached.',
  roomConnecting: 'Connecting to the server…',
  copyInvite: 'Copy invite link',
  copied: 'Link copied',
  playerTag: 'Player',
  sitHere: 'Sit here',
  matchOn: 'A match is on. You join the next one.',
  startAll: 'Starts the match for everyone in the room.',
  matchSettings: 'Match',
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
  timingRing: 'Timing ring',
  /** On the timing ring when the shuttle is high enough to smash. */
  smashChance: 'Smash!',
  fullscreen: 'Fullscreen',
  exitFullscreen: 'Exit fullscreen',
  install: 'Install as app',
  iosInstall: 'For full screen on iPhone: tap Share, then Add to Home Screen.',
  zoom: 'Zoom',
  zoomHint: 'Scroll or pinch the court to zoom; close up, the camera follows you.',
  restart: 'Restart match',
  quit: 'Leave match',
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
  autoServe: (s: number) => `Serving by itself in ${s}…`,
  serveHintTouch: `Tap ${kbd('SMASH')} to serve high, ${kbd('DROP')} to serve short`,

  // Score and rally
  you: 'You',
  cpu: 'CPU',
  rivalsWord: 'Rivals',
  rally: 'Rally',
  best: (n: number) => `Best ${n}`,
  deuce: 'Deuce',
  gamePoint: 'Game point!',
  cpuGamePoint: (them: string) => `${them} game point`,
  matchPoint: 'Match point!',
  cpuMatchPoint: (them: string) => `${them} match point`,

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
  cpuPoint: (them: string) => `${them.toUpperCase()} POINT`,
  yourPoint: 'Your point',
  cpusPoint: (them: string) => (them === 'CPU' ? "CPU's point" : `${them}’ point`),
  faultSub: 'Serve landed outside the box',
  game: 'GAME!',
  gameSub: (youWon: boolean, score: string, them: string) => `${youWon ? 'You take' : them === 'CPU' ? 'CPU takes' : `${them} take`} the game · ${score}`,

  // End of match
  win: 'YOU WIN!',
  lose: 'You lost…',
  playAgain: 'Play again',
  stats: (s: { longest: number; perfect: number; smashes: number; winners: number }) =>
    `Longest rally <b>${s.longest}</b> · Perfect hits <b>${s.perfect}</b> · Smashes <b>${s.smashes}</b> · Winners <b>${s.winners}</b>`,
  menu: 'Menu',

  // Tutorial (first rally). `touch` picks button names over keys.
  howToPlay: 'How to play',
  skip: 'Skip',
  keepPractising: 'Keep practising',
  tutorial: {
    move: {
      title: 'Move',
      text: (touch: boolean) =>
        touch ? 'Drag the joystick to move. Push it all the way to run.' : `Move with ${kbd(KEYS.move)} or the arrow keys. Hold ${kbd(KEYS.run)} to run.`,
    },
    serve: {
      title: 'Serve',
      text: (touch: boolean) =>
        touch ? `Tap ${kbd('SMASH')} for a high, deep serve or ${kbd('DROP')} for a short one.` : `${kbd(KEYS.smash)} serves high and deep, ${kbd(KEYS.drop)} serves short.`,
    },
    return: {
      title: 'Hit it back',
      text: (touch: boolean) =>
        `Get to the shuttle, then press ${touch ? `${kbd('SMASH')} or ${kbd('DROP')}` : `${kbd(KEYS.smash)} or ${kbd(KEYS.drop)}`} as the ring closes in: a beat before it reaches you.`,
      progress: (n: number, of: number) => `Returns ${n}/${of}`,
    },
    perfect: {
      title: 'Go for PERFECT',
      text: (touch: boolean) =>
        `Stand where the ring turns green, then hit right as it closes, with ${touch ? `${kbd('SMASH')} or ${kbd('DROP')}` : `${kbd(KEYS.smash)} or ${kbd(KEYS.drop)}`}. PERFECT shots fly faster and truer.`,
    },
    shots: {
      title: 'Smash and drop',
      text: (touch: boolean) =>
        touch
          ? `When the ring says Smash!, ${kbd('SMASH')} jumps into a smash. ${kbd('DROP')} plays it soft, or tight over the net up close. Steer left or right while hitting to aim.`
          : `When the ring says Smash!, ${kbd(KEYS.smash)} jumps into a smash. ${kbd(KEYS.drop)} plays it soft, or tight over the net up close. Hold left or right while hitting to aim.`,
    },
    done: {
      title: "You're ready!",
      text: () => 'That is all there is to it. Take on the computer, or keep rallying here.',
    },
    tips: {
      whiff: 'Missed it. Press as the ring closes, not when the shuttle arrives.',
      lost: 'It got past you. Head for the marker on the floor, where it will land.',
      nice: 'Nice one!',
    },
    play: (practice: boolean) => (practice ? 'Start practice' : 'Play the match'),
  },
};
