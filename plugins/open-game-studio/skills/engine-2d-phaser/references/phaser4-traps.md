# Phaser 4 Traps & v3 → v4 Migration Quick Reference

Verified against `phaser@4.3.0` (`phaserjs/phaser` commit `f23171b8`).

## Breaking API Changes from Phaser 3

| Phaser 3 Habit | Phaser 4 Replacement |
| --- | --- |
| `sprite.preFX.addGlow()` / `postFX` | `if (this.renderer.type === Phaser.WEBGL) { sprite.enableFilters(); sprite.filters.internal.addGlow(0xffff00); }` |
| `sprite.setTintFill(0xffffff)` | `sprite.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL)` |
| `new Phaser.Geom.Point(x, y)` | `new Phaser.Math.Vector2(x, y)` |
| `Phaser.Math.PI2` | `Phaser.Math.TAU` (`2 * Math.PI`) |
| `Phaser.Math.TAU` (was `PI / 2` in v3) | `Phaser.Math.PI_OVER_2` |
| `sprite.setPipeline('Light2D')` | `sprite.setLighting(true)` |
| `sprite.createBitmapMask()` / `setMask()` | Filter Mask (`obj.enableFilters(); obj.filters.external.addMask(...)`) |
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
