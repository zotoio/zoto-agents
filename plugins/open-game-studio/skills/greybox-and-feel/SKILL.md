---
name: greybox-and-feel
description: "Prove a game is fun with flat boxes before spending effort on art, then tune how it feels: grey-box rules, seeded fixed-step simulation, balance bots, the user's fun check, mechanic onboarding, and numbers for jumps, dashes, hits, camera and screen shake. Use when starting a new game, building a grey box or prototype, when a game is boring or unfair, when controls feel stiff or floaty, or when hits feel weak."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.0"
  repos: seeconever/game-studio (workflow ideas), Donchitos/Claude-Code-Game-Studios
---

# Quick Win First, Then Core Feel & Clarity

This skill covers the **quick-win vertical slice** and the early refinement rungs (`Rung 1: Quick-Win Vertical Slice`, `Rung 2: Core Loop Feel`, and `Rung 3: Objectives & Clarity` — legacy stages 2–4 in `game-director`). Done means the user has played their own core loop in grey shapes and confirmed it is worth refining.

## Always-on rules
- The grey box is for the user's own idea. Never default to or pitch a canned starter concept.
- **Reference case study / technical fixture only:** the `--greybox` overlay rules (`src/game/sim.ts`) are placeholders. Replace them at once with the user's one-verb, one-goal, one-feedback-moment loop.
- No art, no models, no downloads until the user plays the core loop and confirms it is worth refining. Art hides a dull game for about two minutes.
- Rules and pictures stay apart: the rules never import the renderer, read a clock or call `Math.random()`.
- Change one thing at a time and keep the game playable after every step.
- Always include a screen shake switch, respect reduced motion, and never flash the full screen more than three times a second.
- Only the user passes the fun check. Never mark it as passed yourself.
- Mechanic onboarding and help (`@demos/guidance`) are required in every mode, including Fast Track.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Start a new game, grey box, quick win (Rung 1) | Strip to one verb, one goal, one feedback moment. Build in flat shapes at real scale. Give URL, controls and objective to try now | `references/greybox-rules.md`; 3D scaffold in `../engine-3d-threejs/references/scaffolding.md` |
| Controls stiff or floaty, hits weak, camera or shake (Rung 2) | Add feedback to the most frequent action first. Tune from the starting numbers. Use `jsfxr` for first sounds (`audio-and-music`) | `references/feel-numbers.md` |
| Level unfair, too easy or too hard | Run `idle`, `careful` and `greedy` bots over 40 seeds and fix each failed gate | `references/fun-check-and-bots.md`; run `node scripts/run_bots.mjs --help` |
| Game boring, goal unclear, fun check (Rung 3) | User plays three rounds. Ask 'did you want a fourth?' with multi-select options plus `other` | `references/fun-check-and-bots.md` |
| Mechanic introduced or unlocked, tutorial or help | Interactive show-how (real input, skippable, re-offers on struggle) plus a persistent Help Codex | `references/mechanic-onboarding.md`; gate in `../game-director/references/production-gates.md` |

## Done when
- The slice is playable end-to-end in the browser, restarts on one key in `< 1 s`, shows zero console errors, and the user has seen the 'try it now' moment.
- Controls respond cleanly, feedback hits clearly, and shake and reduced-motion toggles work.
- Bots pass the fairness gates, where the game has a rules module for them.
- The user said yes to the fun check, or `artifacts/game-progress.md` records it as **not done**.
- Every mechanic has a show-how and a Help Codex entry.
