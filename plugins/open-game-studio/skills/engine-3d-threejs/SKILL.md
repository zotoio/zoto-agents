---
name: engine-3d-threejs
description: "Build 3D browser games and worlds with Three.js (0.188+), Vite (8.4+), TypeScript and EZ-Tree (@dgreenheck/ez-tree 1.1+): starter scaffold, fixed-timestep architecture, silent Three.js traps, PBR lookdev, first-person viewmodels, adaptive quality and a 10-category visual scorecard. Use when the user asks for a 3D browser game, world or environment, procedural trees or forests, Three.js, WebGL or WebGPU help, black or washed-out materials, or a 3D lookdev pass."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.1"
  repos: mrdoob/three.js, dgreenheck/ez-tree, majidmanzarpour/threejs-game-skills
---

# 3D Browser Worlds: Three.js + EZ-Tree

Build 3D browser games and worlds with Three.js, Vite, TypeScript and EZ-Tree. Done means a playable, seeded, adaptive-quality scene that runs cleanly on desktop and mobile.

## Always-on rules
- Use `three@^0.188.0`, `@types/three@^0.188.0`, `vite@^8.4.5` (patched against `GHSA-p4f5-76q4-ffq7`), TypeScript and `@dgreenheck/ez-tree@^1.1.0`. Install with `pnpm` and bind the dev server to `127.0.0.1`.
- The `--greybox` rules (`src/game/sim.ts`) are a fixture. Replace them with the user's own quick-win loop; never pitch or ship them as a game idea (`greybox-and-feel`).
- Fixed timestep (`1 / 60`, frame delta clamped to `0.1`), and all gameplay randomness goes through the seeded PRNG.
- When unsure of an API, check the installed `node_modules/three/src` and `node_modules/three/examples/jsm`.
- **Mandatory default adaptive quality:** keep the starter's `src/quality/` (`createAdaptiveQuality`, `probeQualityPreset`, mirroring `@demos/quality`). Offer **Auto / Mobile / Low / Medium / High / Ultra**; the manual override always wins.
- Mobile and low-power default to `fpsPolicy: "quality-first"` (lower the fps target 60, 40, 30 before visual quality). Desktop and capable hardware keep Ultra 60.
- **Hero-Quality First-Person Viewmodels (mandatory gate):** all hands or held objects must be super high quality, in a **separate viewmodel layer** with its own near plane and FOV, and stay at LOD0.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| New 3D browser game or world | Scaffold with `--greybox` for a new game, then replace the rules. Pin an older line with `--three` if a library needs it | `references/scaffolding.md`; run `node scripts/scaffold_game.mjs --help` |
| Structure the loop or add a system | Input, fixed-step sim, physics and AI, mesh and animation sync, camera, HUD and audio, render | `references/architecture.md` |
| Black, washed-out or missing shadows; rigged clone, WebGPU, leak or capture bug | Check color space, light decay, shadow frustum, `SkeletonUtils.clone`, WebGPU fallback, disposal | `references/three-traps.md` |
| Trees, forests, PBR lighting, bloom or HDR | Load a preset, seed it, generate LODs; instance large forests; use `WebGLRenderer` with EZ-Tree. For sky, water, grass or terrain load `worlds-and-atmosphere` | `references/ez-tree-and-pbr.md` |
| Frame rate, mobile performance, quality settings | Wire and verify the shared contract in `src/quality/` | `../game-director/references/adaptive-quality.md` |
| First-person hands, weapons, tools or held objects | Sculpted hands, hero PBR, separate viewmodel layer, idle/move/action animation, aspect-aware mobile placement | `references/viewmodels.md`; gate in `../game-director/references/production-gates.md` |
| Polished, showcase or release-ready look, or a final visual gate | Score desktop and mobile captures. Pair with `vfx-and-particles` (`three.quarks`) and `package-and-ship` (canvas metrics) | `references/visual-scorecard.md` |

## Done when
- `pnpm run dev` serves on `127.0.0.1` with zero console or page errors.
- Adaptive quality is wired in and the manual override works.
- First-person hands and objects, if any, pass close-up and wall-hug clipping checks.
- For polished or release builds, no scorecard category is below `2` and the average is `>= 2.3`.
