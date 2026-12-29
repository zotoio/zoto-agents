---
name: procedural-levels
description: Generate tile-based levels, dungeons, mazes, caves and city layouts from a seed, with a check that the exit can always be reached. Includes a small dependency-free tile solver for Node and the browser, plus guidance on when to use mxgmn's WaveFunctionCollapse for layouts learned from an example picture. Use for roguelikes, random dungeons, endless levels, generated maps, or when generated levels are sometimes impossible to finish.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.4.0"
  repos: mxgmn/WaveFunctionCollapse
---

# Generated Levels That Can Be Finished

## 1. Pick the Simplest Method

| The game needs | Use |
| --- | --- |
| Rows, waves or lanes (reference pattern) | a seeded loop in the rules file (see the `--greybox` structural fixture as a reference case study only) |
| Rooms, corridors, caves, streets from tiles | the bundled solver below |
| A layout or texture that imitates a picture you drew | [WaveFunctionCollapse](https://github.com/mxgmn/WaveFunctionCollapse) |
| A few memorable levels | hand-made maps in Tiled (`engine-2d-phaser`) |

## 2. The Bundled Solver

Describe tiles by what is on each edge. Two tiles can touch when their shared edge has the same label. The solver fills the grid, then walks it from start to exit and rejects any level where most walkable tiles are cut off.

```bash
node <this-skill-dir>/scripts/generate_level.mjs <this-skill-dir>/assets/example-tiles.json --width 24 --height 10 --seed 7 --preview
```

Copy `assets/tile-solver.mjs` into the game to use it at run time. It has no dependencies and works in the browser:

```js
import { generateLevel } from "./tile-solver.mjs";
const level = generateLevel(tileset, { width: 24, height: 10, seed: 7 });
// level.start, level.exit, level.walkLength, level.cells[y * level.width + x] = { name, turn }
```

- `sockets` lists edge labels in the order north, east, south, west. `turns` is how many quarter turns are allowed: 1, 2 or 4.
- `open` lists labels a player can walk through. `edge` is the label every outer border must have.
- `weight` makes a tile more or less common. More junctions give more loops; more dead ends give more secrets.
- The same seed always gives the same level. Show the seed on the results screen so players can share it.
- If no playable level is found it throws and says whether tiles clashed or areas were cut off. Do not catch this and use a broken level.

## 3. Make It a Level, Not Noise

- **Use generation for layout and your own rules for pacing.** Place enemies and rewards by distance from the start, with a safe area first and a rest after each hard part.
- **Reaching the exit is not enough.** Keys must be reachable before their doors, and every jump must fit the player. Check both with the same flood fill.
- **Test many seeds.** Run the bots from `greybox-and-feel` over at least 40 seeds.
- **Hand-make the first level.** It teaches the game.

## 4. WaveFunctionCollapse Notes

- The code is MIT, but **many of its sample pictures come from commercial games. Draw your own samples.**
- It needs the .NET 10 SDK and runs from the command line. Generate during development and ship the result, not the tool.
- **It reads `samples.xml` and `samples/` from the current folder, and first deletes the files in `output/` there.** Run it in an empty folder of its own.
- With a fixed `seed`, its ten retries repeat the same failure. Raise `screenshots` to try more seeds.
- Its image library has known advisories (ImageSharp 3.1.12), so give it only pictures you made.
- It does not check that a level can be finished. Do that yourself before using its output.
