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
| `DINOv3ViTModel` has no `layer` / `rope_embeddings` | transformers 5.x layout | Runtime shims in `prepare_trellis2_runtime()` + local HF snapshot routing |
| `No module named 'flash_attn'` during TRELLIS.2 | sparse backend defaults to flash_attn | Re-run `--install trellis2` (adds xformers) or set `SPARSE_ATTN_BACKEND=xformers` before inference |
| SkinTokens finalize `pip check` bpy platform | bpy cp39 wheel tag vs py3.11 | Allowed in `_PIP_CHECK_ALLOWLIST`; install continues + weight download |
| Rigging `No module named 'scipy'` | optional dep not in upstream requirements | Installer adds scipy; re-run `--install skintokens` |
| Qwen3 `pad_token_id` on talker config | JSON null + transformers 5.x | `patch_qwen3_tts_repo` sets defaults from `codec_pad_id` |
| Qwen3 finalize `accelerate==1.12.0` vs pin 1.15.0 | CVE fix forward | `patch_qwen3_tts_repo` relaxes pyproject; constraints pin 1.15.0 |
| Qwen3 RoPE `default` / `factor` | transformers 5.x dropped default RoPE | Runtime registers 4.x default compute (also reads Mimi `rope_parameters`); migrate stale `linear` → `default` |
| Qwen3 `AutoConfig` `_from_auto` | speech tokenizer forwards Auto* kwargs | Hub routing via `get_config_dict`/`PreTrainedModel`/`get_cached_module_file` only; strip `_from_auto` before nested load |
| Qwen3 `create_causal_mask` kwargs | upstream `input_embeds` / `cache_position` in talker + speech tokenizer | Installer rewrites both `modeling_qwen3_tts.py` and `modeling_qwen3_tts_tokenizer_v2.py` to `inputs_embeds` (drop `cache_position`) |
| Qwen3 `upsample` read-only | MimiModel property on transformers 5.27 | Keep `self.decoder = None` only (upsample/decoder_transformer are properties) |
| Qwen3 identical/wrong speech | TF4 Mimi encoder keys vs TF5 nesting; non-persistent rotary `inv_freq` zeroed/NaN after TF 5.27 load; TF5 `generate` passes `cache=` while Qwen forwards still take `past_key_values` (empty cache each step → ~0.24s “Thank you.”) | `WeightRenaming` + `decoder=None` + `reinit_qwen3_rotary_embeddings` + `apply_qwen3_transformers_cache_alias`; verify two sentences + Whisper |
| TRELLIS dense/sparse flash_attn | no torch 2.14 wheels; xformers.fmha broken (mslk stub) | Native SDPA defaults when only D20 shim/`import flash_attn` exists; do **not** install flash_attn shim into trellis2 venv |
| TRELLIS shim → `tuple.reshape` | SDPA shim makes `import flash_attn` succeed; dense expects tensor | `_flash_attn_importable` requires real `flash_attn_qkvpacked_func`; shims marked `_OGS_SDPA_SHIM` (legacy unmarked 1336eb1 bodies recognized by exact content) |
| GLB >30k tris via `ogs_tool` | shipped default was `100000` | `ogs_tool` + upstream script default `OGS_TRELLIS2_DECIMATION=30000` |
| TRELLIS RMBG `BiRefNet_config.py` 401 | `get_cached_module_file` still hit Hub | Route dynamic modules through local `models/hf_hub/*` snapshots |
| SkinTokens `flash_attn_func` / `flash_attention_2` | 2.7.4.post1 vulnerable; no 2.14 wheel; dtype mha_fwd | `flash_attn_policy=skip`; SDPA shims in site-packages + patch `tokenrig`/`skin_vae_model`/miche; force `attn_implementation=sdpa` |
| Installer dirty `build/` / egg-info | trailing slash after rstrip broke allowlist | Treat `build` and `build/` as benign; managed paths include prior installer edits |
| SkinTokens `LayerNorm` import | removed in diffusers 0.43 | `patch_skintokens_repo` maps `LayerNorm` → `FP32LayerNorm` |
| Unit tests import `attention_sdpa` without torch | module-level `import torch` | Lazy-import torch inside SDPA helpers |
| Stable Audio 401 on T5Gemma conditioner | `model_config.json` uses hub repo id | Local snapshot path rewrite in `stable_audio_util` |
| Kimodo 403 Meta-Llama | gated LLM2Vec encoder | Accept Llama license on HF or `TEXT_ENCODER_MODE=api`; `ogs_tool kimodo motion` preflight explains |
| Kimodo preflight misses cached encoder | D20 hub cache is `HF_HOME`, not `HF_HOME/hub` | Preflight searches managed cache roots + explicit `HUGGINGFACE_HUB_CACHE` |
| Stable Audio `invalid_wav` | non-PCM / float WAV | Upstream CLI writes 16-bit PCM WAV; validator allows 16/24/32-bit PCM |
| Blender 5.2 segfault in `prefs.refresh_devices()` (visible + headless) | Cycles CUDA enum → Intel Level Zero loader | Mesh postprocess / startup must **not** set `compute_device_type` or call `refresh_devices()` — splash-only prefs. Enumerate Cycles only when a real GPU render needs it. Use `studio.blender_force_headless: true` for `-b` |
| Visible Blender **5.2.1 LTS**: `AttributeError: 'Context' object has no attribute 'active_object'` on GLB export | After `read_factory_settings`, GUI `-P` context lacks `active_object`; bundled glTF `export.py` reads it | `postprocess_glb.py` wraps select/apply/export in `temp_override(active_object=…)`; headless `-b` already has the attribute |
| Visible export: `NoneType` has no `cursor_set` | After factory reset, `context.window` is also None; glTF calls `window.cursor_set('WAIT')` | Override also supplies `window_manager.windows[0]` and its `screen` |
| Visible Blender stays open after a `-P` error | Missing `--python-exit-code` | `studio.blender_argv` passes `--python-exit-code 1`; script `wm.quit_blender()` when not background |
| Startup warns: no `register` function | Blender 5.2 treats `BLENDER_USER_SCRIPTS/startup/*.py` as addons | `ogs_studio_startup.py` defines `register()` / `unregister()` (splash-only; no Cycles enum) |
| Segfault on exit in `wl_egl_window_destroy` (Wayland, signal 11) | Upstream Blender/GHOST Wayland teardown — even a probe that only opens/quits | **Not fixable in D20 Python.** Script writes `{out}.glb.ogs_done.json` with per-run id after exports; visible adapter salvages SIGSEGV (`-11`/`139`) only when that marker + fresh valid LODs match the run, then continues compression. Other nonzero exits / missing / stale / bad GLBs still fail. Track upstream fixes beyond **5.2.1 LTS**. |
| GLB >30k tris after TRELLIS.2 | decimation default + postprocess quad math | Batch budget / `OGS_TRELLIS2_DECIMATION`; Blender decimates triangle soups correctly |

Full CUDA/extension notes: `trellis-and-material-maker.md` § Installer strategies.

ComfyUI must listen on `127.0.0.1:8188` only. One GPU job at a time (file lock in `.ogs-cache/local-gpu/gpu.lock`).

## Studio visibility (Andrew / zoto)

Set in batch manifest `studio.visible_blender: true` (required for Andrew’s studio host — do not force headless there). **Blender 5.2.1 LTS** (and other 5.2.x): disable splash via `$BLENDER_USER_SCRIPTS/startup/ogs_studio_startup.py` with `register()`/`unregister()` (GUI mode must **not** pass `--factory-startup`) and again after `read_factory_settings` inside `postprocess_glb.py`; see `local_gpu/studio.py`. Visible `-P` overrides must include `active_object`, `window` (`windows[0]` when `context.window` is None), and `screen`. Visible launches pass `--python-exit-code 1` and the script quits the GUI when finished so the adapter does not hang. Do **not** enumerate Cycles devices in those paths — import/scale/decimate/export does not need them, and `refresh_devices()` after CUDA selection can segfault via Level Zero on mixed GPU hosts. On Wayland, post-exit `wl_egl_window_destroy` SIGSEGV is upstream: the adapter accepts it only with a matching `{out}.glb.ogs_done.json` run marker plus fresh valid LOD GLBs, then runs glTF-Transform compression.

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
| LoRA training (opt-in) | `ostris/ai-toolkit` (MIT) / `kohya-ss/sd-scripts` (Apache-2.0, v0.13.1) | `0ac1c820c2c5` / `88ff6b5391e8` |

## ComfyUI LoRAs (`.safetensors` only)

Place verified `.safetensors` LoRAs under `<install_root>/src/comfyui/models/loras/` (`setup_local_gpu.py --diagnose` flags any legacy `.ckpt`/`.pt`/`.bin` pickle files). Use `scripts/lora_workflow.py` and see `references/lora-pipeline.md` for single/stacked `LoraLoader` / `LoraLoaderModelOnly` templates (`flux_lora_concept.api.json`, `sdxl_lora_concept.api.json`, `turntable_lora_sheet.api.json`), curated presets (`references/lora-presets.json`), provenance requirements, and bespoke 10–20 frame art-bible training.

## Evolution

Telemetry: `pipeline-events.jsonl`. Proposals: `python3 skills/ai-asset-pipeline/scripts/evolve_pipeline.py path/to/pipeline-events.jsonl`