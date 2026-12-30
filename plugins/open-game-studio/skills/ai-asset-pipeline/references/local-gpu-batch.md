# Local GPU Batch and Hero Asset Build

Use when: running an approved handoff end to end on a local GPU, building one hero asset, or installing the local tools.

Read as needed: `local-gpu-pipeline.md` (install, resume, symptom table, model pins), `local-gpu-security.md` (OSV notes, smoke commands), `mcp-local-setup.md` (D20 MCP), `quality-presets.json`, `upstream-pins.json`.

## Install

Install with `scripts/setup_local_gpu.py` (dry-run first) at the pins in `upstream-pins.json`, into the shared `~/.local/share/ogs-local-gpu` root. Resume partial installs in place; never delete venvs.

## Batch (deterministic)

After a user-approved `production-handoff.json`, run one manifest end-to-end:

```bash
python3 skills/ai-asset-pipeline/scripts/ogs_asset_batch.py --project . --manifest .ogs-cache/batch.json --mock
```

Or use **D20 MCP** (`mcp/d20_mcp_server.py`): `d20_handoff_compile` → `d20_batch_await`.

- Budgets come from `quality-presets.json`: prototype/web ≈30k tris; `uhd_production` desktop LOD0 can be much higher, with LODs for web/mobile.
- **ACE-Step 1.5 music** integrates through the batch `music` stage (loopback client in `audio-and-music`).
- Run one GPU job at a time. ComfyUI listens on `127.0.0.1:8188` only and Gradio stays on `127.0.0.1`.

## One-command hero asset build

`scripts/hero_asset_build.py` (`d20-hero-asset`, MCP `d20_hero_asset_build`) chains ComfyUI (+ optional `.safetensors` LoRA) → TRELLIS.2 → Blender 5.2.1 visible postprocess (`<25k`-tri GLB export with no-splash, no-Cycles-enumeration, and Wayland quit SIGSEGV salvage) → multi-angle turntable contact sheet (`<id>_turntable_sheet.png`) → optional Jev asset visual-QA gate. Full flags: `visual-qa-and-workflows.md`.

```bash
python3 <this-skill-dir>/scripts/hero_asset_build.py \
  --project . --id hero_unit --prompt "stylized hero turnaround" \
  --max-tris 24500 --style-ref design/org1.jpg --run-qa
```

## Script

`python3 <this-skill-dir>/scripts/ogs_asset_batch.py --help`, `python3 <this-skill-dir>/scripts/hero_asset_build.py --help`, `python3 <this-skill-dir>/scripts/setup_local_gpu.py --help`. Use `--dry-run` or `--mock` for zero-GPU CI checks.
