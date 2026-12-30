---
name: game-director
description: "Entrypoint for any request to design, build, upgrade, polish or ship a 2D or 3D game. Elicits the user's own idea first, picks a build mode (Fast Track, Staged or Full Studio), runs a playable quick-win refinement ladder, routes to specialist skills, and enforces the shared release gates (adaptive quality, mechanic help, viewmodels, intro video, security). Use for 'make a game', 'build a game', 'prototype', 'polish my game', 'ship it', 'release' or any broad game request."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.1"
  repos: Donchitos/Claude-Code-Game-Studios, majidmanzarpour/threejs-game-skills, gamedev-skills/awesome-gamedev-agent-skills, seeconever/game-studio (workflow ideas)
---

# Game Director

Own the end-to-end game outcome. Elicit the user's own idea, ship a playable quick win, climb the refinement ladder with the game playable at every rung, route work to specialist skills, and pass the same release gates in every build mode.

Use whatever file, shell, question, and delegation tools the host provides. Never assume client-specific slash commands or hook names.

## Always-on rules

1. **User-First Elicitation.** Never propose, invent, or default to a canned example game concept, starter idea, or fixed genre menu. Ask for the user's own idea. If they have none, use multiple-choice questions with **multi-select** and a free-text **other**, with options generated only from what they said.
2. **Quick win first.** Define the smallest core loop as **one verb, one goal, one feedback moment**. Ship a playable browser slice with a **"try it now"** moment, then keep the game playable after every rung.
3. **Build mode.** Classify the brief, show the mode note, confirm the mode with a question, and log every switch. **Fast Track skips stages, not quality.**
4. **Shared release gates in every mode.** Jev visual QA where present, clean build and tests, Ultra 60 fps default with fallbacks, **adaptive quality** (`@demos/quality`), mobile and touch support, `zoto` intro video with an adaptive soundtrack, security scan, mechanic onboarding and a Help Codex (`@demos/guidance`), and hero-quality first-person viewmodels when hands or held objects exist. Gate details: `references/production-gates.md`.
5. **Intro videos and soundtracks.** Every finished game gets a creative intro video captured on `zoto` GPU hardware with real mixed audio (never silent), and an adaptive soundtrack that responds to play (never a flat loop). See `references/standing-rules.md`.
6. **Security and approval.** Scan before shipping. Keep local servers on loopback. **No Docker Hub publish.** Never run a live publish without a passing dry-run and explicit user approval. Confirm before paid API calls and model downloads. See `references/security-and-cost.md`.
7. **Only the user passes the fun check.** Bots prove a game is fair, not fun.

## Build modes

| Mode | Score (/18) | Agents | Use when |
| --- | --- | --- | --- |
| **Fast Track** (`fast-track`) | `0–4` | Single agent, straight to a polished playable build | Single-screen loops, one-verb arcade builds, compact browser projects |
| **Staged** (`staged`) | `5–10` | Single agent; optional specialist splits after Rung 4 | Medium games with a few mechanics, 3D worlds, short campaigns |
| **Full Studio** (`full-studio`) | `11–18` | Parallel lanes for art, audio, systems, and QA | Large campaigns, online multiplayer, rigged characters, many systems |

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Blank or vague game request | Ask for the user's own idea, then discover it only from their words | `references/elicitation.md` |
| Idea is clear; need the quick-win contract | Record verb, goal, feedback moment, novelty path, and Avoid list in `design/game-brief.md` | `references/elicitation.md`, `references/novelty-and-tropes.md` |
| Choose, confirm, or switch the build mode | Run the classifier, confirm with a question, log the switch | `references/build-modes.md`; `node <plugin-root>/scripts/classify-build-mode.mjs --table` |
| Pick the engine and 2–4 libraries | Probe the machine, check licences, pick by the game, say what you left out | `references/stack-selection.md`; `node <this-skill-dir>/scripts/probe_hardware.mjs`, `node <this-skill-dir>/scripts/check_stack.mjs --list` |
| Security-scan a new library or dependency before adding it | Check the pinned commit and licence, scan for secrets and agent-surface risks, confirm loopback and CSP rules | `references/security-and-cost.md`; `node <this-skill-dir>/scripts/check_stack.mjs <library> --commercial`; `pnpm run scan-secrets` |
| Find the specialist skill for a need | Match the need to a skill and load it only when its phase starts | `references/skill-routing.md` |
| Advance a refinement rung or run a playtest checkpoint | Keep the build playable; checkpoint with the user; ask multi-select questions | `references/refinement-ladder.md` |
| Split work across agents (Full Studio) | Give each lane file ownership, typed contracts, and acceptance checks | `references/studio-roles.md` |
| Check a build against the shared release gates | Verify each gate with evidence, including the adaptive QA matrix | `references/production-gates.md`, `references/adaptive-quality.md`; `node <this-skill-dir>/scripts/check_adaptive_gate.mjs --help` |
| Mechanic show-how, Help Codex, or first-person hands | Apply the onboarding and viewmodel gates | `references/production-gates.md` (onboarding and viewmodel gates) |
| Prove a browser game works (captures, visual QA) | Declare evidence, capture, verify coverage, run the Jev gate at visual checkpoints | `references/evidence-and-qa.md`; `python3 <this-skill-dir>/scripts/check_evidence.py <game-dir> --manifest artifacts/evidence.json` |
| API keys, paid services, model licences, local servers, editor MCPs | Probe env presence only; get approval before spend, downloads, or live tools | `references/security-and-cost.md`; `node <this-skill-dir>/scripts/probe_credentials.mjs` |
| Standing studio rule wording (novelty, soundtrack, packages, security) | Apply the rule at the rung where it belongs | `references/standing-rules.md` |
| Spec-backed plan before building | Run the inception flow and hand off to the spec system | `../d20-inception/SKILL.md` |
| Packaging, intro video, butler, cache purge (Rung 8, on request) | Hand off to the ship skill; dry-run first, never Docker Hub | `../package-and-ship/SKILL.md` |

## Refinement ladder

Rung 0 Idea Elicitation → 1 Quick-Win Vertical Slice → 2 Core Loop Feel → 3 Objectives & Clarity → 4 Content & Levels → 5 Art Direction & Audio → 6 UX, Onboarding & Mobile → 7 Polish & Perf → 8 Intro Video, Security & Release. Each rung's checkpoint, done definition, and skill list is in `references/refinement-ladder.md`.

## Done when

- The build runs in the mode you chose and passes every shared release gate that applies, with evidence.
- `artifacts/game-progress.md` records `build_mode`, `mode_reason`, `mode_switch_history`, and each checkpoint answer.
- Skipped rungs, gates, and fun checks are named in the final report. Unconfirmed fun checks are marked **not confirmed**.
- The report states what actually ran, observed metrics, controls, the local URL or build artifact, and remaining limits. Never substitute a completion claim for missing evidence.
