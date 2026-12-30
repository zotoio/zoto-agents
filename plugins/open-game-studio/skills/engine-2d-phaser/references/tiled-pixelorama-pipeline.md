# Tiled & Pixelorama Headless Asset Pipeline

Use when: building tile maps or pixel-art spritesheets, loading them in Phaser 4, or opening third-party map and sprite files.

Keep editable art/map sources in `art-src/` (outside `public/`) and export runtime-ready JSON and PNG assets into `public/assets/`.

- **Tiled → Phaser 4:** Export maps as Tiled JSON (`.tmj` / `.json`) with embedded tilesets or relative image paths, load via `this.load.tilemapTiledJSON("level1", "assets/maps/level1.json")`, and mark collision tiles with a custom boolean property (`collides: true`) using `layer.setCollisionByProperty({ collides: true })`.
- **Pixelorama → Phaser 4:** Keep `.pxo` source files outside `public/` and export deterministic PNG spritesheets + JSON metadata via Pixelorama's headless CLI.
- **Ready-made pixel effects:** `pixelfx` can render its effects to spritesheets for Phaser (see `vfx-and-particles`).
- **Generated maps:** the solver in `procedural-levels` gives a grid of tile names. Map each to a tile number and pass the numbers to `this.make.tilemap({ data, tileWidth, tileHeight })`.
- **Start grey:** use `this.add.rectangle(...)` in role colours until the fun check in `greybox-and-feel` passes.

## Tiled (`mapeditor/tiled` v1.12+)

### Headless CLI Export

```bash
# Export a .tmx map to Tiled JSON (.json) with embedded tilesets for clean web loading
tiled --export-map json --embed-tilesets art-src/maps/level-01.tmx public/assets/maps/level-01.json

# Export a standalone tileset
tiled --export-tileset json art-src/maps/dungeon.tsx public/assets/maps/dungeon.json
```

### Loading a Tiled JSON Map in Phaser 4

```ts
preload() {
  this.load.image("tiles", "assets/maps/dungeon-tiles.png");
  this.load.tilemapTiledJSON("level1", "assets/maps/level-01.json");
}

create() {
  const map = this.make.tilemap({ key: "level1" });
  const tileset = map.addTilesetImage("dungeon", "tiles", 16, 16, 1, 2);
  if (!tileset) throw new Error("Tileset name must match Tiled tileset name");

  const ground = map.createLayer("Ground", tileset, 0, 0);
  const walls = map.createLayer("Walls", tileset, 0, 0);
  walls?.setCollisionByProperty({ collides: true });

  // Spawn points from a Tiled Object Layer ("Spawns")
  const spawns = map.getObjectLayer("Spawns")?.objects ?? [];
  for (const obj of spawns) {
    if (obj.type === "player") {
      this.spawnPlayer(obj.x ?? 0, obj.y ?? 0);
    }
  }
  void ground;
}
```

### Tiled Security Checklist
- Tiled's JS scripting API (`Process`, `TextFile`, `XMLHttpRequest`) is unsandboxed by design.
- Keep project extensions disabled when opening third-party `.tiled-project` files (Tiled disables them by default for untrusted projects) — never enable them without auditing every `.js` script first.
- Never trust custom commands embedded in third-party Tiled project files.

### Tiled Licensing
Tiled's editor and plugins are **GPL-2.0-or-later** (`libtiled` is **BSD-2-Clause**). Exporting JSON/TMX maps you drew in Tiled puts no GPL requirement on your game; just do not link GPL Tiled editor code into a non-GPL binary.

## Pixelorama (`Orama-Interactive/Pixelorama` v1.2+)

### Headless CLI Spritesheet Export

Note the `--` separator between Godot system options and Pixelorama CLI options:

```bash
# Export entire animation as a spritesheet + JSON frame metadata
pixelorama --headless --quit -- \
  --export --spritesheet --json \
  -o public/assets/sprites/hero.png \
  art-src/sprites/hero.pxo

# Export a single animation tag at 2x integer scale
pixelorama --headless --quit -- \
  --export --spritesheet --tag "run" --scale 2 \
  -o public/assets/sprites/hero-run.png \
  art-src/sprites/hero.pxo

# Export each tag as its own spritesheet
pixelorama --headless --quit -- \
  --export --spritesheet --sheet_tags_as_separate_files \
  -o public/assets/sprites/hero.png \
  art-src/sprites/hero.pxo
```

### Loading Pixelorama Spritesheets in Phaser 4

```ts
preload() {
  this.load.spritesheet("hero", "assets/sprites/hero.png", {
    frameWidth: 32,
    frameHeight: 32,
  });
}

create() {
  this.anims.create({
    key: "hero-run",
    frames: this.anims.generateFrameNumbers("hero", { start: 0, end: 5 }),
    frameRate: 10,
    repeat: -1,
  });
}
```

### Pixelorama Security Checklist
- Only open `.pxo` / `.kra` files from trusted authors. Pixelorama is built on Godot 4 and calls Godot's `str_to_var()` on parsed `.pxo` (`data.json`) and `.kra` fields, plus `get_var(true)` on its local clipboard file. Godot 4's `str_to_var()` can instantiate `Object(GDScript, ...)` on parse, so **never open untrusted third-party `.pxo` or `.kra` files in Pixelorama**.
- Never install unreviewed Pixelorama extensions. Only enable extensions whose `.pck` / GDScript source you trust (`.pck` resource packs run arbitrary GDScript with full local Godot process privileges).
- **No third-party unpatched MCP wrappers:** Prefer Pixelorama's built-in `--headless` CLI over unreviewed third-party MCP servers (CVE-2026-147567 affected an external Pixelorama MCP wrapper via path traversal).
