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

MCP tools refuse paths outside `project_root`. ComfyUI binds **127.0.0.1** only.