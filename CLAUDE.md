# Rooftop Badminton

Read `docs/PLAN.md` before starting work: it holds the stack, gameplay design, milestones (with checkboxes) and the decision log. Visual references are in `docs/reference/`.

- When a milestone is finished, tick it in `docs/PLAN.md`.
- When a decision changes, add a row to the decision log there instead of only mentioning it in chat.
- The references come from an existing pickleball game: borrow the mood only. Characters, HUD, scoreboard, city layout and names must be original.
- Keep `src/game/` free of Three.js imports so game logic stays testable and reusable on a server.
