# TRELLIS, TRELLIS.2 and GLB Budgets

Use when: generating 3D GLBs from images on a local NVIDIA GPU, or checking a GLB against its triangle budget.

Read `trellis-and-material-maker.md` before installing (it includes the **Installer strategies** from zoto).

| Model | Needs | Output |
| --- | --- | --- |
| `microsoft/TRELLIS` | 16 GB NVIDIA VRAM, Linux | high-craft 3D GLB |
| `microsoft/TRELLIS.2` | 24 GB NVIDIA VRAM (ideal on `zoto` RTX 4090) | native PBR O-Voxel meshes |

## Licence check before download

Core code and weights are MIT, **but check sub-dependency licences first**: `nvdiffrast`, JeffreyXiang `nvdiffrec_render`, `diffoctreerast` and `FlexiCubes` carry non-commercial research terms. TRELLIS.2 also loads `BiRefNet` with `trust_remote_code=True` and references Meta's gated DINOv3. Show these to the user before installing.

## Install and run

- Install with `scripts/setup_local_gpu.py` into the shared `~/.local/share/ogs-local-gpu` root. Resume partial installs in place; never delete venvs.
- CUDA extensions need `--no-build-isolation` plus build deps.
- The companion decoder must sit under `microsoft/TRELLIS-image-large/ckpts/` for local loads.
- Run one GPU job at a time and keep Gradio on `127.0.0.1`.

## Budgets

| Asset | Budget |
| --- | --- |
| Game characters and heroes | `<= 30,000` triangles, `1024x1024` textures |
| Props | `<= 5,000` triangles |
| Hero asset build and Jev asset gate | `< 25,000` triangles (build default `24500`, hard cap `24999`) |
| `uhd_production` desktop LOD0 | can be much higher, with LODs for web/mobile (`quality-presets.json`) |

## Script

Deterministic triangle-budget check, stdlib only, no network or GPU:

```bash
python3 <this-skill-dir>/scripts/check_glb_budget.py --max-tris 30000 public/assets/models/hero.glb
```

Run with `--help` for exit codes. To shrink a GLB that fails, decimate and re-bake in Blender.
