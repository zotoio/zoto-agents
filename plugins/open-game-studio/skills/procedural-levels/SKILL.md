---
name: procedural-levels
description: "Generates seeded tile levels, dungeons, mazes, caves and city layouts with a check that the exit can be reached, using a dependency-free tile solver for Node and the browser, or mxgmn's WaveFunctionCollapse to imitate an example picture. Use when the user wants a roguelike, random dungeon, endless level, generated map or 'wave function collapse', or when generated levels are sometimes impossible to finish."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.0"
  repos: mxgmn/WaveFunctionCollapse
---

# Generated Levels That Can Be Finished

Picks the simplest way to build a game's levels and proves each one can be completed. It is done when the same seed gives the same playable level and many seeds pass.

## Always-on rules

- Never ship or fall back to a level that failed the reachability check.
- Matching edges alone do not make a level playable; flood fill every result, whatever generated it.
- Use the same seed for the same level, and show it on the results screen.
- Use generation for layout and your own rules for pacing.
- Draw your own WaveFunctionCollapse samples; many upstream sample pictures come from commercial games.
- `assets/example-tiles.json` is a **reference case study / technical fixture only**, never a starting game idea or a level to ship.

## Choose the method

| The game needs | Use |
| --- | --- |
| Rows, waves or lanes | a seeded loop in the rules file (the `--greybox` structural fixture is a reference case study only) |
| Rooms, corridors, caves, streets from tiles | the bundled solver |
| A layout or texture that imitates a picture you drew | WaveFunctionCollapse |
| A few memorable levels | hand-made maps in Tiled (`engine-2d-phaser`) |

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Seeded dungeon, maze, cave or city from tiles | Write tiles with edge labels; preview a seed; copy the solver into the game | `references/tile-solver.md`; run `node scripts/generate_level.mjs --help` |
| Check the exit can be reached; levels sometimes impossible | Flood fill from start; check keys before doors and every jump; never catch the failure and use the level | `references/tile-solver.md`, `references/level-pacing.md` |
| Imitate an example picture (WFC) | Draw samples; run in an empty folder; ship the output; check reachability yourself | `references/wave-function-collapse.md` |
| Levels feel like noise | Place by distance from start; safe area first, rest after hard parts; hand-make level one | `references/level-pacing.md` |
| Prove it across seeds | Run the `greybox-and-feel` bots over at least 40 seeds | `references/level-pacing.md` |

## Quick start

Preview one seed (replace the fixture path with the game's own tileset):

```bash
node <this-skill-dir>/scripts/generate_level.mjs <this-skill-dir>/assets/example-tiles.json --width 24 --height 10 --seed 7 --preview
```

Exit `0` means start and exit connect. Exit `1` means no playable level: fix the tiles rather than using the output.

## Done when

- The chosen method is the simplest one that fits.
- Start and exit are connected on every shipped level, and keys and jumps pass the same check.
- The same seed reproduces the same level.
- Bots pass on at least 40 seeds.
- The first level is hand-made.
- If WaveFunctionCollapse was used, the game ships its output, not the tool.
