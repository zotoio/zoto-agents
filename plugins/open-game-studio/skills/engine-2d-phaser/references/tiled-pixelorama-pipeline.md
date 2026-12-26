# Tiled & Pixelorama Headless Asset Pipeline

Keep editable art/map sources in `art-src/` (outside `public/`) and export runtime-ready JSON and PNG assets into `public/assets/`.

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
- Keep project extensions disabled when opening third-party `.tiled-project` files (Tiled defaults them to off).
- Never trust custom commands embedded in third-party Tiled project files.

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
- Only open `.pxo` / `.kra` files from trusted authors (Godot 4 `str_to_var()` deserializes GDScript objects on parse).
- Only enable extensions whose `.pck` / GDScript source you trust (extensions execute with full local Godot process privileges).
