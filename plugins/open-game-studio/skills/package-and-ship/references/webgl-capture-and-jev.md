# Deterministic 60 fps WebGL Capture and Jev Visual-QA Gate

Use when: capturing deterministic gameplay video or keyframes, or gating a visual checkpoint with Jev.

Script paths are relative to the `package-and-ship` skill folder. Run commands from the game project and prefix them with that folder.

## What the capture does

`scripts/capture_webgl_60fps.mjs` (`d20-capture-webgl`, MCP `d20_capture_webgl`):

- Steps frames deterministically at 1080p60 in Playwright on the real GPU (`--enable-gpu`, never SwiftShader).
- Encodes H.264 or NVENC MP4 with `ffmpeg`, with optional `--tilt-shift`, `--subtitles` and `--audio --loudnorm` (`-14 LUFS`).
- Extracts 4 keyframes (`hero_closeup`, `wide_shot`, `action_frame`, `hud_frame`) plus `poster.png`.
- Accepts loopback URLs only. Use `--dry-run` or `--mock` for offline CI checks.

## Automatic visual checkpoint rule

Run the cheap Jev visual-QA gate (`d20-visual-qa --mode gameplay` or MCP `d20_visual_qa`) at every live visual checkpoint (lighting lock, hero swap, playtest polish, intro video) **before** spending frontier tokens or waiting on manual review.

Feed any returned `findings` and `fix_instructions` straight back into the build loop until `pass: true`: contact shadows, lighting contrast, foliage density, tilt-shift on wide shots and sweeps, zero UI/title edge clipping, 60 fps errors.

Details: `../../ai-asset-pipeline/references/visual-qa-and-workflows.md`.

## Script

```bash
# Capture 1080p60 + keyframes, then chain the Jev gameplay gate
node scripts/capture_webgl_60fps.mjs \
  --url http://127.0.0.1:5188 --out artifacts/capture-60fps \
  --width 1920 --height 1080 --fps 60 --duration 12 \
  --tilt-shift --audio artifacts/audio/intro-mix.wav --loudnorm \
  --style-ref design/org1.jpg --run-qa

# Jev gate alone on extracted keyframes (reads JEV_API_KEY from env)
python3 ../ai-asset-pipeline/scripts/visual_qa_jev.py \
  --mode gameplay --style-ref design/org1.jpg \
  --frames-dir artifacts/capture-60fps/keyframes \
  --fps-report artifacts/capture-60fps/capture-report.json
```

Run `node scripts/capture_webgl_60fps.mjs --help` for every option.
