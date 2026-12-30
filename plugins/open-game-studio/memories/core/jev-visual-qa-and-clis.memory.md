---
id: "b4c9e21"
title: "Jev visual-QA gate and one-command D20 workflow CLIs"
description: "Run d20-visual-qa (MCP d20_visual_qa) automatically at asset turntable and live 60 fps WebGL checkpoints before frontier tokens; pairs with d20-hero-asset (<25k-tri Blender 5.2.1 visible pipeline) and d20-capture-webgl (1080p60 Playwright+ffmpeg capture)."
type: "core"
strength: 2
created: 2026-12-28
modified: 2026-12-28
source: "d20-issue-18-visual-qa-gate"
tags: [jev, visual-qa, local-gpu, webgl, blender, cli, mcp, quality-gate]
---

## Automatic Visual-QA Checkpoints

- **Asset gate (`d20-visual-qa --mode asset` / MCP `d20_visual_qa`):** Run automatically after every hero GLB + turntable contact sheet export (`d20-hero-asset` / `hero_asset_build.py`). Compares against locked style reference (e.g. `org1.jpg`), verifies `<25k` tris, and returns structured `pass`, `score`, `findings`, and `fix_instructions` (decimation holes/pinches, texture speckles, floating props, silhouette drift, off-palette materials).
- **Gameplay gate (`d20-visual-qa --mode gameplay` / MCP `d20_visual_qa`):** Run automatically after deterministic 1080p60 WebGL capture (`d20-capture-webgl` / `capture_webgl_60fps.mjs`) across `hero_closeup`, `wide_shot`, `action_frame`, and `hud_frame` keyframes. Checks style cohesion, contact shadows, lighting contrast, foliage density, tilt-shift on wide shots/sweeps, zero UI/title edge clipping, and 60 fps error-free capture report.
- **Security:** Reads `JEV_API_KEY` (or `TYPESAFE_API_KEY`) strictly from environment — never CLI flags, never logged, and stripped from all child processes (`strip_secret_env`). Use `--dry-run` or `--mock` for CI verification without secrets.
