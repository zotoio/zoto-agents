# D20 Local MCP (stdio)

## Install root (shared across demo repos)

**Default:** `~/.local/share/ogs-local-gpu`

Used by the **manual installer**, **runtime adapters**, and **plugin MCP** (root `mcp.json` does **not** set `OGS_LOCAL_GPU_ROOT`, so all paths match).

Override only with `export OGS_LOCAL_GPU_ROOT=/custom/path`.

## Agent Plugins v1.1.0 discovery

Clients load **`mcp.json`** at the plugin root (spec §6). `${PLUGIN_ROOT}` points at the D20 plugin checkout; game/demo repos still pass their own `project_root` in tool calls.

## Local GPU install + diagnose

```bash
python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py --dry-run
python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py
# Resume without wiping an existing tree (e.g. after a partial zoto install):
python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py --install trellis2 skintokens kimodo qwen3_tts stable_audio_3
python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py --diagnose   # exit 1 on hard failures; gated HF = warnings
```

Strategies for CUDA extensions, companion decoder paths, venv reuse, and failure isolation live in `local-gpu-pipeline.md` and `trellis-and-material-maker.md` (Installer strategies). Never delete `venvs/` or re-download present models; never accept gated HF licences for the user.

Optional: `OGS_VERIFY_HF_PATHS=1 pnpm run test:scripts` confirms every pinned `hf_hub_download` path exists on the Hub.

## Security

MCP tools refuse paths outside `project_root`. ComfyUI binds **127.0.0.1** only. `d20_capture_webgl` refuses non-loopback URLs. `d20_visual_qa` reads `JEV_API_KEY` (or `TYPESAFE_API_KEY`) strictly from the environment and never exposes or forwards secrets into child processes (Blender, ComfyUI, TRELLIS.2, Playwright, `ffmpeg`, or batch jobs).

## Available MCP Tools (`d20-open-game-studio`)

- `d20_handoff_validate` / `d20_handoff_compile` / `d20_batch_start` / `d20_batch_await` — deterministic local-GPU batch orchestration
- `d20_workflow_compose` / `d20_workflow_execute` / `d20_external_skill_check` — phase skill composition & admission checks
- `d20_visual_qa` — cheap Jev vision visual-QA gate (`asset` and `gameplay` modes, plus `dry_run` / `mock`)
- `d20_hero_asset_build` — one-command ComfyUI (+ `.safetensors` LoRA) → TRELLIS.2 → Blender 5.2.1 visible `<25k`-tri GLB + turntable contact sheet (+ optional Jev QA)
- `d20_capture_webgl` — deterministic 1080p60 Playwright real-GPU WebGL capture + `ffmpeg` MP4 encode (tilt-shift/subtitles/audio hooks) + 4 canonical keyframes (+ optional Jev QA)