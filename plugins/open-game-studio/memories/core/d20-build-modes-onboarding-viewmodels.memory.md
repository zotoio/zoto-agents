---
id: "c9f3a12"
title: "D20 v1.4.0 build modes, mechanic onboarding, and hero viewmodels"
description: "Classify games into Fast Track (0–4), Staged (5–10), or Full Studio (11–18) via scripts/classify-build-mode.mjs; all modes share identical release gates including @demos/guidance mechanic onboarding/Help Codex and hero-quality first-person viewmodels."
type: "core"
strength: 2
created: 2026-12-29
modified: 2026-12-29
source: "d20-v1.4.0-directives"
tags: [build-modes, fast-track, onboarding, help-codex, guidance, viewmodels, quality-gate, v1-4-0]
---

## Build modes (all share identical release gates)

- **Fast Track** (`fast-track`, `0–4 / 18`): single agent goes straight from idea to polished playable build, skipping separate grey-box and early ladder rungs.
- **Staged** (`staged`, `5–10 / 18`): quick-win slice first, then guided refinement ladder (Rungs 0–8) with playtest checkpoints.
- **Full Studio** (`full-studio`, `11–18 / 18`): multi-agent parallel lanes (art, audio, systems, QA) with explicit ownership and approved GPU handoff.
- Classifier & switch logger: `scripts/classify-build-mode.mjs` (7 dimensions: scope, mechanics/novelty, assets, audio, multiplayer, campaign, platforms). Unit tests: `scripts/test-build-mode.mjs`.
- Spec-system inception template (`d20-game-inception.template.yml`) captures `build_mode`, `mode_reason`, and `mode_switch_history` (escalations & de-escalations logged with reason).
- Fast Track skips stages, **not** quality: visual QA (Jev gate), tests, Ultra 60 fps w/ fallbacks, mobile/touch, `zoto` intro video & adaptive soundtrack, security scan (no Docker Hub publish), mechanic onboarding/Help Codex, and hero viewmodels all remain required.

## Mechanic onboarding & always-available Help Codex

- Every mechanic (environment management, guns/weapons, tools, movement, later unlocks) requires an interactive show-how on first intro/unlock (advances on real input, skippable, re-offers on struggle) plus a persistent Help Codex reachable on desktop (`H`/`?`/`F1`/button), touch (`>= 44×44px` safe-area button), and gamepad (`Select`).
- Reference implementation: **`@demos/guidance`** in `zotoio/D20-games` (`packages/guidance`).

## Hero-quality first-person viewmodels

- All hands or objects held by users must be super high quality: sculpted articulated hands (never boxy/capsule mitts), hero PBR materials (`SRGBColorSpace` albedo + linear data maps), a separate viewmodel layer with its own near plane and FOV, polished idle/move/action animations, and aspect-aware placement on mobile.
