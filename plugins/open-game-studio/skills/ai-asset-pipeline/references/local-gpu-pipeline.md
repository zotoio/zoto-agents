# Local GPU pipeline (zoto / RTX 4090)

## Install (dry-run first)

```bash
python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py --dry-run
python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py --install comfyui trellis2 skintokens kimodo qwen3_tts stable_audio_3
```

**Resume a partial install** (reuse existing venvs/models under `~/.local/share/ogs-local-gpu`; never deletes environments):

```bash
python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py --install trellis2 skintokens kimodo qwen3_tts stable_audio_3
python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py --diagnose
```

Independent tool failures no longer abort the rest; the JSON result lists `failed` and the process exits non-zero. Gated HF models (DINOv3, RMBG-2.0, Stable Audio 3 small-sfx) are warnings when no Hugging Face login is available.

**Hugging Face auth:** weights download into `<install_root>/models/hf_home`, but the login token stays in the user cache (`~/.cache/huggingface/token` by default). Download subprocesses set `HF_TOKEN_PATH` to that file when present — do not copy tokens into `HF_HOME` or commit them. You can still `export HF_TOKEN=…` for headless hosts. Local generation (`ogs_tool.py`, ComfyUI, Blender) strips `HF_TOKEN`, `HF_TOKEN_PATH`, and other API keys from the child environment.

**Existing installs (repair without deleting venvs):** re-run the installer for the tools you use; it is safe on top of `~/.local/share/ogs-local-gpu`:

```bash
python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py --install trellis2 stable_audio_3
python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py --diagnose
```

This applies the `ogs_trellis2_path.pth` import hook, `flash-attn==2.8.3.post2` Dao-AILab `cu12` release wheels when available (else SDPA), `torch==2.14.1+cu126`, `transformers==5.27.1` in the TRELLIS.2 venv (with DINOv3 `.layer` shim), ComfyUI on **torch 2.16.0** (zoto, OSV-clean), and Stable Audio PCM16 export fixes.

### Agent checklist (from zoto installs)

| Symptom | Likely cause | Fix / strategy |
| --- | --- | --- |
| `Cannot compile nvdiffrast … --no-build-isolation` | pip build isolation hid torch | Install from `extensions/<name>` with `--no-build-isolation` after torch |
| `ModuleNotFoundError: psutil` during flash-attn | build deps missing before `--no-build-isolation` | `_ensure_cuda_build_deps` (`ninja`, `psutil`, `packaging`, …) first |
| `[Errno 18] Invalid cross-device link` moving a flash-attn wheel | build in `/tmp` (tmpfs) → pip cache on disk | Set `TMPDIR` to `<install_root>/.build-tmp`; prefer `--only-binary=:all:` then source |
| `CMake must be installed to build this package` (Kimodo) | no system cmake; scikit-build needs CLI on PATH | `pip install cmake ninja` into the tool venv; put `venvs/<tool>/bin` first on `PATH` |
| `FileNotFoundError: cmake` though `venvs/kimodo/bin/cmake` exists | `Path(py).resolve()` followed uv's `bin/python` symlink → wrong PATH | Use `Path(py).absolute().parent` / `venv_bin_dir()` (never resolve the interpreter for PATH) |
| `ModuleNotFoundError: No module named 'cmake'` from `venv/bin/cmake` during Kimodo build | pip build isolation strips site-packages; console-script wrapper imports `cmake` | Put pip `cmake/data/bin` (native ELF) first on PATH; install Kimodo with `--no-build-isolation` |
| `Existing venv … different Python` on a healthy 3.11 tree | path compare (uv vs `/usr/bin`) | Match X.Y only; never delete; `OGS_INSTALL_FORCE=1` reuses |
| Install stops after TRELLIS.2; SkinTokens never starts | uncaught exception aborted the loop | Per-tool try/except; non-zero exit + `failed[]` in JSON |
| Runtime still downloads `ss_dec_conv3d…` from HF | companion under `ckpts/` not under `microsoft/TRELLIS-image-large/ckpts/` | Place/link at pipeline probe path; diagnose that path |
| `--diagnose` red without HF login | gated probes marked as issues | Gated absence → warnings only |
| `401` downloading gated models into `models/hf_home` | hub looks for token under redirected `HF_HOME` | Pipeline sets `HF_TOKEN_PATH` to `~/.cache/huggingface/token` when logged in |
| `No module named trellis2` | missing import path | Re-run `--install trellis2` (writes `ogs_trellis2_path.pth`); runtime prepends `src/trellis2` on `PYTHONPATH` |
| `DINOv3ViTModel` has no `layer` | transformers ≥4.56 layout | Pin `transformers==5.27.1` + runtime `.layer` shim in `trellis2_image_to_3d.py` |
| Stable Audio `invalid_wav` | non-PCM / float WAV | Upstream CLI writes 16-bit PCM WAV; validator allows 16/24/32-bit PCM |
| Blender 5.2 segfault in `prefs.refresh_devices()` (visible + headless) | Cycles CUDA enum → Intel Level Zero loader | Mesh postprocess / startup must **not** set `compute_device_type` or call `refresh_devices()` — splash-only prefs. Enumerate Cycles only when a real GPU render needs it. Use `studio.blender_force_headless: true` for `-b` |
| GLB >30k tris after TRELLIS.2 | decimation default + postprocess quad math | `OGS_TRELLIS2_DECIMATION` follows batch budget; Blender decimates triangle soups correctly |

Full CUDA/extension notes: `trellis-and-material-maker.md` § Installer strategies.

ComfyUI must listen on `127.0.0.1:8188` only. One GPU job at a time (file lock in `.ogs-cache/local-gpu/gpu.lock`).

## Studio visibility (Andrew / zoto)

Set in batch manifest `studio.visible_blender: true`. Blender 5.2.x: disable splash via `$BLENDER_USER_SCRIPTS/startup/ogs_studio_startup.py` (GUI mode must **not** pass `--factory-startup`) and again after `read_factory_settings` inside `postprocess_glb.py`; see `local_gpu/studio.py`. Do **not** enumerate Cycles devices in those paths — import/scale/decimate/export does not need them, and `refresh_devices()` after CUDA selection can segfault via Level Zero on mixed GPU hosts. Explicit headless postprocess: `studio.blender_force_headless: true`. Visible launches refocus the prior X11 window with `wmctrl` when available (`OGS_BLENDER_NO_FOCUS=0` to disable).

## Models (pin in reports)

| Role | Upstream | Pinned commit (see `upstream-pins.json`) |
| --- | --- | --- |
| Host | ComfyUI | `42fcf290e59d` |
| Concept / textures | Z-Image-Turbo | `26f23eda626f` |
| Style edit | FLUX.2 klein 4B | `50fe51627778` |
| Image→3D default | TRELLIS.2 (`torch==2.14.1+cu126`, `transformers==5.27.1`, flash-attn try → SDPA) | repo `75fbf0183001`, weights `af44b45f2e35` |
| Image→3D opt-in | Hunyuan3D 2.1 | `cb8965df64dd` |
| Rigging | SkinTokens | `273b691d3598` |
| Motion | Kimodo / Mesh2Motion CC0 | `e1c219c99b4b` / D20 bundled |
| Voice | Qwen3-TTS | `022e286b98fb` |
| SFX | Stable Audio 3 small-sfx (`torch==2.7.1+cu126`, matches upstream) | repo `4007b6f2987b`, weights `05ca3857881c` |
| Music | ACE-Step 1.5 | D20 bundled `2e59c9d0` |

## Evolution

Telemetry: `pipeline-events.jsonl`. Proposals: `python3 skills/ai-asset-pipeline/scripts/evolve_pipeline.py path/to/pipeline-events.jsonl`