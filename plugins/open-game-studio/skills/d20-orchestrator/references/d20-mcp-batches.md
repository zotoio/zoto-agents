# D20 MCP deterministic batches

Use when: running GPU batches, a hero asset build, a WebGL capture, or visual QA after an approved production handoff.

## Batch run

`d20_handoff_compile` → `d20_batch_start` → `d20_batch_await` (single blocking MCP call).

## One-command workflow tools

- `d20_hero_asset_build` (`d20-hero-asset`): ComfyUI (+ `.safetensors` LoRA) → TRELLIS.2 → Blender 5.2.1 visible `<25k`-tri GLB → turntable contact sheet → optional Jev visual-QA.
- `d20_capture_webgl` (`d20-capture-webgl`): deterministic 1080p60 Playwright real-GPU WebGL capture → `ffmpeg` MP4 (+ tilt-shift/subtitles/audio hooks) → 4 canonical keyframes → optional Jev visual-QA.
- `d20_visual_qa` (`d20-visual-qa`): cheap TypeSafe Jev vision gate (`--mode asset` and `--mode gameplay`) returning structured `pass`, `score`, `findings`, and `fix_instructions` before escalating to frontier review or human checkpoints.

## Escalation

Escalate to an AI agent only for creative direction or failures listed in `escalate` (or Jev visual-QA `fix_instructions`).

## Setup

Stdio MCP wiring: `references/mcp-local-setup.md`.
