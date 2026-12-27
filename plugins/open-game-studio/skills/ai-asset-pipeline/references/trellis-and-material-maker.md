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
- **TRELLIS.2** installs `NVlabs/nvdiffrast` and **`JeffreyXiang/nvdiffrec` `renderutils`** (package `nvdiffrec_render` — not the NVlabs training tree) under the NVIDIA Source Code License (**non-commercial**; `trellis2_texturing.py` / `pbr_mesh_renderer.py` import `nvdiffrast.torch` and `nvdiffrec_render.light`), and its Hugging Face pipeline references Meta's gated **DINOv3** vision encoder (Meta DINOv3 License).
- **Rule:** Show the user these sub-dependency terms before installing (`check_stack.mjs` flags `model-license` and `commercial: check`). For commercial titles, verify your export path avoids non-commercial renderers or obtain commercial licensing, and decimate/re-bake meshes in Blender before shipping (`<= 30,000` tris for heroes, `<= 5,000` tris for props, `1024x1024` textures).

### Installer strategies (zoto / RTX 4090 lessons)

Use `scripts/setup_local_gpu.py` with pins in `references/upstream-pins.json`. Shared root: `~/.local/share/ogs-local-gpu` (override only via `OGS_LOCAL_GPU_ROOT`).

1. **Match upstream CUDA install flags.** TRELLIS.2 `setup.sh` clones extensions into a work dir and runs `pip install <path> --no-build-isolation` so the in-venv torch is visible. Never `pip install git+…` for `nvdiffrast` / `nvdiffrec_render` without that flag — setup.py exits with "Cannot compile … --no-build-isolation".
2. **Pre-install CUDA build deps** (`ninja`, `psutil`, `packaging`, `setuptools`, `wheel`) before any `--no-build-isolation` extension or `flash-attn`. Missing `psutil` fails metadata generation; missing ninja warns during the wheel build. Prefer a prebuilt flash-attn wheel (`pip install … --only-binary=:all:`) before compiling.
3. **Keep large builds off `/tmp` tmpfs.** On hosts where `/tmp` is RAM-backed, pip hardlinking a built wheel into `~/.cache/pip` raises `[Errno 18] Invalid cross-device link`. Point `TMPDIR`/`TEMP`/`TMP` at `<install_root>/.build-tmp` (same filesystem as the pip cache / home).
4. **Pin the renderutils fork for nvdiffrec.** `NVlabs/nvdiffrec` is the training repo (no installable CUDA package). TRELLIS.2 imports `nvdiffrec_render` from `JeffreyXiang/nvdiffrec` @ `renderutils` (pinned in `upstream-pins.json`).
5. **Provide cmake via pip for Kimodo.** Do not require system `cmake`. `pip install cmake ninja` into the tool venv. Prefer the **native** binary at `site-packages/cmake/data/bin` on `PATH` (ahead of `venv/bin/cmake`, which is a Python console script that breaks under pip build isolation). Also install Kimodo with `--no-build-isolation` after preinstalling `setuptools`/`pybind11`. Build PATH with `Path(py).absolute().parent` (**never** `resolve()`): uv-managed venvs symlink `bin/python` to a shared cpython. MotionCorrection further needs a system C++17 compiler (`g++`/`c++`) and Python development headers — warn if missing; do not sudo-install them.
6. **Companion sparse decoder path.** `pipeline.json` names `microsoft/TRELLIS-image-large/ckpts/ss_dec_conv3d_16l8_fp16`. `Trellis2ImageTo3DPipeline.from_pretrained` first probes `<model_dir>/<that path>.{json,safetensors}` and only then hits Hugging Face. Installer must place files under `models/trellis2/TRELLIS.2-4B/microsoft/TRELLIS-image-large/ckpts/…`. `--diagnose` must check that runtime path (not only a flat `ckpts/` drop).
7. **Resume without destruction.** Reuse existing venvs when Python **X.Y** matches (do not compare absolute interpreter paths — uv vs system both report 3.11). Never delete user venvs/models. `OGS_INSTALL_FORCE=1` means "reuse anyway", not "wipe and recreate".
8. **Isolate independent tools.** A TRELLIS.2 / SkinTokens / Kimodo failure must not abort the others; JSON result lists `failed` and the process exits non-zero. Gated HF models (DINOv3, RMBG-2.0, Stable Audio 3 small-sfx) without `HF_TOKEN` are **warnings**, not hard stops — do not accept licences on the user's behalf.
9. **Sibling CUDA CLIs need torch first.** Kimodo's pyproject omits torch (NVIDIA container base supplies it); Qwen3-TTS / Stable Audio 3 expect CUDA wheels before editable install. TRELLIS.2 pins `transformers==5.27.1` (DINOv3), installs `flash-attn==2.8.3.post2` from Dao-AILab `cu12torch…` release wheels, and writes `ogs_trellis2_path.pth` (upstream has no packaging metadata). SkinTokens uses the same flash-attn wheel matcher (`2.8.3.post2`). See `references/local-gpu-security.md` for OSV notes and zoto smoke commands.

Resume a partial install on an existing tree:

```bash
python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py --install trellis2 skintokens kimodo qwen3_tts stable_audio_3
python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py --diagnose
```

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
