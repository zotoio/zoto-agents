# Phaser 4 Traps & v3 → v4 Migration Quick Reference

Use when: writing Phaser code, porting from Phaser 3, or debugging filters, sizing, pixel art, listeners, physics or touch.

Verified against `phaser@4.3.0` (`phaserjs/phaser` commit `f23171b8`).

## Core Rules (Do Not Write Phaser 3 Code)

1. **Removed v3 APIs** are listed in the table below.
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

## Breaking API Changes from Phaser 3

| Phaser 3 Habit | Phaser 4 Replacement |
| --- | --- |
| `sprite.preFX.addGlow()` / `postFX` / `Phaser.FX` | `if (this.renderer.type === Phaser.WEBGL) { sprite.enableFilters(); sprite.filters.internal.addGlow(0xffff00); }` (use `filters.internal` or `filters.external`) |
| `sprite.setTintFill(0xffffff)` (only logs an error in v4) | `sprite.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL)` |
| `new Phaser.Geom.Point(x, y)` | `new Phaser.Math.Vector2(x, y)` |
| `Phaser.Math.PI2` | `Phaser.Math.TAU` (`2 * Math.PI`) |
| `Phaser.Math.TAU` (was `PI / 2` in v3) | `Phaser.Math.PI_OVER_2` |
| `sprite.setPipeline('Light2D')` | `sprite.setLighting(true)` |
| `BitmapMask` / `sprite.createBitmapMask()` / `setMask()` | Filter Mask (`obj.enableFilters(); obj.filters.external.addMask(...)`); `GeometryMask` is Canvas-only |
| `this.add.mesh(...)` / `this.add.plane(...)` | `Mesh2D` (2D) or `World3D` (3D) |
| `new Phaser.Structs.Set()` | Native `new Set()` |

## Common Runtime Pitfalls

- **Default dimensions are `1024x768`**: always read `this.scale.width` / `this.scale.height`.
- **Filters on Canvas**: `enableFilters()` is a no-op under Canvas and leaves `obj.filters === null`; always guard with `this.renderer.type === Phaser.WEBGL` (and null-check `obj.filters`).
- **Scene restart leaks**: listeners attached to `this.scale`, `this.game.events`, `this.registry`, or `this.sound` survive `this.scene.restart()`. Remove them in `this.events.once(Phaser.Scenes.Events.SHUTDOWN, ...)`.
- **Custom Game Objects**: call `scene.add.existing(this)` (and `scene.physics.add.existing(this)` if using Arcade Physics) in the constructor.
- **2D Physics choice**:
  - Use Phaser's built-in **Arcade Physics** for platformers, top-down action, and shmup AABB/circle collisions (fast, predictable, zero WASM overhead).
  - Use **Rapier 2D** (`@dimforge/rapier2d-compat` — see `physics-and-destruction`) when you need polygon colliders, joints, stacked rigid bodies, or continuous collision detection (CCD).
- **Tile bleeding on sub-pixel cameras**: extrude tileset PNGs by 1–2 px (or set `pixelArt: true` + `roundPixels: true` and pass `tileMargin` / `tileSpacing` to `addTilesetImage`).
- **Mobile touch**: call `this.input.addPointer(2)` for multi-touch (virtual d-pad + action button) and disable browser gesture scrolling with `touch-action: none` on the canvas container.
