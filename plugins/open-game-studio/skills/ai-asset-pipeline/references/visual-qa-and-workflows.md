# D20 One-Command Workflows & Jev Automated Visual-QA Gate

Three composable, deterministic CLIs (also exposed as D20 MCP tools in `mcp/d20_mcp_server.py`) that take a game from hero asset generation through 1080p60 WebGL capture with a cheap **TypeSafe Jev vision visual-QA gate** at every visual checkpoint before burning frontier tokens or waiting on manual review.

---

## 1. Jev Automated Visual-QA Gate (`d20-visual-qa`)

- **CLI:** `python3 skills/ai-asset-pipeline/scripts/visual_qa_jev.py` (or `pnpm run d20:visual-qa ...` / `d20-visual-qa`)
- **MCP Tool:** `d20_visual_qa`
- **Auth:** Reads `JEV_API_KEY` (or `TYPESAFE_API_KEY` fallback) strictly from the environment — never via CLI flags, never logged, and stripped from all child processes (`hf_auth.strip_secret_env`).
- **Model & Header:** Pins `jev-1.14.0` (remaps `jev-latest` for images/Box) and sets `TypeSafe-Danger-Zone-Images: true` against `POST https://api.typesafe.ai/v1/systemone`.

### Mode A: Asset Pipeline Gate (`--mode asset`)

Compare a rendered GLB turntable / contact sheet against a locked style reference (e.g. `org1.jpg`), plus optional deterministic `<25k`-tri GLB budget verification:

```bash
python3 skills/ai-asset-pipeline/scripts/visual_qa_jev.py \
  --mode asset \
  --style-ref design/org1.jpg \
  --candidate turntable=artifacts/hero-assets/highland_hero/highland_hero_turntable_sheet.png \
  --glb artifacts/hero-assets/highland_hero/highland_hero_final.glb \
  --max-tris 24999
```

Flags and produces actionable `fix_instructions` for:
- `mesh_decimation_clean` — decimation holes, non-manifold tears, pinched bevels, collapsed thin parts
- `texture_clean` — texture speckles, UV seam bleeding, blotchy baked noise
- `props_grounded_parented` — floating/unparented props, disconnected limbs, hovering base
- `silhouette_matches_ref` — silhouette/proportion drift vs locked style reference
- `palette_material_match` — off-palette colors or mismatched roughness/metallic response
- `overall_quality` (`score` 0–3, ship floor `>= 2`) + `primary_defect_box` (`box`)
- Deterministic GLB triangle budget (`< 25,000` triangles)

### Mode B: Live Gameplay Gate (`--mode gameplay`)

Compare live Playwright WebGL frames (`hero_closeup`, `wide_shot`, `action_frame`, `hud_frame`) against the locked style reference and Ultra 60 fps visual rubric:

```bash
python3 skills/ai-asset-pipeline/scripts/visual_qa_jev.py \
  --mode gameplay \
  --style-ref design/org1.jpg \
  --frames-dir artifacts/capture-60fps/keyframes \
  --fps-report artifacts/capture-60fps/capture-report.json
```

Flags and produces actionable `fix_instructions` for:
- `style_palette_cohesion` — palette/material cohesion against the style reference
- `contact_shadows_grounded` — crisp grounded contact shadows without floating silhouettes
- `lighting_contrast_readability` — key/rim/fill contrast and figure-ground readability
- `foliage_environment_density` — balanced foliage and environment dressing density
- `tilt_shift_wide_shots` — miniature tilt-shift DoF framing on wide shots/sweeps without blurring the hero
- `ui_title_no_clipping` — zero HUD, title, or subtitle edge clipping or overlap
- `ultra_60fps_visual_bar` (`score` 0–3, ship floor `>= 2`) + `primary_defect_box` (`box`)
- Deterministic capture report checks (`fps >= 60`, zero console/page/network errors, software-GPU warning)

### Structured JSON Output & Exit Codes

```json
{
  "ok": true,
  "pass": false,
  "mode": "asset",
  "source": "live",
  "model": "jev-1.14.0",
  "score": 0.61,
  "threshold": 0.75,
  "rubric_score": 1.0,
  "findings": [
    {
      "id": "mesh_decimation_clean",
      "severity": "error",
      "category": "mesh_decimation",
      "score": 0.38,
      "threshold": 0.7,
      "summary": "Mesh decimation artifacts detected (holes, tears, or pinched geometry).",
      "fix": "Raise TRELLIS.2/Blender decimate floor or add WeightedNormal + Weld cleanup in postprocess_glb.py, then re-export under 25k tris without collapsing thin limbs/edges."
    }
  ],
  "fix_instructions": ["..."]
}
```

- Exit `0`: gate passed (or `--dry-run` valid)
- Exit `1`: gate failed — read `findings` and `fix_instructions` and loop back into the build
- Exit `2`: usage error, missing file, or missing `JEV_API_KEY` in live mode

### Offline Dry-Run & Mock Verification (CI-safe)

```bash
# Validate images & emit redacted System One payload (zero network, no API key)
python3 skills/ai-asset-pipeline/scripts/visual_qa_jev.py \
  --mode asset --style-ref design/org1.jpg --candidate sheet.png --dry-run

# Exercise full scoring, findings, and exit codes offline
python3 skills/ai-asset-pipeline/scripts/visual_qa_jev.py \
  --mode asset --style-ref design/org1.jpg --candidate sheet.png --mock --mock-verdict fail
```

---

## 2. Hero Asset Build CLI (`d20-hero-asset`)

- **CLI:** `python3 skills/ai-asset-pipeline/scripts/hero_asset_build.py` (or `pnpm run d20:hero-asset ...` / `d20-hero-asset`)
- **MCP Tool:** `d20_hero_asset_build`

Runs the complete local-GPU hero asset pipeline in one command:
1. **ComfyUI + optional `.safetensors` LoRA** (`--loras`, `--lora-preset`, `--workflow-template`, or `--concept-image` to reuse an approved concept)
2. **TRELLIS.2** image-to-3D GLB generation
3. **Blender 5.2.1 visible postprocess** (`<25k`-tri GLB default `24500`, hard cap `24999`, preserving no-splash startup with `register()`/`unregister()`, zero Cycles device enumeration, `temp_override(active_object, window, screen)`, Wayland `wl_egl_window_destroy` quit SIGSEGV salvage via `ogs_done.json`, and `gltf-transform` meshopt compression)
4. **Multi-angle Blender turntable render + contact sheet** (`render_turntable.py` using EEVEE/Workbench — never Cycles enumeration — composited into `<id>_turntable_sheet.png`)
5. **Optional Jev asset visual-QA gate** (`--run-qa --style-ref design/org1.jpg`)

```bash
# CLI syntax example only (reference case study — substitute the user's own asset ID, prompt, and style)
python3 skills/ai-asset-pipeline/scripts/hero_asset_build.py \
  --project . \
  --id <asset_id> \
  --prompt "<subject and style from the user's brief>, studio turnaround" \
  --lora-preset <preset_id> \
  --loras design/hero_loras.json \
  --max-tris 24500 \
  --style-ref design/org1.jpg \
  --run-qa
```

Use `--headless-blender` only when no display is available; keep default `--visible-blender` on `zoto`. Use `--dry-run` or `--mock` for zero-GPU CI checks.

---

## 3. Deterministic 60 fps WebGL Gameplay Capture CLI (`d20-capture-webgl`)

- **CLI:** `node skills/package-and-ship/scripts/capture_webgl_60fps.mjs` (or `pnpm run d20:capture-webgl ...` / `d20-capture-webgl`)
- **MCP Tool:** `d20_capture_webgl`

Captures fixed-step WebGL frames on real GPU Chromium (`--enable-gpu --ignore-gpu-blocklist`, never SwiftShader), encodes a 1080p60 H.264 MP4 via `ffmpeg` (optional `--nvenc`, `--tilt-shift`, `--subtitles` burn/soft-mux, `--audio` + `--loudnorm` `-14 LUFS`), extracts the 4 canonical Jev keyframes (`hero_closeup.png`, `wide_shot.png`, `action_frame.png`, `hud_frame.png`) + `poster.png`, and optionally chains straight into `d20-visual-qa --mode gameplay`:

```bash
node skills/package-and-ship/scripts/capture_webgl_60fps.mjs \
  --url http://127.0.0.1:5188 \
  --out artifacts/capture-60fps \
  --width 1920 --height 1080 --fps 60 --duration 12 \
  --tilt-shift \
  --audio artifacts/audio/intro-mix.wav --loudnorm \
  --subtitles artifacts/intro.srt --subtitles-mode burn \
  --style-ref design/org1.jpg \
  --run-qa
```

Loopback URLs (`127.0.0.1`, `localhost`, `[::1]`) only. All host secrets are stripped before launching `ffmpeg` or Playwright. Use `--dry-run` or `--mock` for offline CI verification.
