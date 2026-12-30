# Asset Providers & Headless Blender Reference

## Provider Matrix (Confirm Spend Before First Paid Call)

| Asset Type | Local / Free Option | Paid API Option | Env Var |
| --- | --- | --- | --- |
| **2D Sprites, Concept Art, UI, Textures** | Pixelorama, procedural Canvas/SVG, local `qwen-image` | OpenAI GPT-Image (Batch API = 50% off) or Gemini Image (`gemini-nano-banana-3`) | `OPENAI_API_KEY` or `GEMINI_API_KEY` |
| **3D Models & Auto-Rigging** | Blender headless `bpy`, Mesh2Motion (CC0 rigs/anims), local `gen3d` | Tripo OpenAPI v3 (`https://openapi.tripo3d.ai/v3`) | `TRIPO_API_KEY` |
| **Voice & SFX** | `Tone.js` procedural SFX, local `qwen-tts` / `stable-audio` | Gemini TTS or ElevenLabs | `GEMINI_API_KEY` or `ELEVENLABS_API_KEY` |
| **Music** | `Tone.js`, local **ACE-Step 1.5** | ACE-Step API or Lyria | `ACESTEP_API_KEY` or `GEMINI_API_KEY` |

Always generate one **style-anchor hero image** first, approve it visually, and pass it as a reference image for the rest of the family so palette and line weight stay consistent.

## Headless Blender GLB Builder Template (`make_asset.py`)

Run with: `blender -b --factory-startup -P make_asset.py -- public/assets/models/crate.glb`

```python
import sys
from pathlib import Path
import bpy

argv = sys.argv
out_path = Path(argv[argv.index("--") + 1]).resolve()
out_path.parent.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)

# Build geometry centered on X/Z with base resting at Y/Z = 0 (glTF exports Y-up)
bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, 0.5))
obj = bpy.context.active_object
obj.name = "SupplyCrate"

mat = bpy.data.materials.new("CrateMat")
mat.use_nodes = True
bsdf = mat.node_tree.nodes.get("Principled BSDF")
bsdf.inputs["Base Color"].default_value = (0.36, 0.24, 0.14, 1.0)
bsdf.inputs["Roughness"].default_value = 0.78
obj.data.materials.append(mat)

bpy.ops.export_scene.gltf(
    filepath=str(out_path),
    export_format="GLB",
    export_apply=True,
    export_yup=True,
)
```

Note `--factory-startup`: avoids loading arbitrary user Blender addons during automated builds.

**Visible / GUI `-P` (Blender 5.2.1 LTS):** After `bpy.ops.wm.read_factory_settings`, `bpy.context` may lack `active_object` and `context.window` is often `None` until the UI is used. Bundled glTF export reads `active_object` and calls `context.window.cursor_set('WAIT')`. Wrap object/export ops in `bpy.context.temp_override(active_object=mesh, window=wm.windows[0], screen=window.screen, selected_objects=…)`. Pass `--python-exit-code 1` and call `bpy.ops.wm.quit_blender()` when not `bpy.app.background`. D20’s `postprocess_glb.py` + `studio.blender_argv` already do this.

**Cycles devices:** mesh-only scripts (GLB import/export, decimate, retarget) must not set `cycles.preferences.compute_device_type` or call `refresh_devices()`. On some hosts (e.g. Blender 5.2.1 LTS) that enumeration segfaults through the Intel Level Zero loader even when a CUDA GPU is present. Only refresh Cycles devices when a script actually renders with Cycles/GPU.

**Wayland quit segfault:** Visible Blender may SIGSEGV in `wl_egl_window_destroy` on teardown (even open-and-quit probes). Outside D20’s Python surface. Studio stays on visible mode: `postprocess_glb.py` writes `{dst}.ogs_done.json` with a per-run id after exports; `PostprocessAdapter` salvages exit `-11`/`139` only when that marker and fresh valid LODs match the run, then continues compression. Missing/stale/bad outputs and other exit codes still fail.
