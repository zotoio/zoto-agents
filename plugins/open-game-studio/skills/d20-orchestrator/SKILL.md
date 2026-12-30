---
name: d20-orchestrator
description: "Composes Open Game Studio and admitted external skills, separating prototype scaffolds from UHD AAA production with deterministic D20 MCP GPU batches. Use when the user asks for UHD or AAA showcase quality, a production handoff, local GPU hero assets (ComfyUI, TRELLIS.2, Blender), 1080p60 WebGL capture, d20_ MCP tools, admitting an external skill, or which skills and references to load in each phase."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.0"
---

# D20 Orchestrator (contained UHD AAA)

Routes a build between two phases: an AI phase (design and scaffolds with `game-director` and engine skills) and a deterministic phase (D20 MCP GPU batches after an approved production handoff). Done means each phase used only its own tools and every release gate still passes.

## Always-on rules

- Elicit the user's own idea first, never a canned starter concept. Then select the build mode (**Fast Track**, **Staged**, or **Full Studio**) and follow that flow.
- Every mode passes the same release gates. Fast Track skips stages, not quality.
- **No local GPU** until the user approves `design/game-brief.md` and a `production-handoff.json`. Without that approval, do not run the local GPU stack or claim it works.
- After the handoff, use D20 MCP deterministic GPU batches only.
- External skills must pass `d20_external_skill_check` before use.
- Load skills and references phase by phase to save tokens.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Start or re-scope a build | Run `node <plugin-root>/scripts/classify-build-mode.mjs`. Note the three modes, active mode, reason, and switch cue at start and every transition or escalation. Log switches with `--switch` into `mode_switch_history`. | `../game-director/references/build-modes.md` |
| Prototype scaffold or vertical slice | Stay in the AI phase: `game-director` plus engine skills. No GPU batches. Use the `scaffold` and `vertical_slice` phases. | `references/uhd-aaa-compose.json` |
| Know which skills or references to load | Follow skill order and `load` level for the current phase (`scaffold`, `vertical_slice`, `uhd_production`, `ship`). | `references/uhd-aaa-compose.json` |
| UHD AAA production handoff | Get approval, fill the handoff, pick the quality preset and art direction. | `references/production-handoff.md` |
| Run deterministic GPU batches, hero asset, capture, or visual QA | `d20_handoff_compile` → `d20_batch_start` → `d20_batch_await`, or a one-command workflow tool. Return to an agent only for creative direction or escalations. | `references/d20-mcp-batches.md` |
| Set up the D20 MCP server | Wire the stdio server before calling any `d20_` tool. | `references/mcp-local-setup.md`, `../ai-asset-pipeline/references/mcp-local-setup.md` |
| Use an external skill | Run `d20_external_skill_check`. Only human or security review adds admitted entries. | `references/external-skill-admissions.json` |
| Reproducible skill selection, stage gates, design-space steering | Load `skill-chain-orchestrator` (1024-node gameplay × aesthetics × features graph). Jev makes bulk decisions, including Box + images; LLMs only generate Jev feed; Opus/Astra-class models stay on qualitative human-interaction review. | `../skill-chain-orchestrator/SKILL.md` |
| Release or sign-off | Apply the shared gates, then `package-and-ship`. | `../game-director/references/production-gates.md` |

## Done when

- Build mode and switch history are recorded.
- Any GPU work ran after the user approved the brief and `production-handoff.json`.
- Batch results are reported from what actually ran, with escalations resolved.
- The shared release gates pass.
