---
name: D20-inception
description: >-
  Plan a game with the D20 inception template (game-director stages 1–4) via Zoto Spec System,
  then hand off to /z-spec-create.
---

# D20-inception

Start a **spec-backed game plan** grounded strictly in **the user's own idea** — never a canned starter concept or fixed genre menu. Ensures **Zoto Spec System** (>=0.10.0) is installed or upgraded from zotoio/zoto-agents, elicits the user's idea (or helps discover it from their own interests, feelings, references, or constraints via multi-select multiple-choice questions + free-text `other` derived from what they already said), captures the **quick-win playable core loop** (**one verb, one goal, one feedback moment**), obtains plan approval, then guides `/z-spec-create` and `/z-spec-execute` along the refinement ladder.

## Usage

```
/D20-inception
/D20-inception "<your own idea, feeling, reference, or constraint>"
/D20-inception @design/notes.md
```

## Instructions

1. Load and follow **`d20-inception`** (`skills/d20-inception/SKILL.md`).
2. Run **`ensure-spec-system.mjs`** (install/upgrade) before any interview questions; resolve paths from the D20 plugin root.
3. Delegate template mechanics to installed **`zoto-spec-inception`** (never reimplement the engine in D20).
4. **Never propose or default to a canned example game concept.** Ask the user for their own idea first. When the user has no idea yet, build **multi-select** multiple-choice options (plus optional free-text `other`) strictly from what the user already said — never from a fixed genre/idea list.
5. **Classify and announce the build mode** at inception start and at transitions/escalations via `node scripts/classify-build-mode.mjs`. Name all three modes (**Fast Track**, **Staged**, **Full Studio**), the chosen mode and short score reason, and how to switch (e.g. `"say 'switch to Full Studio'"`). Record `build_mode`, `mode_reason`, and `mode_switch_history` in the inception brief/handoff. Offer the recommended mode first in **`askQuestion`**, the other two modes as options, plus free-text `other`. **All modes pass the same release gates** (including visual QA, tests, Ultra 60 fps w/ fallbacks, adaptive quality, mobile/touch, intro video & adaptive soundtrack, security scan, mechanic onboarding & persistent Help Codex, and hero-quality first-person viewmodels when applicable).
6. Use **`askQuestion`** for all user choices (with multi-select enabled for discovery and refinement questions).
7. Keep existing example games and templates clearly labelled as **reference case studies only**, never offered as the starting idea.

## Related

- `game-director` — quick-win vertical slice and guided refinement ladder after planning
- `/z-spec-create` — engineering spec from captured brief