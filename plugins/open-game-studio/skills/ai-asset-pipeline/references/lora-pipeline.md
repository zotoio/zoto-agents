# ComfyUI LoRA Pipeline & Custom Art-Bible Training

First-class LoRA support for **consistent game art direction**, **character/prop sheets**, and **3D-ready studio turntables** ahead of `TRELLIS.2` — with strict **`.safetensors`-only**, **base-checkpoint compatibility**, and **license/provenance** guardrails.

---

## 1. Non-Negotiable Security & License Guardrails

1. **`.safetensors` only — legacy pickle formats are forbidden.**
   - Every LoRA referenced in a ComfyUI workflow, `production-handoff.json`, `batch-manifest.json`, or `<install_root>/src/comfyui/models/loras/` directory MUST end in `.safetensors`.
   - Legacy pickle formats (`.ckpt`, `.pt`, `.pth`, `.bin`, `.pkl`, `.pickle`, `.joblib`) are rejected at validation time (`local_gpu/lora.py`, `manifest.py`, `handoff.py`), flagged during `setup_local_gpu.py --diagnose`, and caught on edit by `hooks/post-edit-check.mjs`.
   - Never use `torch.load(..., weights_only=False)` or Python `pickle` on LoRA weights. Inspect metadata safely with header-only parsing:
     ```bash
     python3 skills/ai-asset-pipeline/scripts/lora_workflow.py inspect-safetensors /path/to/my_style.safetensors
     ```
2. **Mandatory provenance & license recording.**
   Every LoRA entry in `production-handoff.json` or `batch-manifest.json` MUST include a `provenance` object:
   - Hugging Face weight (`source: "huggingface"`): `hf_repo` (`owner/repo`), `revision` (**40-char commit SHA**, never `main`), `base_model_version`, `license`, and optional `sha256` / `url`.
   - Project-trained art-bible LoRA (`source: "local_trained"`): `base_model_version`, `license`, `training_run` (or `sha256` of the `.safetensors` file), and optional `dataset_frames` / `trainer` / `trainer_commit`.
   - The batch runner aggregates every used LoRA into `batch-result.json` (`lora_provenance`) and includes `workflow_template`, `lora_preset`, and `loras` in stage cache fingerprints. Export a Markdown table for the game's `README.md` or asset report via:
     ```bash
     python3 skills/ai-asset-pipeline/scripts/lora_workflow.py provenance-table --manifest batch.json
     ```
3. **Commercial base-model license inheritance.**
   A LoRA inherits the license constraints of the base checkpoint it runs on (and any model whose outputs were used to train it).
   - **Commercial-friendly defaults:** `FLUX.2 klein 4B` (Apache-2.0), `Z-Image-Turbo` (Apache-2.0), `SDXL 1.0` (CreativeML OpenRAIL++-M), `FLUX.1-schnell` (Apache-2.0).
   - **Non-commercial caution:** `FLUX.1-dev` carries the FLUX.1-dev Non-Commercial License — confirm license terms with the user before downloading or using `flux1`-dev LoRAs in commercial titles, and never mix non-commercial LoRA weights silently into a commercial project.
4. **No unapproved paid APIs & loopback-only local tools.**
   - All LoRA inference runs locally via ComfyUI (`127.0.0.1:8188`).
   - Optional local LoRA trainers (`ostris/ai-toolkit`, `kohya-ss/sd-scripts`) run via headless CLI by default; never expose training Web UIs on `0.0.0.0` or Gradio `--share`, and always save strictly as `.safetensors` (`--save_model_as=safetensors`).

---

## 2. Base Checkpoint Compatibility & ComfyUI Loader Nodes

D20 ships three dedicated LoRA ComfyUI API templates alongside the existing Z-Image and FLUX.2 klein workflows under `skills/ai-asset-pipeline/local_gpu/comfy_workflows/`:

| Template | Base Model Family (`base_model`) | Default Loader Node | Strength Controls | Best For |
| --- | --- | --- | --- | --- |
| `flux_lora_concept.api.json` | `flux2_klein` (FLUX.2 klein 4B + Qwen3 4B) | `LoraLoaderModelOnly` | `strength_model` | Stylized 2D concepts, prop/character sheets, palette-locked lookdev |
| `sdxl_lora_concept.api.json` | `sdxl` (SDXL 1.0 checkpoint) | `LoraLoader` | `strength_model` + `strength_clip` | Broad ecosystem of SDXL style/pixel/cel LoRAs needing CLIP + UNet adaptation |
| `turntable_lora_sheet.api.json` | `flux2_klein` (FLUX.2 klein 4B) | `LoraLoaderModelOnly` | `strength_model` | Isolated orthographic 3D-ready studio turntables on flat neutral backdrop before `TRELLIS.2` |
| `concept_z_image.api.json` | `z_image_turbo` | `LoraLoaderModelOnly` (injected) | `strength_model` | Fast Apache-2.0 concept drafts with Z-Image-compatible LoRAs |
| `style_flux_klein.api.json` | `flux2_klein` | `LoraLoaderModelOnly` (injected) | `strength_model` | Style edits and texture refinement with stacked LoRAs |

**Compatibility rules enforced by `local_gpu/lora.py`:**
- A LoRA's `base_model` (`flux2_klein`, `flux1`, `z_image_turbo`, `sdxl`) MUST match the workflow template's checkpoint family. Cross-architecture stacks (e.g. an `sdxl` LoRA into `flux_lora_concept.api.json`) fail validation immediately before GPU submission.
- **Single & stacked chaining:** `inject_lora_stack()` strips template placeholders, chains 1–N `LoraLoader` / `LoraLoaderModelOnly` nodes sequentially off the base `UNETLoader` / `CheckpointLoaderSimple` (and `CLIPLoader` when `LoraLoader` is used), rewires all downstream `MODEL` and `CLIP` inputs (e.g. `KSampler`, `CLIPTextEncode`), and appends deduplicated `trigger_words` to the positive prompt.
- **Recommended stacking cap:** Keep active stacks to **1–3 LoRAs** and keep combined `strength_model` around `0.9–1.35` to avoid fried textures or geometry drift (especially before `TRELLIS.2`).

---

## 3. Curated Style & Asset LoRA Presets

Curated presets live in `references/lora-presets.json`. Inspect them anytime:

```bash
python3 skills/ai-asset-pipeline/scripts/lora_workflow.py list-presets
```

| Preset ID | Art Direction | Recommended Template | Loader & Strength Range | Notes |
| --- | --- | --- | --- | --- |
| `wool_felt_diorama` | Tactile needle-felted wool, miniature stop-motion diorama, handmade stitch seams | `flux_lora_concept.api.json` | `LoraLoaderModelOnly`, `0.65–0.85` | Avoid flat plastic/glossy noise; pairs cleanly with `studio_turntable_3d` at `0.55–0.70` |
| `low_poly_handpainted` | Faceted low-poly forms, painterly diffuse brushwork, baked bevel highlights | `flux_lora_concept.api.json` | `LoraLoaderModelOnly`, `0.60–0.85` | Ideal for readable web/mobile silhouettes and stylized 3D props |
| `cel_shaded_ink` | Crisp ink linework, stepped 2–3 tone cel shading, graphic poster palette | `sdxl_lora_concept.api.json` | `LoraLoader` (`model 0.70–0.90`, `clip 0.65–0.85`) | Keep ink outlines restrained on `turntable_lora_sheet.api.json` so TRELLIS.2 albedo stays clean |
| `pixel_art_crisp` | Crisp nearest-neighbor pixel clusters, limited retro palette, zero anti-alias haze | `sdxl_lora_concept.api.json` | `LoraLoader` (`model 0.75–0.95`, `clip 0.70–0.90`) | Follow with `scripts/grid_slice.py` and nearest-neighbor downscale to native sprite size |
| `studio_turntable_3d` | Flat neutral backdrop, diffuse studio lighting, clean silhouette for `TRELLIS.2` | `turntable_lora_sheet.api.json` | `LoraLoaderModelOnly`, `0.55–0.80` | Stack **after** your style LoRA (`style 0.65` + `turntable 0.60`) before `image_to_3d` |
| `bespoke_art_bible` | Custom project LoRA trained on 10–20 approved game concept frames | `flux_lora_concept.api.json` | `LoraLoaderModelOnly`, `0.70–0.90` | Guarantees cohesive palette, materials, and silhouette grammar across an entire game |

Presets provide **prompt framing, stacking guidance, strength defaults, and training recipes** — they intentionally do **not** hardcode unverified third-party weight downloads. Supply your pinned `.safetensors` file (from Hugging Face with a verified 40-char commit SHA, or locally trained) in the handoff/manifest.

---

## 4. Wiring LoRAs into `production-handoff.json` & `batch-manifest.json`

### In `production-handoff.json` (project-wide art direction + per-asset overrides)

```json
{
  "schema_version": "1",
  "project_name": "felt-automata",
  "preset": "standard",
  "approved_by_user": true,
  "art_direction": {
    "lora_preset": "wool_felt_diorama",
    "loras": [
      {
        "name": "styles/felt_bible_v1.safetensors",
        "base_model": "flux2_klein",
        "loader": "LoraLoaderModelOnly",
        "strength_model": 0.75,
        "trigger_words": ["felt_bible_v1", "needle-felted wool diorama"],
        "provenance": {
          "source": "local_trained",
          "base_model_version": "FLUX.2-klein-4B (Apache-2.0)",
          "license": "Project-Internal / CC0-dataset",
          "training_run": "ai-toolkit-2026-12-felt-v1",
          "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
          "dataset_frames": 16
        }
      }
    ]
  },
  "asset_requests": [
    {
      "id": "lantern_golem",
      "kind": "prop_3d",
      "prompt": "brass clockwork lantern golem with stitched wool cloak",
      "workflow_template": "turntable_lora_sheet",
      "loras": [
        {
          "name": "utility/studio_turntable_flux2.safetensors",
          "base_model": "flux2_klein",
          "loader": "LoraLoaderModelOnly",
          "strength_model": 0.6,
          "trigger_words": ["3d studio turnaround", "flat neutral backdrop"],
          "provenance": {
            "source": "huggingface",
            "hf_repo": "example-org/flux2-studio-turntable-lora",
            "revision": "1111111111111111111111111111111111111111",
            "base_model_version": "FLUX.2-klein-4B (Apache-2.0)",
            "license": "Apache-2.0"
          }
        }
      ]
    }
  ]
}
```

When compiled via `compile_handoff_to_batch()` (or D20 MCP `d20_handoff_compile`), project-level `art_direction.loras` are stacked first and item-level `loras` append after them (de-duplicated by `name`, with item strengths overriding project defaults). See `examples/batch-lora-demo.mock.json` for a runnable mock batch example.

### Building & Validating Standalone ComfyUI Workflows

```bash
# Validate a manifest or handoff (checks .safetensors, base model match, provenance, and optional disk files)
python3 skills/ai-asset-pipeline/scripts/lora_workflow.py validate \
  --manifest skills/ai-asset-pipeline/examples/batch-lora-demo.mock.json

# Compile a ready-to-submit ComfyUI API JSON with stacked LoRAs and preset framing
python3 skills/ai-asset-pipeline/scripts/lora_workflow.py build-workflow \
  --template turntable_lora_sheet \
  --preset wool_felt_diorama \
  --positive "clockwork lantern beetle with stitched wool shell" \
  --loras loras.json \
  --out .ogs-cache/lantern_beetle.api.json
```

---

## 5. Training a Bespoke Art-Bible LoRA (10–20 Concept Frames)

When a game needs unmistakable visual cohesion across dozens of props, characters, and tiles, train a lightweight **art-bible LoRA** from **10–20 approved concept frames** (human-painted, Blender-rendered, or curated lookdev stills) using one of two security-reviewed, pinned open-source trainers (see `references/upstream-pins.json` under `lora_trainers`):

| Trainer | Upstream Pin | License | Best For | Safe Output Enforcement |
| --- | --- | --- | --- | --- |
| **`ostris/ai-toolkit`** | `0ac1c820c2c52ee21a0244e5e17569b06ad0b92d` | **MIT** | FLUX.2 klein / FLUX.1 / SDXL / Z-Image LoRAs from 10–20 images with YAML config (`python3 run.py config.yml`) | Native `.safetensors`; `push_to_hub: false`; `DISABLE_TELEMETRY=YES` |
| **`kohya-ss/sd-scripts`** | `88ff6b5391e89822d0463df8769591273d0d28b1` (v0.13.1) | **Apache-2.0** | Headless SDXL (`sdxl_train_network.py`) and FLUX (`flux_train_network.py`) LoRA training with `--run_control` JSON status and Post-Hoc EMA | Mandatory `--save_model_as=safetensors` (non-safetensors blocked by `hooks/lib/shell-rules.mjs`) |

### Dataset Preparation (10–20 Approved Frames)

1. Collect **10–20 cohesive PNG/WebP frames** (`1024x1024` or mixed aspect buckets) covering your game's hero materials, lighting, palette, and silhouette language — **never** include third-party copyrighted franchise art or unlicensed scrapes.
2. Put a matching `.txt` caption beside every image (`frame_01.png` + `frame_01.txt`) beginning with a **unique rare trigger token** (e.g. `d20_feltworld_v1`) followed by concise factual description of the subject only — omit descriptions of the constant art style so the LoRA absorbs the style into the trigger token.
3. Generate a starter config or CLI command safely with `lora_workflow.py`:

```bash
# Option A: ostris/ai-toolkit YAML config (MIT, headless CLI)
python3 skills/ai-asset-pipeline/scripts/lora_workflow.py train-config \
  --trainer ai-toolkit \
  --name d20_feltworld_v1 \
  --base-model flux2_klein \
  --dataset ./design/art-bible-frames \
  --trigger d20_feltworld_v1 \
  --steps 1200 \
  --rank 16 \
  --out .ogs-cache/train_feltworld.yml

# Option B: kohya-ss/sd-scripts headless command (Apache-2.0, v0.13.1)
python3 skills/ai-asset-pipeline/scripts/lora_workflow.py train-config \
  --trainer sd-scripts \
  --name d20_feltworld_v1 \
  --base-model sdxl \
  --dataset ./design/art-bible-frames \
  --trigger d20_feltworld_v1 \
  --steps 1200 \
  --rank 16
```

### Post-Training Checklist

1. Copy the resulting `.safetensors` into `<install_root>/src/comfyui/models/loras/styles/` (ComfyUI `models/loras/`).
2. Inspect the header and compute its SHA-256 digest:
   ```bash
   python3 skills/ai-asset-pipeline/scripts/lora_workflow.py inspect-safetensors --sha256 \
     ~/.local/share/ogs-local-gpu/src/comfyui/models/loras/styles/d20_feltworld_v1.safetensors
   ```
3. Record `source: "local_trained"`, `base_model_version`, `license`, `training_run`, `dataset_frames`, and `sha256` in `production-handoff.json` / `batch-manifest.json`.
4. Smoke-test 3–4 prompts at strengths `0.6`, `0.75`, and `0.9`, plus one `turntable_lora_sheet.api.json` → `TRELLIS.2` prop to verify silhouettes stay clean before running a full batch.
