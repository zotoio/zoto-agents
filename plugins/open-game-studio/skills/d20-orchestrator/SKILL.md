---
name: d20-orchestrator
description: Compose Open Game Studio and admitted external skills for prototype scaffolds versus UHD AAA production. AI agents use game-director and engine skills for design and vertical slices; after user-approved production handoff, call D20 MCP deterministic GPU batches only. Loads references phase-by-phase to save tokens.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.5.0"
---

# D20 Orchestrator (contained UHD AAA)

## Build Modes & Visibility

Classify complexity first with `node scripts/classify-build-mode.mjs` (scoring scope, mechanic count & novelty, assets, audio, multiplayer, campaign length, platforms), and print a brief mode note at orchestration start and every transition/escalation naming all three modes, active mode + reason, and how to switch (e.g. `"say 'switch to Full Studio'"`):

| Mode | Score | Execution Topology |
| --- | --- | --- |
| **Fast Track** (`fast-track`) | `0–4 / 18` | Single agent straight to a polished, playable build (skips separate grey-box & early ladder stages) |
| **Staged** (`staged`) | `5–10 / 18` | Quick win first, then guided refinement ladder (Rungs 0–8) with playtest checkpoints |
| **Full Studio** (`full-studio`) | `11–18 / 18` | Multi-agent, multi-stage pipeline with parallel lanes (art, audio, systems, QA) |

**Every mode passes the same release gates** (`skills/game-director/references/production-gates.md`): visual QA (Jev gate), tests, locked 60 fps / Ultra default w/ fallbacks, adaptive quality (`@demos/quality`), mobile/touch support, `zoto` intro video & adaptive soundtrack, security scan (no Docker Hub publish), interactive mechanic onboarding & persistent Help Codex (`@demos/guidance` reference), and hero-quality first-person viewmodels (when hands/held objects exist). Fast Track skips stages, not quality. Log escalations and de-escalations mid-build via `scripts/classify-build-mode.mjs --switch` into `mode_switch_history`.

**AI phase:** elicit the user's own idea first (never a canned starter concept), select the build mode (`Fast Track` / `Staged` / `Full Studio`), and advance through the chosen flow. **No local GPU** until the user approves `design/game-brief.md` and a `production-handoff.json`.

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