# Rooftop Badminton

A casual 3D badminton game for the browser, played on a city rooftop at golden hour.

The full plan, stack, milestones and decision log are in [`docs/PLAN.md`](docs/PLAN.md); visual references are in [`docs/reference/`](docs/reference/).

## Run

Needs Node 20+ and, to rebuild the 3D assets, Blender 4.2+ on the `PATH`.

```bash
npm install
npm run dev          # http://localhost:5190; ?debug orbit camera, ?demo computer vs computer, ?low lighter effects
npm test             # game logic tests (Vitest)
npm run assets:rooftop      # rebuild and bake the rooftop into public/assets/rooftop/ (a few minutes; add -- --fast for a quick preview bake)
npm run assets:characters   # rebuild public/assets/characters/protagonist.glb from assets-src/
npm run assets:skins        # repaint the outfits in shared/characters.json into public/assets/characters/skins/
npm run deploy              # build and deploy to Cloudflare (static assets, see wrangler.jsonc)
```

Controls: `WASD` or arrow keys to move, `Shift` to run, `F` to smash (a clear when the shuttle is too low to smash) and `Space` for a drop (a net shot close to the net). `J`/`K` and `Z`/`X` work too. Serve high with `F`, short with `Space`. The first time you press Play or Practice a short tutorial runs over practice rallies (move, serve, hit back, PERFECT, smash and drop), with a timing ring that closes in on the spot to hit and shows the key; Skip leaves it, and How to play in the menu runs it again. The hamburger menu (top right) holds the Sound, Music and High graphics switches and the camera zoom, and during a match pauses it with Resume, Restart and Leave match; `Esc` opens it. Zoom also works with the mouse wheel, a pinch, or the `-` / `=` keys; `M` mutes. On touch screens a joystick sits in the bottom-left corner (it jumps to your thumb on the left half; push far to run) with SMASH and DROP buttons on the right; `?touch=1` shows them on a desktop. Graphics default to Low on touch devices, and the render resolution drops by itself when frames run slow (`?noadapt` fixes it). An FPS read-out sits under the menu button (Show FPS switch). The menu also has Fullscreen, Install as app where the browser offers it, and Vibration on phones that can buzz. All audio is synthesized in code (`src/audio/`), so there are no sound files. Press a beat before the shuttle reaches you; hold left or right while hitting to aim down a line. The home screen plays a computer-only doubles match behind its panel under a drifting camera. Its panel also has a box for a friend's room code (and `?room=CODE` links fill it in); joining someone else's room needs online play, which is next. It picks Singles, Doubles 2v2 (you and a computer partner against two computer players, BWF doubles serving order; a yellow ring marks you) or Practice. Singles and Doubles open a room page: the picked characters line up on court facing you, with a 4-letter room code (for online play later), the seats with a level for every computer seat, points and games, your name and your character (picked from portraits); after a match you are back in the room. Practice is endless rallies with a practice partner. `Enter` starts or replays. `?demo` lets the computer play both sides. Every character is one entry in a single list (27 in all): the Chef Intern crew (KayKit Knight, Barbarian, Mage, Rogue, Icy and the animal heads, in badminton kit), ten Kenney players in sporty kits with chibi proportions, and the four original Kenney skins.

## Layout

- `shared/court.json` — sizes and colours, read by both the game and the Blender scripts
- `src/game/` — pure game logic, no Three.js (tested)
- `src/render/` — scene, sky, broadcast camera, players, shuttle, asset loading
- `src/ui/` — HTML HUD
- `src/input/` — keyboard
- `blender/` — Python scripts that build and export the 3D assets
- `assets-src/` — source art as downloaded (Kenney Animated Characters Protagonists, CC0)
- `.claude/skills/` — Blender skills from [arjun988/blender-skills](https://github.com/arjun988/blender-skills) (MIT, see `LICENSE-blender-skills`)

## Credits

- Characters: [Animated Characters Protagonists](https://kenney.nl/assets/animated-characters-protagonists) by Kenney, CC0.
