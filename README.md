# Rooftop Badminton

A casual 3D badminton game for the browser, played on a city rooftop at golden hour.

The full plan, stack, milestones and decision log are in [`docs/PLAN.md`](docs/PLAN.md); visual references are in [`docs/reference/`](docs/reference/).

## Run

Needs Node 20+ and, to rebuild the 3D assets, Blender 4.2+ on the `PATH`.

```bash
npm install
npm run dev          # http://localhost:5190, add ?debug for an orbit camera
npm test             # game logic tests (Vitest)
npm run assets:blockout   # rebuild public/assets/rooftop_blockout.glb with Blender, headless
```

Controls: `WASD` or arrow keys to move, `Shift` to run.

## Layout

- `shared/court.json` — sizes and colours, read by both the game and the Blender scripts
- `src/game/` — pure game logic, no Three.js (tested)
- `src/render/` — scene, sky, broadcast camera, asset loading
- `src/input/` — keyboard
- `blender/` — Python scripts that build and export the 3D assets
- `.claude/skills/` — Blender skills from [arjun988/blender-skills](https://github.com/arjun988/blender-skills) (MIT, see `LICENSE-blender-skills`)
