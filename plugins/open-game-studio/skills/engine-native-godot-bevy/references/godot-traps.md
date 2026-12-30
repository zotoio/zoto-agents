# Godot 4 Serialization, Physics and Security Traps

Use when: a Godot scene loses nodes or bloats, physics or rendering fails silently, or the game loads saves, mods or network strings.

## Physics

1. **Enable Jolt Physics for 3D:** Set `physics/3d/physics_engine="Jolt Physics"` and a fixed `physics_ticks_per_second` in `project.godot`.
2. **Collisions on imported GLBs:** Measure `MeshInstance3D` AABB and attach primitive `BoxShape3D`/`SphereShape3D`/`CapsuleShape3D` colliders. Never `create_trimesh_shape()` on high-poly imported meshes.

## Scene serialization

Generate `.tscn` scenes via `extends SceneTree` builders, never hand-edited text (template in [godot4-guide.md](godot4-guide.md)):

- Set `owner = root` recursively on generated nodes, **never recursing into nodes with a non-empty `scene_file_path`** (recursing into an instantiated GLB bloats `.tscn` to 100 MB+).
- Validate pack integrity: count nodes before `pack(root)`, instantiate the `PackedScene`, compare counts, and fail before `ResourceSaver.save()` if any node dropped.
- Attach scripts (`set_script()`) before setting `@export` properties in GDScript; in C#, `SetScript()` disposes the wrapper, so attach scripts last and re-fetch via parent.

## Silent-failure traps

- Call `SurfaceTool.generate_normals()` on procedural meshes or shadows vanish silently.
- Wrap `godot` CLI invocations in `timeout` (on macOS a fatal error can hang headless Godot in an undismissable `NSAlert`).
- Only `screenshots/` should contain `.gdignore`, never `assets/`.
- Frame-rate-independent damping uses `exp(-rate * delta)`, never `(1 - drag)` per tick.

## Deserialization security (CRITICAL, `str_to_var` / `ConfigFile` RCE)

- Never call `str_to_var()`, `ConfigFile.load()`/`parse()`, or `FileAccess.get_var(true)` / `bytes_to_var_with_objects()` on untrusted save files, mods, or network strings. Godot 4 deserializes `Object(GDScript, ...)` and executes `_init()` immediately during parsing.
- Always serialize saves and user content with `JSON.stringify()` / `JSON.parse_string()` and explicitly validate every field type and range. Safe loader in [godot4-guide.md](godot4-guide.md).
