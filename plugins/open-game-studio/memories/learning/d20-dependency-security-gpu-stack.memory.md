---
id: "8e010c7"
title: "D20 dependency security and GPU stack"
description: "Security scans cover planned installs, _bootstrap venv, and on-disk venv freezes; PR #10 merged PyTorch 2.16/2.14 fix-forward stacks; GPU pipeline follow-up fixes SkinTokens/TRELLIS.2/Qwen3-TTS/Stable Audio/Kimodo runtime gaps including TF4→TF5 Mimi encoder remaps and TRELLIS flash_attn shim isolation."
type: "learning"
strength: 2
created: 2026-12-27
modified: 2026-12-27
source: "d20-public-notes"
tags: [dependency-security, pytorch, comfyui, ace-step, trellis, gpu, snyk, local-gpu, qwen3-tts, flash-attn]
---

## Scan scope

- OSV scans must include **planned effective installs** (`scan_local_gpu_deps.py`), optional **`--scan-venvs`** (`pip freeze` per tool venv), and the **`venvs/_bootstrap`** Hugging Face helper (setuptools **84.1.0** pin).
- Count **`distinct_vulnerabilities`** (CVE/GHSA alias merge), not raw OSV record fan-out. Do not attribute ACE-Step advisory volume to tools that were not installed in the test root.
- Merge duplicate advisories; scan packages actually installed, not only lockfile names.

## Fix-forward GPU stack (post PR #10 / #14)

- **ComfyUI** stays on **torch 2.16.0** (OSV-clean on zoto). Other local-GPU tools use **torch 2.14.1+cu126** and **transformers 5.27.1** with checkout patches in `local_gpu/install/upstream_compat.py`.
- **Qwen3-TTS:** pin **accelerate 1.15.0**; Mimi-safe default RoPE shim (`rope_parameters`/`rope_scaling`); strip nested `_from_auto` before speech tokenizer load; rewrite `create_causal_mask` kwargs to `inputs_embeds` (drop `cache_position`); never wrap Auto*. Register TF4→TF5 `Qwen3TTSTokenizerV2Encoder` `WeightRenaming` (`encoder_transformer.*` / `encoder.layers*` / `downsample.*`); keep **`self.decoder = None`**. After import, **`apply_qwen3_transformers_cache_alias`** maps TF5 `generate`’s `cache=` onto Qwen `past_key_values` (without it every decode step gets an empty cache → ~0.24s). After `from_pretrained`, **`reinit_qwen3_rotary_embeddings`** repairs zeroed/NaN non-persistent `inv_freq`. Verify with two distinct sentences + Whisper via `qwen3_tts_cli` / `ogs_tool`.
- **SkinTokens:** bpy allowlist + scipy; LayerNorm→FP32LayerNorm; **skip** flash-attn 2.7.4.post1 — SDPA site-packages shims (`_OGS_SDPA_SHIM`) + patch `tokenrig`/`skin_vae_model`/miche; force `attn_implementation=sdpa`; never overwrite a real flash-attn install.
- **TRELLIS.2:** DINOv3 shims; dense+sparse **sdpa** when only the D20 flash_attn shim exists (`_flash_attn_importable` requires `flash_attn_qkvpacked_func`); **do not** install flash_attn SDPA shims into the trellis2 venv; remove marked **and** legacy unmarked (1336eb1 exact-content) shim **files** only; `ogs_tool` default `OGS_TRELLIS2_DECIMATION=30000`; HF routing via `get_config_dict` + `PreTrainedModel` + **`get_cached_module_file`** (RMBG local snapshot).
- **Installer reruns:** benign `build/` + egg-info; managed paths include SkinTokens `tokenrig.py`/`spec.py`/miche/michelangelo and Qwen modeling so prior installs migrate.
- **Tests:** `attention_sdpa` lazy-imports torch so system Python without torch can collect the suite.
- **OSV scanner:** theoretical `installed` summary skips bundled **ace_step** unless `venvs/ace_step` exists; `--scan-venvs` remains authoritative on zoto.
- **Stable Audio 3:** rewrite gated conditioner repo ids to local `small-sfx` paths when loading offline snapshots.
- **Kimodo:** local generation needs **Meta Llama 3** Hugging Face access for LLM2Vec; diagnose/`ogs_tool` preflight reports this — use `TEXT_ENCODER_MODE=api` when Llama is unavailable (no license bypass). Preflight searches the D20 hub cache (`HUGGINGFACE_HUB_CACHE`=`HF_HOME`) as well as `$HF_HOME/hub`.
- **pip check allowlist:** drop allowlisted diagnostic lines individually so an unrelated incompatibility still fails finalize.

## Unresolved / monitor

- **pillow 13.0.0 — GHSA-rr9w-vmjp-9cg9 (CVE-2026-137940):** advisory patched in **13.1.0**; PyPI still capped at **13.0.0** on 2026-12-27 — bump global pin to 13.1.0 once the wheel ships.
- **ComfyUI upstream transitives:** re-scan with `--scan-venvs` after installs.
- **ACE-Step 1.5 bundled:** separate optional venv; not part of default `setup_local_gpu.py` tools list.

## Hardware validation

- Re-validate on **Linux + RTX 4090** after installer/runtime changes: `setup_local_gpu.py --install` for affected tools, then `ogs_tool.py` smoke commands documented in `references/local-gpu-security.md`.