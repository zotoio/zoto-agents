---
name: engine-2d-phaser
description: Build 2D browser and mobile games with Phaser 4 (v4.3+), Tiled tilemaps (v1.12+), and Pixelorama pixel-art spritesheets (v1.2+). Covers Phaser 4 breaking changes vs Phaser 3 (filters instead of preFX/postFX, Phaser.Math.TAU, Vector2, WebGL guards, SHUTDOWN listener cleanup), headless Tiled JSON map export, Pixelorama CLI spritesheet export, and security guardrails for untrusted map/sprite files. Use for any 2D web or mobile game, pixel-art game, or tilemap workflow.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.5.0"
  repos: phaserjs/phaser, mapeditor/tiled, Orama-Interactive/Pixelorama
---

# 2D Games: Phaser 4 + Tiled + Pixelorama

Use **Phaser 4** (`phaser@^4.3.0`) with **Vite** (`vite@^8.4.5`) and **TypeScript** for 2D browser and mobile games, **Tiled** for level maps, and **Pixelorama** for animated pixel-art spritesheets.

## 1. Quick Setup (pnpm)

```bash
pnpm create vite my-2d-game --template vanilla-ts
cd my-2d-game
pnpm add phaser
pnpm add -D vite@^8.4.5
```

Note: `phaser` v4.3+ also ships version-pinned skills directly in `node_modules/phaser/skills/` (`phaser4-core`, tilemaps, tweens, physics, World3D). Check `node_modules/phaser/skills/` or `node_modules/phaser/types/phaser.d.ts` whenever an API signature is uncertain.

Bind Vite dev servers to `127.0.0.1` (`vite --host 127.0.0.1`) rather than `0.0.0.0`.

## 2. Phaser 4 Core Rules (Do Not Write Phaser 3 Code)

Read `references/phaser4-traps.md` for the full migration table. The highest-impact v4 rules:

1. **Removed v3 APIs:**
   - `preFX` / `postFX` / `Phaser.FX` → call `obj.enableFilters()`, then use `obj.filters.internal` or `obj.filters.external`.
   - `setTintFill(color)` → `setTint(color).setTintMode(Phaser.TintModes.FILL)` (v3 `setTintFill` only logs an error).
   - `Phaser.Geom.Point` → `Phaser.Math.Vector2`.
   - `Phaser.Math.PI2` → `Phaser.Math.TAU` (now `2 * Math.PI`; v3's `TAU` is now `Phaser.Math.PI_OVER_2`).
   - `BitmapMask` / `setMask` → Mask filter (`GeometryMask` is Canvas-only).
   - `Mesh` / `Plane` → `Mesh2D` (2D) or `World3D` (3D).
   - `Phaser.Structs.Set` → native JavaScript `Set`.
2. **Default canvas size is `1024x768`** (not `800x600`). Always position relative to `this.scale.width` and `this.scale.height`, and configure `Phaser.Scale.FIT` or `RESIZE` explicitly.
3. **Pixel-art crispness:** Set `pixelArt: true` (or `antialias: false`, `roundPixels: true`) in `GameConfig`, because `roundPixels` defaults to `false`.
4. **Guard WebGL-only features:** `Phaser.AUTO` falls back to Canvas if WebGL fails. Check `this.renderer.type === Phaser.WEBGL` before calling `enableFilters()`, `setLighting(true)`, `Shader`, `Mesh2D`, or `TilemapGPULayer`.
5. **Use typed event constants** (`Phaser.Input.Events.POINTER_DOWN`, `Phaser.Scenes.Events.SHUTDOWN`) — never raw typo-prone strings.
6. **Clean up long-lived listeners on `SHUTDOWN`** (`this.scale`, `this.registry`, `this.game.events`, `this.sound`), because `DESTROY` does not fire on scene restart.

```ts
import Phaser from "phaser";

class PlayScene extends Phaser.Scene {
  constructor() {
    super("Play");
  }

  create() {
    const onResize = () => this.layoutHud();
    this.scale.on(Phaser.Scale.Events.RESIZE, onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, onResize);
    });
  }

  private layoutHud() {
    const { width, height } = this.scale;
    // position relative to width/height
    void width;
    void height;
  }
}
```

## 3. Tiled + Pixelorama Asset Pipeline

Read `references/tiled-pixelorama-pipeline.md` for CLI export commands, tileset extrusion, and Phaser loader wiring.

- **Tiled → Phaser 4:** Export maps as Tiled JSON (`.tmj` / `.json`) with embedded tilesets or relative image paths, load via `this.load.tilemapTiledJSON("level1", "assets/maps/level1.json")`, and mark collision tiles with a custom boolean property (`collides: true`) using `layer.setCollisionByProperty({ collides: true })`.
- **Pixelorama → Phaser 4:** Keep `.pxo` source files outside `public/` (e.g., `art-src/`) and export deterministic PNG spritesheets + JSON metadata via Pixelorama's headless CLI:
  ```bash
  pixelorama --headless --quit -- --export --spritesheet --json -o public/assets/hero.png art-src/hero.pxo
  ```

- **Ready-made pixel effects:** `pixelfx` can render its effects to spritesheets for Phaser (see `vfx-and-particles`).
- **Generated maps:** the solver in `procedural-levels` gives a grid of tile names. Map each to a tile number and pass the numbers to `this.make.tilemap({ data, tileWidth, tileHeight })`.
- **Start grey:** use `this.add.rectangle(...)` in role colours until the fun check in `greybox-and-feel` passes.

## 4. Adaptive Quality (Mandatory Default)

Every web game, including Phaser 4, ships adaptive quality by default. Copy `engine-3d-threejs/assets/threejs-vite-starter/src/quality/` into `src/quality/` (or import `@demos/quality` in a D20-games workspace) and keep that API, including `targetFps` and `fpsPolicy` (`quality-first` default on mobile). On mobile and low-power devices, lower the fps target first (60 → 40 → 30 on refresh divisors, steady pacing) and degrade visual quality only as a last resort. Desktop keeps Ultra 60. Drive `game.scale` / resolution, filters, particles, and camera bounds from `DEFAULT_BUDGETS` + `QualityGovernor`. Offer **Auto / Mobile / Low / Medium / High / Ultra**; the manual override always wins. See `game-director/references/adaptive-quality.md`.

## 5. Security & Licensing Guardrails

- **Tiled project extensions:** Tiled's JS scripting API (`Process`, `TextFile`, `XMLHttpRequest`) is unsandboxed by design. Tiled disables project extensions by default for untrusted projects — never enable extensions on third-party `.tiled-project` files without auditing every `.js` script first.
- **Tiled licensing:** Tiled's editor and plugins are **GPL-2.0-or-later** (`libtiled` is **BSD-2-Clause**). Exporting JSON/TMX maps you drew in Tiled puts no GPL requirement on your game; just do not link GPL Tiled editor code into a non-GPL binary.
- **Pixelorama untrusted `.pxo` / `.kra` warning:** Pixelorama is built on Godot 4 and calls Godot's `str_to_var()` on parsed `.pxo` (`data.json`) and `.kra` fields, plus `get_var(true)` on its local clipboard file. Because Godot 4's `str_to_var()` can instantiate `Object(GDScript, ...)` on parse, **never open untrusted third-party `.pxo` or `.kra` files in Pixelorama**, and never install unreviewed Pixelorama extensions (`.pck` resource packs run arbitrary GDScript).
- **No third-party unpatched MCP wrappers:** Prefer Pixelorama's built-in `--headless` CLI over unreviewed third-party MCP servers (CVE-2026-147567 affected an external Pixelorama MCP wrapper via path traversal).
