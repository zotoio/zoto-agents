---
name: skill-chain-orchestrator
description: "Deterministic, evolving skill chains routed by TypeSafe Jev (Noul, Choice, Score, Box + images) over a seeded 1024-node gameplay, aesthetics and features design graph with entropy fractal edges, human steering and a novelty gate. Use when routing D20 phases, picking specialist skills, walking or steering design space, checking clone risk, running scripts/skill-chains, or wiring Jev, Ollama or OpenAI-compatible feeds."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.1"
---

# Skill Chain Orchestrator (Jev + Design Graph)

Owns **decision routing** for Open Game Studio: reproducible skill chains, build-mode routing, a **1024-node** design graph, and TypeSafe **Jev** as the bulk decision engine. Done means the chain ran with a reproducible fingerprint, novelty was cleared before art spend, and the next specialist skill is chosen.

The runtime lives at `<plugin-root>/scripts/skill-chains/` (shared across skills, not under this skill folder). Import surface: `<plugin-root>/scripts/skill-chains/index.mjs`.

## Always-on rules

- **Jev proposes; code promotes.** Confidence gates: `act | ask_human | deny | abstain`.
- Large language models only **generate the feed** Jev consumes (candidates, rubrics, compressed state). Opus, Astra, and other high-end models are reserved for **design and qualitative human-interaction review**.
- **Novelty gate:** bias walks and Jev feeds toward novel variants or complete breaks. High clone-risk Noul or low break Score → escalate qualitative review; no art spend.
- **The graph is internal routing space only.** Never show its labels to the user as a genre or starter-idea option list. Elicit the user's own idea first.
- Show `build_mode` (**Fast Track** / **Staged** / **Full Studio**), `mode_reason`, and the switch cue (e.g. `say 'switch to Full Studio'`) whenever a chain starts, changes stage, or escalates.
- Fast Track skips early stage separation, **not** release gates (Jev visual-QA, adaptive quality, mechanic onboarding and Help Codex, hero-quality viewmodels).
- Secrets come only from the environment (never a CLI `--api-key`). Fixture mode is the default.
- Confirm with the user before paid live Jev spend.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Run or inspect the skill chain | Run the `game-production` chain (fixture Jev by default). Read only what you need. | `references/architecture.md`; run `node <plugin-root>/scripts/skill-chains/cli.mjs --help` |
| Wire chains into `game-director` | After the user's idea and quick-win loop are recorded, orient on the graph, run the chain, persist memory, then continue phase skills. | `references/director-wiring.md`, `../game-director/references/elicitation.md` |
| Set or change build mode | Classify with `<plugin-root>/scripts/classify-build-mode.mjs`; record switches. | `../game-director/references/build-modes.md` |
| Check novelty or clone risk | Step `S02b_novelty_gate` decides clone risk, novelty path, and break strength before the branch Choice. | `references/novelty-gate.md`, `../game-director/references/novelty-and-tropes.md` |
| Explore the 1024-node design graph | `graph` for a summary, `walk` for a seeded entropy walk. | `references/design-graph.md` |
| Human steering of design space | `steer --memory <path>` to pin or reshape; never store secrets. | `references/design-graph.md` |
| Call Jev (Noul, Choice, Score, Box, images) | Use only verified fields. Live mode needs `TYPESAFE_API_KEY` or `JEV_API_KEY`; check with `node ../game-director/scripts/probe_credentials.mjs`. | `references/api-contract.md` |
| Generate or replay the LLM feed, choose model tiers, tune tokens | `--feed deterministic` offline; `--feed ollama` or `openai` live with `--feed-cache` for replay. | `references/architecture.md` |
| Reuse scores, boxes, or entropy for routing | Apply the reuse rule with its safeguard; quality safeguards always win. | `references/unconventional-rubrics.md` |
| Visual checkpoint (hero GLB turntable, 60 fps WebGL capture) | Run the Jev visual-QA gate (`d20-visual-qa` / MCP `d20_visual_qa`) before frontier qualitative review. | `references/director-wiring.md`; `../ai-asset-pipeline/scripts/visual_qa_jev.py` |
| "Bok", multipart upload, or another unsupported surface | Check documented gaps; do not invent APIs. | `references/gaps.md` |

## Novelty gate

- Runs as chain step `S02b_novelty_gate`, before the branch Choice and before any art spend.
- Commit to one path: novel variant, complete break, or hostile homage.
- A `deny` or `ask_human` outcome goes to the user or a high-end review. Never skip it.
- The user's **Avoid** list and explicit homage requests override; otherwise novelty wins.

## Done when

- The chain run or walk is reproducible (chain version, seed, memory snapshot, feed cache).
- Novelty is cleared, or escalated to qualitative review with art spend held.
- `ask_human` and `deny` gate outcomes were handled, not skipped.
- The active build mode and reason were shown, and any switch recorded.
