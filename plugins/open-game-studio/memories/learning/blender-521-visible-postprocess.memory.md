---
id: "fa2a302"
title: "Blender 5.2.1 visible postprocess context and Wayland quit"
description: "Visible Blender 5.2.1 LTS GLB postprocess must temp_override active_object for glTF export after factory reset, pass --python-exit-code 1, register() splash startup, and document upstream Wayland wl_egl_window_destroy quit segfaults as unfixable in D20."
type: "learning"
strength: 1
created: 2026-12-28
modified: 2026-12-28
source: "blender-visible-postprocess"
tags: [blender, local-gpu, postprocess, wayland, trellis, visible-blender]
---

## Finding (Blender 5.2.1 LTS)

- **Headless OK:** `blender -b --factory-startup -P postprocess_glb.py` exports LOD GLBs (retested ~99 460 → 10 000 / 5 000 tris). Cycles `refresh_devices` crash from PR #6 did not recur.
- **Visible fail:** Same script without `-b` imports the GLB then dies on export with `AttributeError: 'Context' object has no attribute 'active_object'`. Bundled glTF `io_scene_gltf2` … `export.py` reads `bpy.context.active_object` after `read_factory_settings`; GUI `-P` context lacks that attribute until interaction.
- **Fix:** `temp_override(active_object=mesh, …)` around select/apply/export; `--python-exit-code 1` in `blender_argv`; `wm.quit_blender()` when not background; startup script `register()`/`unregister()` (splash only — still **no** Cycles enum).
- **Wayland:** Post-exit segfault in `wl_egl_window_destroy` is upstream GHOST/Wayland teardown (also when a wrapper fails before mesh work). Not fixable in D20 Python; trust on-disk LOD outputs or use `blender_force_headless` / X11.
