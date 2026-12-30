# Godot 4 Scene Builders, Jolt Physics & Capture Guide

Use when: generating Godot scenes, capturing deterministic movies, or writing a safe save loader.

## Safe `SceneTree` Scene Builder (GDScript)

Build leaf scenes first, parent scenes after, using `load()` (not `preload()` on unbuilt scenes):

```gdscript
extends SceneTree

func set_owner_recursive(node: Node, root: Node) -> void:
	for child: Node in node.get_children():
		child.owner = root
		if child.scene_file_path.is_empty():
			set_owner_recursive(child, root)

func count_nodes(node: Node) -> int:
	var total := 1
	for child: Node in node.get_children():
		total += count_nodes(child)
	return total

func pack_and_save(root: Node, path: String) -> void:
	set_owner_recursive(root, root)
	var expected := count_nodes(root)
	var packed := PackedScene.new()
	if packed.pack(root) != OK:
		push_error("pack failed")
		quit(1)
		return
	var test := packed.instantiate()
	var got := count_nodes(test)
	test.free()
	if got < expected:
		push_error("nodes dropped during pack: expected %d got %d" % [expected, got])
		quit(1)
		return
	ResourceSaver.save(packed, path)
	quit(0)
```

Remember: builder nodes are outside the scene tree, so set local `Transform3D` / `Transform3D.looking_at()` rather than `global_position` or `look_at()`.

## Deterministic Headless Movie Capture

Video capture prefers hardware Vulkan (or Metal on macOS). On headless Linux wrap with `xvfb-run`:

```bash
timeout 120 godot --headless --import
xvfb-run -a -s '-screen 0 1920x1080x24' \
  timeout 180 godot --write-movie screenshots/result/frame.png \
  --fixed-fps 30 --quit-after 450 --script test/capture.gd

ffmpeg -y -framerate 30 -pattern_type glob -i 'screenshots/result/frame*.png' \
  -c:v libx264 -pix_fmt yuv420p -movflags +faststart screenshots/result/video.mp4
```

Pre-position cameras in `_initialize()` (the first frame renders before `_process()`), drive scripted inputs instead of live keyboard state, and check stderr/stdout for `SCRIPT ERROR` (Godot exits `0` even after a runtime script error).

## Safe Save-File Deserialization (No `str_to_var` / `ConfigFile`)

```gdscript
func load_save_json(path: String) -> Dictionary:
	if not FileAccess.file_exists(path):
		return {}
	var raw := FileAccess.get_file_as_string(path)
	var parsed: Variant = JSON.parse_string(raw)
	if typeof(parsed) != TYPE_DICTIONARY:
		return {}
	var data: Dictionary = parsed
	return {
		"version": int(data.get("version", 1)),
		"score": clampi(int(data.get("score", 0)), 0, 999_999_999),
		"level": clampi(int(data.get("level", 1)), 1, 100),
	}
```
