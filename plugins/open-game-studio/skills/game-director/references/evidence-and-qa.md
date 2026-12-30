# Evidence Verification & Jev Visual-QA Checkpoints

Use when: a visual checkpoint needs review (lighting lock, hero GLB swap, 60 fps gameplay, intro video), or before you claim a browser game is complete.

## Jev visual-QA gate (run before frontier review or manual sign-off)

Before spending frontier tokens or waiting on manual visual review at any visual checkpoint (Stage 5 lighting lock, Stage 6 hero GLB or turntable swap, Stage 8 60 fps gameplay and intro video), run the cheap **Jev visual-QA gate** (`ai-asset-pipeline/scripts/visual_qa_jev.py`, `d20-visual-qa`, or MCP `d20_visual_qa`). It reads `JEV_API_KEY` from the environment. Use `--dry-run` or `--mock` in CI.

```bash
# Asset checkpoint (post-ComfyUI / TRELLIS.2 / Blender <25k-tri GLB + turntable)
python3 ../ai-asset-pipeline/scripts/visual_qa_jev.py \
  --mode asset --style-ref design/org1.jpg \
  --candidate turntable=artifacts/hero-assets/hero/hero_turntable_sheet.png \
  --glb artifacts/hero-assets/hero/hero_final.glb

# Live gameplay checkpoint (post-Playwright 60 fps WebGL capture)
node ../package-and-ship/scripts/capture_webgl_60fps.mjs \
  --url http://127.0.0.1:5188 --out artifacts/capture-60fps \
  --style-ref design/org1.jpg --run-qa
```

Fix every item in `fix_instructions` and re-run until `pass: true` before escalating to frontier qualitative review or human sign-off.

## Evidence manifest for browser games

Before claiming a browser game is complete, declare the expected viewport and state captures in `artifacts/evidence.json` (see `references/evidence-manifest.md`). Capture them with `../package-and-ship/scripts/inspect_canvas.mjs`, then verify coverage:

```bash
python3 <this-skill-dir>/scripts/check_evidence.py ./my-game --manifest artifacts/evidence.json
```

## Adaptive-quality QA matrix

Record the three required profiles (low-end mobile, mid-range laptop, high-end Ultra) and check them against the release gate:

```bash
node <this-skill-dir>/scripts/check_adaptive_gate.mjs artifacts/adaptive-quality-qa.json
node <this-skill-dir>/scripts/check_adaptive_gate.mjs --print-template   # example matrix
```

Exit 0 means the gate passes. Exit 1 lists each failed check.

## Report

Report what actually ran, observed metrics, controls, local URL or build artifact, and any remaining limitations. Never substitute a completion claim for missing evidence.
