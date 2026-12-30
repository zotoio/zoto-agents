---
id: "fa2a302"
title: "Blender 5.2.1 visible postprocess context and Wayland quit"
description: "Visible Blender 5.2.1 LTS postprocess needs temp_override with active_object plus window/screen after factory reset; write per-run ogs_done.json; adapter salvages Wayland wl_egl_window_destroy SIGSEGV only when marker and fresh valid LODs match, then compresses."
type: "learning"
strength: 2
created: 2026-12-28
modified: 2026-12-28
source: "blender-visible-postprocess"
tags: [blender, local-gpu, postprocess, wayland, trellis, visible-blender]
---

## Finding (Blender 5.2.1 LTS)

- **Headless OK:** `blender -b --factory-startup -P postprocess_glb.py` exports LOD GLBs. Cycles `refresh_devices` crash from PR #6 did not recur — keep skipping Cycles enum.
- **Visible context:** After `read_factory_settings`, GUI `-P` lacks `active_object` and `context.window` is None. glTF export needs both (`active_object` check + `window.cursor_set`). Override with mesh + `window_manager.windows[0]` + `screen`.
- **Visible quit:** SIGSEGV in `wl_egl_window_destroy` even on open-and-quit; not fixable in D20. Script writes `{dst}.ogs_done.json` (`ok`, `run_id`, `outputs`) after exports. Adapter accepts `-11`/`139` only with matching fresh marker + valid LODs, then runs compression; other failures still fail. Stay on visible mode for the studio host — do not force headless.
