# Compatibility Matrix and Frame Budgets

Use when: picking world libraries, a three.js version or renderer, or setting desktop and phone frame budgets.

## Version and Renderer Matrix

Replace boxes with real shapes, keeping the collision sizes from the rules. Then add **one** of water, grass or terrain, whichever the game is about. Add a second only if the frame time allows it.

| Library | Use it for | Skip it when | three.js | Renderer |
| --- | --- | --- | --- | --- |
| `postprocessing` 6.39 | bloom, anti-aliasing, tone mapping | using WebGPU | 0.168 to 0.187 | WebGL |
| `@takram/three-atmosphere` 0.19 | realistic sky, haze, time of day | the look is stylised | 0.170 or later | WebGL |
| `weedsjs` 0.24 | dense grass, crops, plants | grass would hide danger | 0.185 to 0.187 | both |
| `procedural-terrains` 2.1 | huge or endless land, small planets | the arena is flat | 0.185 only | WebGL |
| Ultra Water | a sea the game is about | you need a pond | 0.186 or later | WebGL |
| `@dgreenheck/ez-tree` 1.1 | trees (see `engine-3d-threejs`) | one tree must be a hero model | 0.167 or later | WebGL |

**The current three.js release (0.188) is too new for `postprocessing`, `weedsjs` and `procedural-terrains`.** Check the set you picked, then scaffold with the version it prints.

## Do Not Combine

- Ultra Water with `postprocessing`, `three-atmosphere` or `procedural-terrains`. Each brings its own final image step, so colours are corrected twice.
- Ultra Water with `procedural-terrains`: no three.js version suits both.
- `procedural-terrains` with scene lights on its ground: it uses its own sun and ignores yours. Match your sun to it.

The recipes in the sky and water/grass/terrain references were type-checked, and the sky, post, reflection and grass ones were also run in a browser.

## Budgets

Aim for the first column. Treat the second as the point where you must cut something.

| | Desktop: aim / limit | Phone: aim / limit |
| --- | --- | --- |
| Draw calls | 120 / 300 | 60 / 120 |
| Triangles on screen | 300k / 1.5M | 100k / 300k |
| Shadow map | 2048 | 1024 |
| Pixel ratio | 2 | 1.5 |
| Full-screen effects | 3 | 1 |
| Download | 15 MB | 8 MB |

Volumetric clouds, dense grass and Ultra Water need a real GPU. Measure on the user's hardware with `package-and-ship/scripts/playtest_rounds.mjs`; frame times from a software renderer mean nothing.

On an RTX 4090 at 1920×1080, small test scenes drew about 2,700 frames per second with grass, 600 with clouds, and 360 to 400 with `procedural-terrains`. Use these to compare costs. A full game on an ordinary computer will be far slower.

If it is too slow on mobile or low-power hardware, let the adaptive-quality governor lower the fps target first (60 → 40 → 30 on refresh divisors) and cut pixel ratio, shadow size, grass distance, or effects only as a last resort. Desktop and capable hardware keep Ultra 60. Never cut what the player needs to see. First-person hands and held objects stay at LOD0. See `game-director/references/adaptive-quality.md`.

## Script

```bash
node <game-director-dir>/scripts/check_stack.mjs weedsjs postprocessing
node <engine-3d-threejs-dir>/scripts/scaffold_game.mjs ./my-game --greybox --three 0.187
```

`node <game-director-dir>/scripts/check_stack.mjs --list` shows the library ids.
