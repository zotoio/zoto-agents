# Scaffolding a Three.js Project

Use when: starting a new 3D browser game or world, or a chosen library needs an older Three.js.

## Stack

Use **Three.js** (`three@^0.188.0`, `@types/three@^0.188.0`), **Vite** (`vite@^8.4.5`), **TypeScript**, and **`@dgreenheck/ez-tree`** (`@^1.1.0`) for 3D browser worlds. Always install via `pnpm` and bind the dev server to `127.0.0.1`.

## Script

```bash
node <this-skill-dir>/scripts/scaffold_game.mjs <target-dir> [--greybox] [--three <0.minor>] [--force]
```

Run `node <this-skill-dir>/scripts/scaffold_game.mjs --help` to print the usage line (it goes to stderr with exit code 2). Exit codes: `0` scaffolded, `1` template missing or target not empty, `2` bad usage.

```bash
node <this-skill-dir>/scripts/scaffold_game.mjs ./my-3d-game
cd my-3d-game
pnpm install
pnpm run dev
```

## Options

- `--greybox` overlays a **structural technical reference harness** (rules, settings, visuals in separate files, bots, and test hooks). Use it for new browser games, and **immediately replace the placeholder rules in `src/game/sim.ts` with the user's own quick-win core loop** (one verb, one goal, one feedback moment) — never pitch or ship the bundled placeholder as a starter game idea (see `greybox-and-feel`).
- `--three 0.187` picks an older three.js. Some libraries do not accept 0.188 yet: `postprocessing`, `weedsjs` and `procedural-terrains`. `game-director/scripts/check_stack.mjs` prints the right version for your picks.
- `--force` overwrites matching files in a non-empty target directory.

## What the Scaffold Includes

The scaffold uses `vite@^8.4.5` (patched against `GHSA-p4f5-76q4-ffq7`), binds `127.0.0.1`, wires a clamped fixed-timestep loop, seeded PRNG, clean GPU disposal, resize handling, a deterministic `window.__GAME_TEST_HOOKS__` surface for `package-and-ship/scripts/inspect_canvas.mjs`, and **adaptive quality by default** (`src/quality/`, mirroring `@demos/quality`, wired through `createAdaptiveQuality`).
