# Inception interview

Use when: starting an inception (`/D20-inception`, or a request to plan a game with specs before coding).

## Starting points

The user supplies a **detailed brief** (fill gaps only), a **rough idea**, or **no idea yet** (a discovery interview derived from their own words). Elicitation rules: `../game-director/references/elicitation.md`.

For immediate quick-win building without specs, keep using `game-director`.

## Run generic inception

The template path, relative to the **plugin root** (where `plugin.json` lives), is:

```text
skills/d20-inception/templates/d20-game-inception.template.yml
```

1. Load `zoto-spec-inception` from the installed Spec System plugin.
2. Use `node <specPluginRoot>/scripts/spec-run.mjs` for all its CLIs (no `pnpm` in the game repo). `<specPluginRoot>` is `pluginRoot` in the JSON from `scripts/ensure-spec-system.mjs`.
3. Pass `--template` with the absolute path (plugin root + the path above).
4. Optional seed brief comes from `$ARGUMENTS` or `@file`.
5. For long interviews use `--resume` / `--save-session` (`persistence.sessionArtifact` in the template).

## Build mode in the interview

Classify with `node <plugin-root>/scripts/classify-build-mode.mjs --text "<brief>"`, which scores scope, mechanic count and novelty, asset needs, audio needs, multiplayer, campaign length, and platform targets: **Fast Track** (`0–4`), **Staged** (`5–10`), **Full Studio** (`11–18`).

Mode note, confirmation question, and switch logging: `../game-director/references/build-modes.md`. Capture `build_mode`, `mode_reason`, and `mode_switch_history` in the brief and handoff, and log every mid-build escalation or de-escalation with its reason.

## Refinement ladder (legacy stages mapped)

| Stage / Rung | This command | Later |
| --- | --- | --- |
| 1. Pitch (Rung 0: Elicitation) | User-first interview (no canned concepts; multi-select + free-text `other` derived from the user's words) | `game-director` |
| 2. Grey box (Rung 1: Quick-win vertical slice) | Smallest playable browser loop (one verb, one goal, one feedback moment) + **"try it now"** | `greybox-and-feel` |
| 3. Fun check (Rung 3: Objectives & clarity) | Success criteria and playtest check captured | `greybox-and-feel` |
| 4. Game feel (Rung 2: Core loop feel) | Feel priorities and starter `jsfxr` feedback captured | `greybox-and-feel` |
| 5–8. Content, art/audio, UX/mobile, polish/perf, intro video/release | Refinement-ladder execution guidance (Ultra 60 fps fallbacks, adaptive quality, adaptive audio, `zoto` intro, security scan, no Docker Hub publish) | `worlds-and-atmosphere`, `audio-and-music`, `package-and-ship`, … |

Source of truth for the rungs: `../game-director/references/refinement-ladder.md`.
