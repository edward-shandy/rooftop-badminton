# Rooftop Badminton

A casual 3D badminton game for the browser, played on a city rooftop at golden hour.

The full plan, stack, milestones and decision log are in [`docs/PLAN.md`](docs/PLAN.md); visual references are in [`docs/reference/`](docs/reference/).

## Run

Needs Node 20+ and, to rebuild the 3D assets, Blender 4.2+ on the `PATH`.

```bash
npm install
npm run dev          # http://localhost:5190 plus the room server (wrangler dev on :8790); ?debug orbit camera, ?demo computer vs computer, ?low lighter effects
npm run dev:client   # the game alone (rooms then stay offline, in one browser)
npm test             # game logic and netcode tests (Vitest)
npm run typecheck    # the game and the Worker
npm run assets:rooftop      # rebuild and bake the rooftop into public/assets/rooftop/ (a few minutes; add -- --fast for a quick preview bake)
npm run assets:characters   # rebuild public/assets/characters/protagonist.glb from assets-src/
npm run assets:skins        # repaint the outfits in shared/characters.json into public/assets/characters/skins/
npm run deploy              # build and deploy to Cloudflare: static assets plus the room Worker (see wrangler.jsonc)
```

Controls: `WASD` or arrow keys to move, `Shift` to run, `F` to smash (a clear when the shuttle is too low to smash) and `Space` for a drop (a net shot close to the net). `J`/`K` and `Z`/`X` work too. Serve high with `F`, short with `Space`. The first time you press Play or Practice a short tutorial runs over practice rallies (move, serve, hit back, PERFECT, smash and drop), with a timing ring that closes in on the spot to hit and shows the key; Skip leaves it, and How to play in the menu runs it again. The hamburger menu (top right) holds the Sound, Music and High graphics switches and the camera zoom, and during a match pauses it with Resume, Restart and Leave match; `Esc` opens it. Zoom also works with the mouse wheel, a pinch, or the `-` / `=` keys; `M` mutes. On touch screens a joystick sits in the bottom-left corner (it jumps to your thumb on the left half; push far to run) with SMASH and DROP buttons on the right; `?touch=1` shows them on a desktop. Graphics default to Low on touch devices, and the render resolution drops by itself when frames run slow (`?noadapt` fixes it). An FPS read-out sits under the menu button (Show FPS switch). The tutorial's timing ring also shows in every match and practice (online, each player sees their own ring for their own player); it shows when to hit, not which key (both hit there), and says Smash! when the shuttle is high enough for one. The Timing ring switch in the menu turns it off. The menu also has Fullscreen, Install as app where the browser offers it, and Vibration on phones that can buzz. All audio is synthesized in code (`src/audio/`), so there are no sound files. Press a beat before the shuttle reaches you; hold left or right while hitting to aim down a line. The home screen plays a computer-only doubles match behind its panel under a drifting camera. Its panel also has a box for a friend's room code (`?room=CODE` invite links fill it in and join); a wrong or unknown code gets a clear message. It picks Singles, Doubles 2v2 (you and a computer partner against two computer players, BWF doubles serving order; a yellow ring marks you) or Practice. Singles and Doubles open a room page: the picked characters line up on court facing you, with a 4-letter room code and a Copy invite link button, the seats with a level for every computer seat, points and games, your name and your character (picked from portraits); after a match you are back in the room. Rooms are online: friends join with the code and take free seats (Sit here moves you to any computer seat), every empty seat is played by the computer, and anyone can press Start. With friends in the room the server runs the match; alone it runs in your browser with no lag. In an online match everyone sees the court from behind their own team, the FPS read-out adds the ping, a reload goes straight back into the room, and a player who drops has 10 seconds to come back before the computer takes their seat, and a server who has not served after 8 seconds serves on their own (with a countdown). `?lag=200` adds about that much round trip to every message, to try online play on a slow network. Cup (on the home screen) is a knockout cup against the computer: singles with 2 to 16 players or doubles with 2 to 12 teams, a BWF-style draw (seeds 1 and 2 at the top and bottom, byes for the strongest, seeds 3–4 and 5–8 drawn into the other sections), matches of 1 game to 11, 1 game to 21 or best of 3, and rivals of mixed or one level. The draw shows every entrant's portraits, seeds and scores; matches on the other courts are played by the real game simulation a slice per frame, their scores counting up live. Out of the cup you can watch it to the end. The cup is kept in the browser and picks up where you left it. With friends, the Cup page opens a lobby instead: share its code or invite link, everyone picks a name and character, pairs up into doubles teams (alone, the computer is your partner), and gets ready; the host sets the cup up and starts it once everyone is ready, the draw is made by lot at the start, and the computer fills the rest of the draw. The server runs the draw and several matches at once; each match with people in it starts after an 8-second countdown, or at once when everyone in it presses Ready. Those waiting watch the draw live, a reload goes straight back in, someone who joins mid-cup watches until the next one, and after the cup everyone is back in the lobby for another. In a match the scoreboard shows each side's character portraits (two in doubles, yours ringed in yellow, your team always on the left). Practice is endless rallies with a practice partner. `Enter` starts or replays. `?demo` lets the computer play both sides. Every character is one entry in a single list (27 in all): the Chef Intern crew (KayKit Knight, Barbarian, Mage, Rogue, Icy and the animal heads, in badminton kit), ten Kenney players in sporty kits with chibi proportions, and the four original Kenney skins.

## Layout

- `shared/court.json` — sizes and colours, read by both the game and the Blender scripts
- `src/game/` — pure game logic, no Three.js (tested)
- `src/render/` — scene, sky, broadcast camera, players, shuttle, asset loading
- `src/ui/` — HTML HUD
- `src/input/` — keyboard
- `src/net/` — online play: the message protocol, the server's runner (a room's match or cup, several matches at once) and match host, and the browser's prediction (pure, tested)
- `src/server/` — the Cloudflare Worker and the room Durable Object (one per room code)
- `blender/` — Python scripts that build and export the 3D assets
- `assets-src/` — source art as downloaded (Kenney Animated Characters Protagonists, CC0)
- `.claude/skills/` — Blender skills from [arjun988/blender-skills](https://github.com/arjun988/blender-skills) (MIT, see `LICENSE-blender-skills`)

## Credits

- Characters: [Animated Characters Protagonists](https://kenney.nl/assets/animated-characters-protagonists) by Kenney, CC0.
