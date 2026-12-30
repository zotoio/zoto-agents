---
name: ai-asset-pipeline
description: "Sources, generates, slices and validates game art: sprite kits and loops, PBR textures, local-GPU GLB models (TRELLIS, ComfyUI LoRAs), Blender, Blender MCP, img2threejs and paid APIs, with cost, licence and secret rules. Use when a game needs sprites, icons, textures, 3D props or hero hands and weapons, when the user says 'generate art', 'make a 3D model', 'slice this sheet' or 'free and local only', or works with .ptex, .glb or .safetensors files, GPT-Image, Gemini, Tripo or ElevenLabs."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.0"
  repos: htdt/godogen, majidmanzarpour/threejs-game-skills, ahujasid/mcp-for-blender, img2threejs/img2threejs, microsoft/TRELLIS, microsoft/TRELLIS.2, RodZill4/material-maker
---

# AI & Procedural Asset Pipeline

Gets 2D sprites, PBR textures, 3D models and other generated assets into a game, from local and zero-cost tools first and paid APIs only with consent. It is done when each asset is in the project, tracked with its source, cost and scale, and has passed its quality gate.

## Always-on rules

- **Confirm before the first paid asset API call:** state the per-asset and total estimated cost and get a yes.
- **Secrets come from environment variables only:** never on argv (`--api-key`), never printed, and never ask the user to paste a secret.
- **LoRAs are `.safetensors` only** (`.ckpt`/`.pt`/`.bin` are rejected), with licence and provenance recorded: `hf_repo` + 40-char `revision` SHA, or `local_trained` + `sha256`, plus `base_model_version` and `license`.
- **Check model licences separately from code** and show them to the user before downloading; TRELLIS and TRELLIS.2 pull non-commercial CUDA extensions.
- **Hero-Quality First-Person Viewmodels (mandatory gate):** all hands or objects held by users must be super high quality; never ship placeholder boxes, capsules or flat mitts.
- **Local tools stay on loopback** (`127.0.0.1`, never `--share`); run one GPU job at a time and never delete venvs or models.
- **Ask before connecting Blender MCP;** it runs any Python with the user's permissions. Prefer a headless script.
- **Track every asset** in the project's `README.md` with source/cost and real scene size.

## Workflow

1. Take the user's constraint: **free / local only**, a **budget**, or **best quality**.
2. Check which keys exist without exposing values: `../game-director/scripts/probe_credentials.mjs`.
3. Make one style-anchor image, get it approved, then reuse it as the reference for the whole family.
4. Generate with the matching row below, then run its gate and record the asset.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Choose a source; free or local only; record assets | Pick by constraint; use Blender `bpy` or procedural kits when free; add the README row | `references/asset-sourcing-and-tracking.md` |
| Slice a sprite/icon sheet; loop an animation | Slice 2x2 or 3x3 kits; pick the loop frame; flip for facing | `references/sprite-kits-and-slicing.md`; run `scripts/grid_slice.py --help`, `scripts/find_loop_frame.py --help` |
| Seamless PBR textures, `.ptex`, 3D painting | Author in Material Maker and export headlessly; trusted graphs only | `references/pbr-and-material-maker.md` |
| Image to 3D GLB on a local NVIDIA GPU | Check licences and VRAM; install; decimate to budget | `references/trellis-and-glb-budgets.md`, `references/trellis-and-material-maker.md`; run `scripts/check_glb_budget.py --help` |
| Run an approved handoff or one hero asset on the GPU | Dry-run or mock first; batch the manifest, or build with QA | `references/local-gpu-batch.md`, `references/local-gpu-pipeline.md`; run `scripts/ogs_asset_batch.py --help`, `scripts/hero_asset_build.py --help` |
| Install, repair or diagnose local GPU tools | Dry-run, install at pins, resume in place, diagnose | `references/local-gpu-pipeline.md`, `references/local-gpu-security.md`, `references/mcp-local-setup.md`; run `scripts/setup_local_gpu.py --help` |
| Consistent art direction, LoRAs, sheets, turntables, style training | Match base model family; record provenance; train from 10-20 approved frames | `references/lora-pipeline.md`; run `scripts/lora_workflow.py --help` |
| Work in an open Blender, or rebuild a picture as Three.js | Get a yes first; dry-run img2threejs; budget the result | `references/blender-mcp-and-img2threejs.md` |
| Paid images, voice, music or 3D | State cost, get a yes, keep keys in env, checkpoint 3D jobs | `references/paid-asset-apis.md`, `references/providers-and-blender.md` |
| First-person hands, tools, weapons, held objects | Sculpted hands, hero PBR maps, contact-point QA | `references/hero-viewmodel-assets.md` |
| Check a GLB turntable or gameplay frames | Gate against the locked style reference; fix and re-run until green | `references/visual-qa-gate.md`, `references/visual-qa-and-workflows.md`; run `scripts/visual_qa_jev.py --help` |

## Quick checks

Triangle budget: `<= 30,000` for game characters and `<= 5,000` for props; hero builds and the asset gate require `< 25,000`.

```bash
python3 <this-skill-dir>/scripts/check_glb_budget.py --max-tris 30000 public/assets/models/hero.glb
```

Run the visual-QA gate after every GLB + turntable export, before spending frontier tokens or waiting on manual review (`JEV_API_KEY` from env; `--dry-run` or `--mock` in CI):

```bash
python3 <this-skill-dir>/scripts/visual_qa_jev.py --mode asset \
  --style-ref design/org1.jpg --candidate turntable=<sheet.png> --glb <model.glb> --max-tris 24999
```

## Done when

- Every new asset has a `README.md` row (name, description, scene size, path, source/cost).
- Each exported GLB is within its triangle budget and its turntable passes the visual-QA gate (`pass: true`).
- LoRA and model licences and provenance are recorded and were shown to the user before download.
- Any paid call was confirmed with its cost first, and no secret appears in code, argv, logs or files.
- Held objects and hands pass the viewmodel gate before they are wired in.
