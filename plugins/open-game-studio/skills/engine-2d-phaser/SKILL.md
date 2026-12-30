---
name: engine-2d-phaser
description: "Build 2D browser and mobile games with Phaser 4 (v4.3+), Tiled tilemaps (v1.12+) and Pixelorama pixel-art spritesheets (v1.2+): Phaser 3 to 4 breaking changes, headless map and spritesheet export, adaptive quality and safe handling of untrusted files. Use when the user asks for a 2D web or mobile game, a platformer, top-down or pixel-art game, a tilemap workflow, Phaser help, or works with .tmx, .tmj, .tiled-project, .pxo or .kra files."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.0"
  repos: phaserjs/phaser, mapeditor/tiled, Orama-Interactive/Pixelorama
---

# 2D Games: Phaser 4 + Tiled + Pixelorama

Build 2D browser and mobile games with Phaser 4, Tiled level maps and Pixelorama spritesheets. Done means a playable game that scales on desktop and mobile with adaptive quality and safely sourced assets.

## Always-on rules
- Use `phaser@^4.3.0`, `vite@^8.4.5` and TypeScript with `pnpm`. Bind dev servers to `127.0.0.1`, not `0.0.0.0`.
- Do not write Phaser 3 code. When an API is uncertain, check `node_modules/phaser/skills/` or `node_modules/phaser/types/phaser.d.ts`.
- Guard WebGL-only features with `this.renderer.type === Phaser.WEBGL`.
- **Adaptive Quality is a mandatory default:** keep the `@demos/quality` API with **Auto / Mobile / Low / Medium / High / Ultra** (manual override wins). See `../game-director/references/adaptive-quality.md`.
- Stay with grey shapes in role colours until the fun check in `greybox-and-feel` passes.
- Never open untrusted `.pxo` / `.kra` files in Pixelorama or install unreviewed extensions: they can run arbitrary GDScript.
- Never enable Tiled project extensions on a third-party `.tiled-project` without auditing every script (the scripting API is unsandboxed).
- Prefer Pixelorama's `--headless` CLI over unreviewed third-party MCP wrappers (CVE-2026-147567).

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| New 2D web or mobile game | Scaffold Vite `vanilla-ts` with `pnpm`, add `phaser`, bind to loopback | `references/phaser-setup.md` |
| Write Phaser code, port from v3, or debug filters, sizing, listeners or touch | Use v4 APIs, size from `this.scale`, set `pixelArt`, clean up on `SHUTDOWN` | `references/phaser4-traps.md` |
| Pick 2D physics | Arcade Physics for AABB/circle games; Rapier 2D for polygons, joints, stacks or CCD | `references/phaser4-traps.md` |
| Frame rate, mobile performance, quality settings | Copy or import the quality module; drive scale, filters, particles and camera from the governor | `references/phaser-setup.md`; contract in `../game-director/references/adaptive-quality.md` |
| Tile maps or generated levels | Export Tiled JSON, load it, set `collides` tiles; map solver grids to tile numbers (`procedural-levels`) | `references/tiled-pixelorama-pipeline.md` |
| Pixel-art animation or effects | Export PNG + JSON from `art-src/` with the headless CLI; `pixelfx` sheets via `vfx-and-particles` | `references/tiled-pixelorama-pipeline.md` |
| Third-party map or sprite files, extensions, MCP, or Tiled licensing | Check the security checklists and licence terms before opening or installing | `references/tiled-pixelorama-pipeline.md` |

## Done when
- The game runs on `127.0.0.1` with zero console errors and no Phaser 3 APIs.
- Layout follows `this.scale` on desktop and mobile, and restarting a scene leaves no duplicate listeners.
- Adaptive quality is wired in and the manual override works.
- Sources stay outside `public/`, and only exported PNG and JSON ship.
