---
name: d20-orchestrator
description: Compose Open Game Studio and admitted external skills for prototype scaffolds versus UHD AAA production. AI agents use game-director and engine skills for design and vertical slices; after user-approved production handoff, call D20 MCP deterministic GPU batches only. Loads references phase-by-phase to save tokens.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.3.0"
---

# D20 Orchestrator (contained UHD AAA)

**AI phase:** elicit the user's own idea first (never a canned starter concept), ship the quick-win playable browser slice (`game-director`, engine skills), and advance through the early refinement rungs. **No local GPU** until the user approves `design/game-brief.md` and a `production-handoff.json`.

**Deterministic phase:** `d20_handoff_compile` → `d20_batch_start` → `d20_batch_await` (single blocking MCP call), or use the one-command workflow MCP tools:
- `d20_hero_asset_build` (`d20-hero-asset`) — ComfyUI (+ `.safetensors` LoRA) → TRELLIS.2 → Blender 5.2.1 visible `<25k`-tri GLB → turntable contact sheet → optional Jev visual-QA.
- `d20_capture_webgl` (`d20-capture-webgl`) — deterministic 1080p60 Playwright real-GPU WebGL capture → `ffmpeg` MP4 (+ tilt-shift/subtitles/audio hooks) → 4 canonical keyframes → optional Jev visual-QA.
- `d20_visual_qa` (`d20-visual-qa`) — cheap TypeSafe Jev vision gate (`--mode asset` and `--mode gameplay`) returning structured `pass`, `score`, `findings`, and `fix_instructions` before escalating to frontier review or human checkpoints.

Escalate to an AI agent only for creative direction or failures listed in `escalate` (or Jev visual-QA `fix_instructions`).

| Preset | Typical use | Character tris (desktop) | Web/mobile |
| --- | --- | --- | --- |
| `prototype` | jams, mechanics spikes | ~30k default | same |
| `standard` | polished demos | 60k + LODs | capped via LOD2 |
| `uhd_production` | showcase / AAA target | up to ~180k LOD0 | ship LOD1/2 in browser builds |

Read `references/mcp-local-setup.md` (in `ai-asset-pipeline`) for stdio MCP wiring. Read `references/uhd-aaa-compose.json` for skill order. For consistent art-direction LoRAs, stacked style + turntable workflows before `TRELLIS.2`, and `.safetensors`-only provenance rules in `production-handoff.json` (`art_direction.lora_preset`, `art_direction.loras`), read `skills/ai-asset-pipeline/references/lora-pipeline.md`. External skills must pass `d20_external_skill_check` before use.

**Decision routing:** for reproducible skill selection, stage gates, and design-space steering (1024-node gameplay×aesthetics×features graph), load `skills/skill-chain-orchestrator/SKILL.md`. Jev makes bulk decisions (including Box + images); LLMs only generate Jev feed; Opus/Astra-class models stay on qualitative human-interaction review.