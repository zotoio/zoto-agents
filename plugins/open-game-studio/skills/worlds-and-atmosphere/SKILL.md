---
name: worlds-and-atmosphere
description: Light a finished grey-box Three.js game and turn it into a place, using sky and haze (three-geospatial), bloom and tone mapping (postprocessing), real reflections, oceans (Ultra Water), grass and plants (WeedsJS), and large terrain (procedural-terrains). Covers which three.js versions and renderers each library needs, which cannot be combined, and frame budgets for desktop and phone. Use for lighting, sky, time of day, water, grass, terrain, biomes, reflections or post-processing in a 3D browser game.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.5.0"
  repos: IanCadle/Ultra-Water, maxliebscher/WeedsJS, ZyFou/ProceduralTerrains, takram-design-engineering/three-geospatial, pmndrs/postprocessing
---

# Light, Then World

Stages 5 and 6 of the eight stages in `game-director`. Start only after the user has said the grey version is fun and feels right.

## 1. Light the Boxes First (Stage 5)

Good light on grey boxes already looks like a game. Bad light ruins expensive models. Leave textures off.

- **One sun, one sky, one colour plan.** Sun 10 to 25 degrees above the horizon for long shadows that show depth. Warm light with cooler shadows, or the reverse.
- **Fog in the colour of the sky at the horizon**, so distant shapes separate and the world has no visible edge.
- **Danger and reward keep their colours** from the grey box, and stay the strongest contrast on screen.
- **Squint test:** shrink a screenshot to 160 pixels wide. If you cannot find the player, the danger and the way forward, fix the light before adding anything.
- **Reflections:** metal and wet surfaces look black or plastic without surroundings to reflect. Bake the scene into an environment map once per level (see `references/sky-and-post.md`). Save true mirrors for one flat surface, because a mirror draws the scene twice.
- **Bloom** only for things that glow: threshold 1, with glowing materials brighter than 1.

**Stop and show the user before stage 6.** Changing the mood now takes minutes; after the world is built it means redoing materials.

## 2. Build the World (Stage 6)

Replace boxes with real shapes, keeping the collision sizes from the rules. Then add **one** of water, grass or terrain, whichever the game is about. Add a second only if the frame time allows it.

| Library | Use it for | Skip it when | three.js | Renderer |
| --- | --- | --- | --- | --- |
| `postprocessing` 6.39 | bloom, anti-aliasing, tone mapping | using WebGPU | 0.168 to 0.187 | WebGL |
| `@takram/three-atmosphere` 0.19 | realistic sky, haze, time of day | the look is stylised | 0.170 or later | WebGL |
| `weedsjs` 0.24 | dense grass, crops, plants | grass would hide danger | 0.185 to 0.187 | both |
| `procedural-terrains` 2.1 | huge or endless land, small planets | the arena is flat | 0.185 only | WebGL |
| Ultra Water | a sea the game is about | you need a pond | 0.186 or later | WebGL |
| `@dgreenheck/ez-tree` 1.1 | trees (see `engine-3d-threejs`) | one tree must be a hero model | 0.167 or later | WebGL |

**The current three.js release (0.188) is too new for `postprocessing`, `weedsjs` and `procedural-terrains`.** Check the set you picked, then scaffold with the version it prints:

```bash
node <game-director-dir>/scripts/check_stack.mjs weedsjs postprocessing
node <engine-3d-threejs-dir>/scripts/scaffold_game.mjs ./my-game --greybox --three 0.187
```

**Do not combine**
- Ultra Water with `postprocessing`, `three-atmosphere` or `procedural-terrains`. Each brings its own final image step, so colours are corrected twice.
- Ultra Water with `procedural-terrains`: no three.js version suits both.
- `procedural-terrains` with scene lights on its ground: it uses its own sun and ignores yours. Match your sun to it.

Read `references/sky-and-post.md` for sky, haze, bloom and reflections, and `references/water-grass-terrain.md` for water, grass and terrain. The recipes there were type-checked, and the sky, post, reflection and grass ones were also run in a browser.

## 3. Budgets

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
