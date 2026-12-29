---
name: ai-asset-pipeline
description: Source, generate, slice, and validate 2D sprites, procedural PBR textures (Material Maker), local GPU 3D GLB/O-Voxel models (TRELLIS & TRELLIS.2), Blender headless meshes, live Blender MCP, img2threejs procedural Three.js props, and paid API assets (OpenAI GPT-Image, Gemini Image/TTS/Lyria, Tripo 3D, ElevenLabs) with strict cost-confirmation, model-license, and secret-handling rules. Includes grid_slice.py for sprite kits and find_loop_frame.py for seamless sprite animation loops. Use whenever a game needs generated art, PBR textures, 3D props, or asset slicing.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.4.0"
  repos: htdt/godogen, majidmanzarpour/threejs-game-skills, ahujasid/mcp-for-blender, img2threejs/img2threejs, microsoft/TRELLIS, microsoft/TRELLIS.2, RodZill4/material-maker
---

# AI & Procedural Asset Pipeline

Pick the asset source from the user's constraints (**"free / local only"**, a **budget**, or **"best quality"**):

1. **Check available keys first** (without exposing values): run `game-director/scripts/probe_credentials.mjs`.
2. **Confirm before any paid call:** State the per-asset and total estimated cost before triggering the first paid API request. If the user asked for free/local or keys are missing, use local tools, Blender `bpy`, or procedural Canvas/Three.js kits.
3. **Track every asset in the project's `README.md`** with real-world scene scale (`Size` column — generated 3D GLBs default to `1.0` tall with no real scale):

| Name | Description | Scene Size | Path | Source / Cost |
| --- | --- | --- | --- | --- |
| `hero` | stylized scout T-pose GLB | `1.8m tall` | `public/assets/models/hero.glb` | local / Blender |
| `icons` | 2x2 HUD item kit sliced | `128x128 px` | `public/assets/ui/sword.png` | GPT-Image / 2.2¢ |

## 1. Local & Zero-Cost Asset Paths

- **Blender headless (`blender -b -P make_prop.py`):** Best for mechanical/articulated 3D assets (turrets, vehicles, snap-together level kits, clean collision proxies, decimating or re-pivoting generated GLBs), exported with `bpy.ops.export_scene.gltf(filepath=..., export_format='GLB')`.
- **Live Blender (Blender MCP) and picture-to-code (img2threejs):** read `references/blender-mcp-and-img2threejs.md`. Use a headless script when one will do; it can be repeated and gives the agent less control over the computer.
- **Procedural kits:** Repeated props, decals, skyboxes, foliage (`engine-3d-threejs` + `@dgreenheck/ez-tree`), particle textures (`vfx-and-particles`), and `Tone.js` SFX (`audio-and-music`).
- **Local GPU generators (`microsoft/TRELLIS`, `microsoft/TRELLIS.2`, `godogen_assets`):** Read `references/trellis-and-material-maker.md` before installing (includes **Installer strategies** from zoto). **TRELLIS** (16 GB NVIDIA VRAM, Linux) and **TRELLIS.2** (24 GB NVIDIA VRAM — ideal on `zoto` RTX 4090 — native PBR O-Voxel meshes) generate high-craft 3D GLBs locally. Core code/weights are MIT, **but check sub-dependency licenses first** (`nvdiffrast` / JeffreyXiang `nvdiffrec_render` / `diffoctreerast` / `FlexiCubes` carry non-commercial research terms; TRELLIS.2 also loads `BiRefNet` with `trust_remote_code=True` and references Meta's gated DINOv3). Install via `scripts/setup_local_gpu.py` into the shared `~/.local/share/ogs-local-gpu` root — resume partial installs in place (never delete venvs); CUDA extensions need `--no-build-isolation` + build deps; companion decoder must sit under `microsoft/TRELLIS-image-large/ckpts/` for local loads. Run one GPU job at a time, keep Gradio on `127.0.0.1`, and budget game characters around `<= 30,000` triangles and `1024x1024` textures.
- **Local GPU batch (deterministic):** After user-approved `production-handoff.json`, run one manifest end-to-end:
  ```bash
  python3 skills/ai-asset-pipeline/scripts/ogs_asset_batch.py --project . --manifest .ogs-cache/batch.json --mock
  ```
  Or use **D20 MCP** (`mcp/d20_mcp_server.py`) for `d20_handoff_compile` → `d20_batch_await`. Read `references/mcp-local-setup.md` and `references/quality-presets.json` (prototype/web ≈30k tris; `uhd_production` desktop LOD0 can be much higher with LODs for web/mobile). Install via `scripts/setup_local_gpu.py` at pins in `references/upstream-pins.json`.
- **One-command Hero Asset Build (`scripts/hero_asset_build.py` / `d20-hero-asset`, MCP `d20_hero_asset_build`):** Chains ComfyUI (+ optional `.safetensors` LoRA) → TRELLIS.2 → Blender 5.2.1 visible postprocess (`<25k`-tri GLB export with no-splash, no-Cycles-enumeration, and Wayland quit SIGSEGV salvage) → multi-angle turntable contact sheet (`<id>_turntable_sheet.png`) → optional Jev asset visual-QA gate. Read `references/visual-qa-and-workflows.md`:
  ```bash
  python3 <this-skill-dir>/scripts/hero_asset_build.py \
    --project . --id hero_unit --prompt "stylized hero turnaround" \
    --max-tris 24500 --style-ref design/org1.jpg --run-qa
  ```
- **Mandatory Jev Automated Visual-QA Gate (`scripts/visual_qa_jev.py` / `d20-visual-qa`, MCP `d20_visual_qa`):** Run automatically after **every** GLB + turntable export **before** spending frontier tokens or waiting on manual review. Compares the turntable contact sheet against the locked style reference (e.g. `org1.jpg`) and verifies `<25k` tris, returning structured JSON (`pass`, `score`, `findings`, `fix_instructions`) flagging decimation holes/pinches, texture speckles, floating/unparented props, silhouette drift, or off-palette materials. Reads `JEV_API_KEY` from env only (`--dry-run` / `--mock` for CI):
  ```bash
  python3 <this-skill-dir>/scripts/visual_qa_jev.py \
    --mode asset --style-ref design/org1.jpg \
    --candidate turntable=artifacts/hero-assets/hero_unit/hero_unit_turntable_sheet.png \
    --glb artifacts/hero-assets/hero_unit/hero_unit_final.glb --max-tris 24999
  ```
  If `pass` is `false`, apply `fix_instructions` and re-run until green before escalating to a frontier model or human review.
- **ComfyUI LoRAs (consistent art direction, sheets, & 3D-ready turntables):** Read `references/lora-pipeline.md` and `references/lora-presets.json`. Supports single and stacked `LoraLoader` / `LoraLoaderModelOnly` nodes (`flux_lora_concept.api.json`, `sdxl_lora_concept.api.json`, `turntable_lora_sheet.api.json`), base-checkpoint compatibility checks (`flux2_klein`/`flux1`/`z_image_turbo`/`sdxl`), trigger-word merging, and curated style presets (`wool_felt_diorama`, `low_poly_handpainted`, `cel_shaded_ink`, `pixel_art_crisp`, `studio_turntable_3d`, `bespoke_art_bible`). Build, inspect, validate, or generate bespoke 10–20 frame art-bible training configs (`ostris/ai-toolkit` MIT or `kohya-ss/sd-scripts` Apache-2.0) via `scripts/lora_workflow.py`. **Mandatory rules:** `.safetensors` only (legacy `.ckpt`/`.pt`/`.bin` pickle formats are rejected everywhere) and mandatory provenance (`hf_repo` + 40-char `revision` SHA or `local_trained` + `sha256`, `base_model_version`, `license`) recorded in manifests and `batch-result.json`.
- **Procedural PBR textures & 3D painting (`RodZill4/material-maker`, MIT):** Author seamless `.ptex` procedural PBR materials (albedo/normal/roughness/metallic/AO) and batch-export headlessly via `material_maker --export`. Open trusted `.ptex` graphs only; see `references/trellis-and-material-maker.md`.
- **ACE-Step 1.5 music** integrates via the batch `music` stage (loopback client in `audio-and-music`).

### Hero-Quality First-Person Viewmodels (Mandatory Gate)

> **All hands or objects held by users must be super high quality.**

Whenever a game shows first-person hands, arms, tools, weapons, or held objects, prioritize hero asset fidelity — never ship placeholder boxes, capsules, or low-craft flat-shaded mitts:
- **Sculpted hands:** articulated palms, wrists, knuckles, and individual fingers built via high-craft Blender/TRELLIS.2 hero pipeline (staying clean under LOD/triangle budgets with crisp silhouette bevels).
- **Hero PBR maps:** full albedo (`SRGBColorSpace`), normal, roughness, metallic, and AO maps (`NoColorSpace`) authored in Material Maker / Blender / TRELLIS.2 with close-up texel density sized for first-person inspection.
- **Asset QA gate:** pass the turntable contact-sheet check through `visual_qa_jev.py --mode asset` (`d20-visual-qa`) specifically inspecting fingers, grips, seams, surface response, and held-object contact points before wiring into the viewmodel layer (`engine-3d-threejs`, `characters-and-animation`).

## 2. Sprite Kits & Animation Loops (Bundled Scripts)

- **Slice a generated 2x2 or 3x3 sprite kit into clean RGBA PNGs** (sanitized filenames, confined inside output dir):
  ```bash
  python3 <this-skill-dir>/scripts/grid_slice.py kit.png -o public/assets/ui/ --grid 2x2 --names "sword,shield,potion,helm"
  ```
- **Find the cleanest seamless loop frame in an exported frame sequence:**
  ```bash
  python3 <this-skill-dir>/scripts/find_loop_frame.py frames/ --skip 10 --min-gap 5
  ```
- **Small sprites & facing:** Generate bold readable silhouettes at `>= 128px` (or slice a kit), generate one horizontal facing and flip in-engine so left/right stay consistent, and trim transparent alpha haze (`alpha <= 16` → `0`) on transparent PNGs.

## 3. Paid API Workflows & Security Contract

Read `references/providers-and-blender.md` for provider model tables, batch pricing, Tripo 3D checkpointing, and headless Blender export templates.

**Mandatory security rules (from audit of upstream asset scripts):**
- **Env vars only — NEVER `--api-key` on CLI argv:** Passing secrets as command-line arguments leaks them in process lists (`ps`) and shell history.
- **HTTPS-only downloads & sanitized filenames:** Validate every provider-returned download URL uses `https://` and sanitize every server-returned `task_id` or key before building an output path (`path.resolve().relative_to(out_dir)`).
- **Never auto-source `~/.bashrc` / `~/.zshrc` inside agent scripts** in untrusted workspaces; rely on explicit environment variables injected by the user's shell or secrets manager.
- **Use checkpoints for multi-stage 3D jobs:** Record task IDs (never API keys or signed URLs!) and inspect the base GLB before spending credits on rigging/retargeting.
