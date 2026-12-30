# Bundled Tile Solver

Use when: generating rooms, corridors, caves or streets from a seed, or checking that the exit can be reached.

Describe tiles by what is on each edge. Two tiles can touch when their shared edge has the same label. The solver fills the grid, then walks it from start to exit and rejects any level where most walkable tiles are cut off. It is in `assets/tile-solver.mjs`; `assets/example-tiles.json` is a **reference case study / technical fixture only**, so write tiles for the user's own game.

## Use it in the game

Copy `assets/tile-solver.mjs` into the game to use it at run time. It has no dependencies and works in the browser:

```js
import { generateLevel } from "./tile-solver.mjs";
const level = generateLevel(tileset, { width: 24, height: 10, seed: 7 });
// level.start, level.exit, level.walkLength, level.cells[y * level.width + x] = { name, turn }
```

## Tileset fields

- `sockets` lists edge labels in the order north, east, south, west. `turns` is how many quarter turns are allowed: 1, 2 or 4.
- `open` lists labels a player can walk through. `edge` is the label every outer border must have.
- `weight` makes a tile more or less common. More junctions give more loops; more dead ends give more secrets.

## Seeds and failures

- The same seed always gives the same level. Show the seed on the results screen so players can share it.
- If no playable level is found it throws and says whether tiles clashed or areas were cut off. Do not catch this and use a broken level.

## Script

```bash
node <this-skill-dir>/scripts/generate_level.mjs <this-skill-dir>/assets/example-tiles.json --width 24 --height 10 --seed 7 --preview
```

Run with `--help` for options and exit codes.
