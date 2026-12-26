# Local 3D & PBR Texture Generation: TRELLIS, TRELLIS.2 & Material Maker

Verified against `microsoft/TRELLIS` (`193e0502`, MIT), `microsoft/TRELLIS.2` (`75fbf018`, MIT), and `RodZill4/material-maker` (`bc8ed144`, MIT).

Run `game-director/scripts/check_stack.mjs trellis-2 material-maker --commercial` before downloading heavy CUDA models, and wait until after the Stage 3 fun check.

---

## 1. `microsoft/TRELLIS` & `microsoft/TRELLIS.2` (Local NVIDIA GPU Image-to-3D)

| Model | Commit | Min VRAM | OS | Outputs | Best For |
| --- | --- | --- | --- | --- | --- |
| **TRELLIS** (`microsoft/TRELLIS-image-large`) | `193e0502` | 16 GB NVIDIA | Linux | Textured GLB, 3D Gaussians, Radiance Fields | Rapid hero prop & creature base meshes from concept art |
| **TRELLIS.2** (`microsoft/TRELLIS.2-4B`) | `75fbf018` | 24 GB NVIDIA (`zoto` RTX 4090) | Linux | Full PBR O-Voxel meshes (albedo, roughness, metallic, opacity) + UV/remeshing (`CuMesh`) | Production-grade PBR 3D assets & relighting-ready props |

### Critical Commercial License Check (Read Before Selling a Game!)
Although Microsoft releases **TRELLIS** and **TRELLIS.2** core code and model weights under the **MIT License**, their `setup.sh` CUDA extensions carry **separate, stricter licenses**:
- **TRELLIS** installs `NVlabs/nvdiffrast` (NVIDIA Source Code License — **non-commercial research only**), `JeffreyXiang/diffoctreerast` (derived from Inria `diff-gaussian-rasterization` — **non-commercial research only**), and modified `nv-tlabs/FlexiCubes` (NVIDIA Source Code License — **non-commercial**).
- **TRELLIS.2** installs `NVlabs/nvdiffrast` and `nvdiffrec` (both NVIDIA Source Code License — **non-commercial**; `trellis2_texturing.py` imports `nvdiffrast.torch` directly), and its Hugging Face pipeline references Meta's gated **DINOv3** vision encoder (Meta DINOv3 License).
- **Rule:** Show the user these sub-dependency terms before installing (`check_stack.mjs` flags `model-license` and `commercial: check`). For commercial titles, verify your export path avoids non-commercial renderers or obtain commercial licensing, and decimate/re-bake meshes in Blender before shipping (`<= 30,000` tris for heroes, `<= 5,000` tris for props, `1024x1024` textures).

### Security Guardrails (From Audit)
- **Loopback Gradio only:** Run `GRADIO_SERVER_NAME=127.0.0.1 python3 app.py` and never pass `--share` (enforced by `hooks/security-guard.mjs`).
- **Remote code & pickle caution:**
  - `TRELLIS.2`'s `trellis2/pipelines/rembg/BiRefNet.py:10` loads `ZhengPeng7/BiRefNet` with **`trust_remote_code=True`**.
  - Both repos call `torch.hub.load('facebookresearch/dinov2', ...)` (fetches & executes GitHub hub Python code).
  - Training/dataset utilities use `weights_only=False` (`misc_ckpt`) and `pickle.load` / `np.load(..., allow_pickle=True)`.
  - Run in an isolated Python venv outside the game repo, pin Hugging Face revisions, and use only official Microsoft/Meta/BiRefNet inference checkpoints (never untrusted third-party `.pt`/`.pkl` files).

---

## 2. `RodZill4/material-maker` (Procedural PBR Textures & 3D Painting)

**Material Maker** (`bc8ed144`, MIT, Godot-based) authors seamless procedural PBR material graphs (`.ptex` -> albedo, normal, roughness, metallic, AO, height maps) and supports headless CLI batch export directly into Three.js, Godot, Unity, Unreal, or Blender projects:

```bash
# Headless batch export of a .ptex material graph to PBR textures (Godot/Unity/Unreal/Three.js targets)
material_maker --export -t "Godot 4" -o public/assets/textures/stone/ assets/materials/stone.ptex
```

### Security Notes (From Audit)
- **Clean scan:** `0` gitleaks, `0` OSV, `0` Semgrep findings; no telemetry.
- **Untrusted `.ptex` files:** Multiple generator nodes evaluate Godot `Expression.new().parse()/execute()` (sandboxed to math/instance methods, no direct OS shell, but still only open trusted `.ptex` graphs).
- **Clipboard & `website:<id>` fetches:** Pasting an `http*` URL in Material Maker triggers an HTTP fetch (`globals.gd:230`), and CLI `website:<id>` downloads graphs from `materialmaker.org`. Stick to local authored `.ptex` files in automated agent runs.
- **Windows CLI export quirk:** `start.gd:28` writes a temporary `%USERPROFILE%\Downloads\mm_cd.bat` helper on Windows.
