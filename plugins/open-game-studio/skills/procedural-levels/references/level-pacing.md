# Make It a Level, Not Noise

Use when: placing enemies, rewards, keys and doors in a generated layout, or generated levels feel flat or unfinishable.

- **Use generation for layout and your own rules for pacing.** Place enemies and rewards by distance from the start, with a safe area first and a rest after each hard part.
- **Reaching the exit is not enough.** Keys must be reachable before their doors, and every jump must fit the player. Check both with the same flood fill (`walkDistances` in `assets/tile-solver.mjs`).
- **Test many seeds.** Run the bots from `greybox-and-feel` over at least 40 seeds.
- **Hand-make the first level.** It teaches the game.
