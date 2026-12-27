---
id: "1ffb7b9"
title: "D20 inception and Zoto Spec System"
description: "Use /D20-inception for spec-backed game planning; ensure Spec System 0.10.0+; inception template lives in the spec and /z-spec-execute replays it later."
type: "core"
strength: 1
created: 2026-12-27
modified: 2026-12-27
source: "d20-public-notes"
tags: [d20-inception, spec-system, zoto-agents, game-director]
---

## Workflow

- Start with **`/D20-inception`** (`skills/d20-inception/SKILL.md`). Provide a detailed brief or let the assistant guide you through complexity-scaled questions.
- D20 checks for the Zoto Spec System plugin and installs it from GitHub when missing. Requires **Spec System 0.10.0 or later**.
- After plan approval, inception artifacts are saved **inside that spec's directory**. **`/z-spec-execute`** follows the saved stages and review checkpoints automatically, including in a later session. Other specs are unaffected.

## Release coordination

- zoto-agents PR [#62](https://github.com/zotoio/zoto-agents/pull/62) and D20 PR [#9](https://github.com/zotoio/D20/pull/9) are merged; required zoto-agents tag **`v0.10.0`** is published.
- When D20 requires a newer spec-system version: merge and tag the spec system **before** merging the D20 change that depends on it.