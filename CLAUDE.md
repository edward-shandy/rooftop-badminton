# Rooftop Badminton

Read `docs/PLAN.md` before starting work: it holds the stack, gameplay design, milestones (with checkboxes) and the decision log. Visual references are in `docs/reference/`.

- When a milestone is finished, tick it in `docs/PLAN.md`.
- When a decision changes, add a row to the decision log there instead of only mentioning it in chat.
- The references come from an existing pickleball game: borrow the mood only. Characters, HUD, scoreboard, city layout and names must be original.
- Keep `src/game/` free of Three.js imports so game logic stays testable and reusable on a server.

## Commands

- `npm run dev` — dev server on port 5190 (`?debug` adds an orbit camera, `?demo` lets the computer play both sides; `window.__rb.game` exposes the game, `.rally` and `.match` inside it)
- `npm test` / `npm run typecheck` / `npm run build`
- `npm run deploy` — builds and deploys to Cloudflare as static assets (`wrangler.jsonc` serves `dist/`). Keep that file: without it `wrangler deploy` tries to auto-configure the project and fails on the Vite config.
- `npm run assets:rooftop` — builds the rooftop and city in Blender and bakes the lighting (Cycles, a few minutes; `-- --fast` for a quick low-quality bake). Sizes and colours live in `shared/court.json`; edit them there, never in only one side. The Blender sun must match `SUN_DIRECTION` in `src/render/stage.ts`.
- `npm run assets:characters` — converts the Kenney character pack in `assets-src/` into `public/assets/characters/protagonist.glb` (retargets the clips onto the model's skeleton). Skins are separate PNGs swapped per player.
- `npm run assets:skins` — repaints the outfits listed in `shared/characters.json` (shirt, trousers, shoes, skin, hair) into `public/assets/characters/skins/`. Caps are built in code (`src/render/character.ts`).
- Blender skills in `.claude/skills/` assume Blender MCP; here Blender runs headless from scripts in `blender/`, so use the skills for guidance and apply them through those scripts.
