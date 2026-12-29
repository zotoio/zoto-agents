---
name: engine-3d-threejs
description: Build 3D browser games and interactive worlds with Three.js (0.188+), Vite (8.4+), TypeScript, and procedural 3D foliage via EZ-Tree (@dgreenheck/ez-tree 1.1+). Covers starter scaffolding, fixed-timestep game architecture, silent Three.js traps (SRGBColorSpace, physical light decay, shadow frustums, SkeletonUtils.clone, WebGPURenderer fallback), procedural tree LODs and wind animation, PBR lookdev, and the 10-category visual scorecard. Use for any 3D browser game, world, environment, or Three.js lookdev task.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.5.0"
  repos: mrdoob/three.js, dgreenheck/ez-tree, majidmanzarpour/threejs-game-skills
---

# 3D Browser Worlds: Three.js + EZ-Tree

Use **Three.js** (`three@^0.188.0`, `@types/three@^0.188.0`), **Vite** (`vite@^8.4.5`), **TypeScript**, and **`@dgreenheck/ez-tree`** (`@^1.1.0`) for 3D browser worlds. Always install via `pnpm` and bind the dev server to `127.0.0.1`.

## 1. Scaffold a Clean Project

```bash
node <this-skill-dir>/scripts/scaffold_game.mjs ./my-3d-game
cd my-3d-game
pnpm install
pnpm run dev
```

**Two options**
- `--greybox` overlays a **structural technical reference harness** (rules, settings, visuals in separate files, bots, and test hooks). Use it for new browser games, and **immediately replace the placeholder rules in `src/game/sim.ts` with the user's own quick-win core loop** (one verb, one goal, one feedback moment) — never pitch or ship the bundled placeholder as a starter game idea (see `greybox-and-feel`).
- `--three 0.187` picks an older three.js. Some libraries do not accept 0.188 yet: `postprocessing`, `weedsjs` and `procedural-terrains`. `game-director/scripts/check_stack.mjs` prints the right version for your picks.

The scaffold uses `vite@^8.4.5` (patched against `GHSA-p4f5-76q4-ffq7`), binds `127.0.0.1`, wires a clamped fixed-timestep loop, seeded PRNG, clean GPU disposal, resize handling, a deterministic `window.__GAME_TEST_HOOKS__` surface for `package-and-ship/scripts/inspect_canvas.mjs`, and **adaptive quality by default** (`src/quality/`, mirroring `@demos/quality`).

## 2. Architecture & Update Order

Keep clear ownership boundaries (`src/core/`, `src/game/`, `src/entities/`, `src/systems/`, `src/utils/`):
1. Poll input intents (keyboard, pointer, touch).
2. Advance fixed-timestep simulation (`fixedDt = 1 / 60`, clamped frame delta `Math.min(dt, 0.1)`).
3. Step physics (`physics-and-destruction`), AI (`game-ai-yuka`), and gameplay rules.
4. Sync render meshes, update animations (`characters-and-animation`), `EZ-Tree` wind, and `three.quarks` (`vfx-and-particles`).
5. Update camera rig, HUD, and audio events (`audio-and-music`), then render.
6. Route all gameplay randomness through the seeded PRNG (`src/utils/random.ts`) so captures and replays stay reproducible.

## 3. Silent-Failure Three.js Traps

Check `node_modules/three/src` and `node_modules/three/examples/jsm` when unsure of an API on the installed release. Avoid these silent bugs:

- **Color space:** Manually created or loaded color textures default to `THREE.NoColorSpace`; set `texture.colorSpace = THREE.SRGBColorSpace` on albedo/UI/sky maps (never on normal/roughness/metalness/AO maps). `GLTFLoader` tags its own albedo maps.
- **Physical light decay:** Point and spot lights use inverse-square falloff (`decay = 2`). Calibrate intensities and enable `renderer.toneMapping = THREE.ACESFilmicToneMapping` + an environment map (`PMREMGenerator` + `RoomEnvironment` or HDRI) so PBR metals do not render black.
- **Shadow camera frustum:** `DirectionalLight` shadow cameras default to `±5` world units. Fit `left/right/top/bottom/near/far` to the active play area (or track the player), and tune `shadow.bias` / `shadow.normalBias` to avoid peter-panning or shadow acne.
- **Cloning rigged GLBs:** `mesh.clone()` breaks skeleton bindings; always use `SkeletonUtils.clone(gltf.scene)` from `three/addons/utils/SkeletonUtils.js`.
- **WebGPU fallback:** `WebGPURenderer` (`three/webgpu`) silently falls back to WebGL2 when no WebGPU adapter is available. Check `renderer.backend.isWebGPUBackend` before assuming WebGPU-only TSL features are active.
- **Memory leaks on restart:** Traverse removed objects and call `.geometry.dispose()`, `.material.dispose()`, and texture `.dispose()` via a shared disposal helper.
- **Capture determinism:** When adding a capture mode (`?capture=1`), stop `setAnimationLoop` and expose a fixed `1/30` or `1/60` step hook so headless screenshot sequences never stutter.

## 4. Procedural 3D Trees & Forests (`@dgreenheck/ez-tree`)

Read `references/ez-tree-and-pbr.md` for full presets, LODs, and instancing recipes.

```ts
import { Tree } from "@dgreenheck/ez-tree";

const tree = new Tree();
tree.loadPreset("Ash Medium");
tree.options.seed = 42;
tree.generateLODs(); // automatic THREE.LOD switching at 100 and 250 units
scene.add(tree);

// In animation loop:
tree.update(elapsedSeconds); // wind sway shared across all LOD levels
```

For large forests (50+ trees), call `tree.createGeometry(detail)` once per tree archetype to get raw `{ branches, leaves }` `BufferGeometry` pairs and render them with `THREE.InstancedMesh` to keep draw calls low.

EZ-Tree changes built-in materials with `onBeforeCompile`, so use it with `WebGLRenderer`. For sky, water, grass, terrain, reflections and post-processing, load `worlds-and-atmosphere`.

## 5. Adaptive Quality (Mandatory Default)

Every scaffold includes `src/quality/` — a vendored mirror of **`@demos/quality`** (`zotoio/D20-games` `packages/quality`). Keep that API (`probeQualityPreset`, `ResolutionGovernor`, `DEFAULT_BUDGETS`, `targetFps`, `fpsPolicy`, `loadQualityOverride`, Auto/Mobile/Low/Medium/High/Ultra). Auto picks a starting preset from GPU tier (WebGL/WebGPU), cores, `deviceMemory`, screen × DPR, touch, and battery/power-saving. Mobile and low-power default to `fpsPolicy: "quality-first"`: the governor lowers the fps target first (60, 40, then 30 on refresh divisors, with steady frame pacing) and degrades visual quality only as a last resort. Desktop and capable hardware keep Ultra 60 (`fps-first`) and may then step DPR, post-FX, particles, shadows, draw distance, and LOD. Persist the settled Auto level per device. The manual override always wins. First-person hands and held objects stay at **LOD0**. Full contract: `game-director/references/adaptive-quality.md`.

## 6. Hero-Quality First-Person Viewmodels (Mandatory Gate)

> **All hands or objects held by users must be super high quality.**

Whenever a 3D game renders first-person hands, tools, weapons, or held objects:
- **Sculpted hands & hero PBR:** articulated fingers/palms/wrists (never box/capsule mitts) with calibrated albedo (`SRGBColorSpace`), normal, roughness, metallic, and AO maps (`NoColorSpace`) lit by an environment map + `ACESFilmicToneMapping`.
- **Separate viewmodel layer:** render viewmodels in their own scene/layer/pass with a **dedicated near plane** (e.g. `0.01–0.05` independent from world camera near plane) and **dedicated FOV**, clearing the depth buffer before the viewmodel pass (or isolating depth) so hands/weapons never clip into world walls or Z-fight.
- **Polished idle / move / action animations:** layered breathing idle, walk/sprint bob, look-sway lag, equip, recoil/use, reload/interact, and crisp follow-through (`characters-and-animation`).
- **Aspect-aware placement on mobile:** dynamically adjust viewmodel FOV, horizontal/vertical anchor offset, and scale for portrait (`390x844`) and narrow viewports so held objects never clip awkwardly or obstruct center sightlines/touch HUD.

## 7. Premium Lookdev & Visual Scorecard

When the user requests a polished, showcase, or release-ready 3D game (or passes any build mode's final visual gate), evaluate captures against `references/visual-scorecard.md` (10 categories, 0–3 scale: no category below `2`, average `>= 2.3`), including hero viewmodel close-ups and wall-hug clipping checks when first-person hands/objects exist. Pair with `vfx-and-particles` for `three.quarks` bursts/trails and `package-and-ship` for canvas pixel metrics.
