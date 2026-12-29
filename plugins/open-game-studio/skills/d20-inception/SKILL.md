---
name: d20-inception
description: D20 entry for template-guided, user-first game inception (no canned starter concepts or fixed genre menus). Ensures Zoto Spec System 0.10.0+ from zotoio/zoto-agents (install/upgrade), classifies complexity into Fast Track, Staged, or Full Studio build modes (recording build_mode, mode_reason, and mode_switch_history), elicits the user's own idea (or discovers it from their words via multi-select questions plus free-text other), defines the quick-win core loop (one verb, one goal, one feedback moment), obtains plan approval, and hands off to /z-spec-create and /z-spec-execute with identical release gates across all modes.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.5.0"
---

# D20 inception

Bridge **Open Game Studio** user-first discovery and quick-win framing (legacy stages **1–4** / refinement rungs **0–3**) with **Zoto Spec System** (template-guided interview → brief → approved plan → `/z-spec-create` → `/z-spec-execute`).

## Non-negotiable elicitation rules

- **Never propose or default to a canned example game concept.** Ask the user for their own idea first.
- **If the user has no idea yet**, help them discover one from their own interests, feelings, references, or constraints using **multiple-choice questions with multi-select allowed**, plus an optional free-text **other**. Build **every option from what the user already said**, never from a fixed genre or starter-idea list.
- **Quick win first:** capture the smallest playable core loop (**one verb, one goal, one feedback moment**) so the first build delivers an immediate **"try it now"** browser vertical slice.
- **Build modes & visibility:** run `node scripts/classify-build-mode.mjs --text "<brief>"` (scoring scope, mechanic count & novelty, asset needs, audio needs, multiplayer, campaign length, platform targets) to recommend **`Fast Track`** (`0–4`), **`Staged`** (`5–10`), or **`Full Studio`** (`11–18`). At inception start and every mode-relevant transition, display a brief note naming all three modes, which one was chosen and why, and how to switch (e.g. `"say 'switch to Full Studio'"`). Confirm the mode via multiple-choice with the recommended mode first, the others as options, plus free-text **other**. Capture `build_mode`, `mode_reason`, and `mode_switch_history` in the brief/handoff — log every mid-build escalation or de-escalation with reason. **Every mode passes the same release gates** (Fast Track skips stages, not quality).
- Existing example games and starter templates may be mentioned **only as clearly labelled reference case studies**, never offered as the starting idea.

## When to use

- User runs **`/D20-inception`** or asks to plan a game with specs before coding.
- User supplies either a **detailed brief** (fill gaps only), a **rough idea**, or **no idea yet** (user-derived discovery interview).

For immediate quick-win building without specs, keep using **`game-director`**.

## Step 0 — Ensure Spec System (install or upgrade)

Resolve **plugin root** as the D20 plugin directory (directory containing `plugin.json` at the repo root), then run:

```bash
node skills/d20-inception/scripts/ensure-spec-system.mjs --required 0.10.0
```

Default behavior **installs or upgrades** from **https://github.com/zotoio/zoto-agents** at pinned tag `v0.10.0` when missing/outdated. The script prints JSON including `message`, `installResult`, and `reloadRequired`.

- Tell the user what version is being installed and from which official URL.
- When `reloadRequired` is true, pause until the user reloads the host, then re-run the ensure script before continuing.
- Development override: `ZOTO_SPEC_INSTALL_SOURCE_DIR=/path/to/plugins/zoto-spec-system`.

## Step 1 — Host preconditions

If **`.zoto/spec-system/config.yml`** is missing in the **game workspace**, run **`/z-spec-init`** there.

## Step 2 — Run generic inception (plugin-relative template path)

From the **D20 plugin root** (where `plugin.json` lives), the template path is:

```text
skills/d20-inception/templates/d20-game-inception.template.yml
```

Load **`zoto-spec-inception`** from the installed Spec System plugin. Use **`node <specPluginRoot>/scripts/spec-run.mjs`** for all CLIs (no `pnpm` in the game repo).

Pass `--template` with the path above (absolute path = plugin root + segment). Optional seed brief from `$ARGUMENTS` or `@file`. Use `--resume` / `--save-session` for long interviews (`persistence.sessionArtifact` in the template).

## Step 3 — Plan approval

Before `/z-spec-create`, obtain explicit user approval of `artifacts/d20-inception-plan.md` (`execution.requiresPlanApproval`).

## Step 4 — Spec create, bind, execute

1. Write handoff JSON via `spec-inception-handoff` to `.zoto/spec-system/inception/d20-game-inception.handoff.json` (`--plan-approved`).
2. Run **`/z-spec-create`** with `@artifacts/d20-inception-brief.md` and `@.zoto/spec-system/inception/d20-game-inception.handoff.json`.
3. As soon as the spec folder exists under the workspace `specsDir`, bind inception to **that spec only**:

```bash
node <specPluginRoot>/scripts/spec-run.mjs spec-inception-bind -- \
  --handoff .zoto/spec-system/inception/d20-game-inception.handoff.json \
  --spec-dir <specsDir>/<yyyymmdd>-<game-slug>
```

Use `<specPluginRoot>` from the ensure-spec-system JSON (`pluginRoot` / installed path).

4. After the spec is **Ready for Review**, run **`/z-spec-execute`** on that spec path. Template stages and checkpoints come from `{specDir}/.zoto/spec-system/inception.spec-binding.json` — even in a **new chat/session** without re-attaching the handoff file.

## Refinement ladder referenced (legacy stages mapped)

| Stage / Rung | This command | Later |
| --- | --- | --- |
| 1. Pitch (Rung 0: Elicitation) | User-first interview (no canned concepts; multi-select + free-text `other` derived from user's words) | `game-director` |
| 2. Grey box (Rung 1: Quick-win vertical slice) | Smallest playable browser loop (`one verb, one goal, one feedback moment`) + **"try it now"** | `greybox-and-feel` |
| 3. Fun check (Rung 3: Objectives & clarity) | Success criteria & playtest check captured | `greybox-and-feel` |
| 4. Game feel (Rung 2: Core loop feel) | Feel priorities & starter `jsfxr` feedback captured | `greybox-and-feel` |
| 5–8. Content, art/audio, UX/mobile, polish/perf, intro video/release | Refinement-ladder execution guidance (Ultra 60 fps fallbacks, adaptive quality, adaptive audio, `zoto` intro, security scan, no Docker Hub publish) | `worlds-and-atmosphere`, `audio-and-music`, `package-and-ship`, … |

Source of truth: `skills/game-director/SKILL.md` §4.

## Progress

Use `TodoWrite` for: ensure/install spec system, validate template, interview, artifacts, plan approval, handoff, spec create, spec execute.