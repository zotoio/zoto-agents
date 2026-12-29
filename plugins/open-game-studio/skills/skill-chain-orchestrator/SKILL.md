---
name: skill-chain-orchestrator
description: Deterministic yet evolving skill chains orchestrated with TypeSafe Jev (Noul, Choice, Score, Box + images). LLMs generate Jev feed only; Jev makes bulk decisions; high-end models reserved for design and qualitative human-interaction reviews. Includes a seeded 1024-node gameplay×aesthetics×features branching graph with entropy fractal edges and human steering. Use when routing D20 phases, selecting specialist skills, or steering design space.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.5.0"
---

# Skill Chain Orchestrator (Jev + Design Graph)

Own **decision routing** for Open Game Studio: reproducible skill chains, build-mode routing (`Fast Track` | `Staged` | `Full Studio` via plugin-root scripts/classify-build-mode.mjs), a **1024-node** multidimensional design graph, and TypeSafe **Jev** as the bulk decision engine. Large language models only **generate the feed** Jev consumes (candidates, rubrics, compressed state). Opus, Astra, and other high-end models are reserved for **design / qualitative human-interaction review**.

**Build-mode visibility:** include the active `build_mode`, `mode_reason`, and switch cue (e.g. `"say 'switch to Full Studio'"`) whenever a chain starts, transitions stages, or escalates. Fast Track skips early stage separation, **not** release gates (including Jev visual-QA, adaptive quality, mechanic onboarding & Help Codex, and hero-quality viewmodels).

**Novelty standing rule:** always bias walks and Jev feeds toward **novel variants or complete breaks** from existing games and pop culture (see `../game-director/references/novelty-and-tropes.md` and plugin-root scripts/skill-chains/novelty-steer.mjs). Saturated default cells are demoted; clone-risk Noul high or break Score low → escalate qualitative review, do not proceed to art spend.

## 1. Load Shared Runtime (not every reference)

Reusable code lives at plugin-root scripts/skill-chains/ (shared across skills; not under this skill folder):

```bash
node <plugin-root>/scripts/skill-chains/cli.mjs graph --seed d20-graph-v1
node <plugin-root>/scripts/skill-chains/cli.mjs walk --seed d20-graph-v1 --steps 5
node <plugin-root>/scripts/skill-chains/cli.mjs run --chain game-production
node <plugin-root>/scripts/skill-chains/cli.mjs run --chain game-production --feed ollama --feed-cache ./artifacts/feed-cache.json
node <plugin-root>/scripts/skill-chains/cli.mjs run --chain game-production --feed deterministic
```

Import surface: plugin-root scripts/skill-chains/index.mjs.

Read deeper only as needed:
- `references/architecture.md` — roles, evolution, token optimization
- `references/api-contract.md` — Jev / Box / images (no invented APIs)
- `references/gaps.md` — documented gaps (including “Bok” → Box)
- `references/unconventional-rubrics.md` — metric reuse + safeguards

## 2. 1024-Node Branching Matrix

First design graph: plugin-root scripts/skill-chains/dimensions.json.

| Axis | Size | Meaning |
| --- | --- | --- |
| Gameplay types | 16 | Genre / verb families |
| Aesthetics | 8 | Visual / mood languages |
| Features | 8 | Mode / persistence packs |

**16 × 8 × 8 = 1024** nodes. Edges combine local axis neighbors, **entropy-weighted fractal sibling jumps**, and optional **human steering** (pins, forbids, reshape bias, edge boost/suppress). Same seed → same graph fingerprint and walks.

> **Internal routing space only:** never present `dimensions.json` labels to the user as a fixed genre or starter-idea option list. Always elicit the user's own idea first (`game-director` §2) before orienting on the graph.

Human steer (persisted in local memory JSON — never secrets):

```bash
node <plugin-root>/scripts/skill-chains/cli.mjs steer --memory ./artifacts/chain-memory.json --pin 42 --reshape-gameplay 3
```

## 3. Skill Chain Contract

Default chain: plugin-root scripts/skill-chains/chains/game-production.chain.json.

| Layer | Owns |
| --- | --- |
| Deterministic code | Graph walk, gates, hashing, scaffolds, memory I/O, offline feed fallback |
| Cheap LLM (built-in Ollama / OpenAI-compatible) | Candidates, rubrics, state drafts for Jev; cached for replay |
| Jev System One | Noul / Choice / Score / **Box** (+ image assets) decisions |
| High-end LLM | **Original design** (short seed) + qualitative / human-interaction review — never token-heavy feed |

**Jev proposes; code promotes.** Confidence gates: `act | ask_human | deny | abstain`. Box act floor: confidence `>= 0.3` (`BOX_MIN_CONF`, matching splat-explode / presentation sandbox).

Fixture mode is default (no API key). Live mode requires `TYPESAFE_API_KEY` or `JEV_API_KEY` in the environment — never CLI `--api-key`.

```bash
node skills/game-director/scripts/probe_credentials.mjs   # includes TYPESAFE_API_KEY / JEV_API_KEY = SET|MISSING
```

## 4. Wire Into Game Director

1. After **user-first elicitation** (user's own idea + quick-win core loop captured in `design/game-brief.md`, novelty path recorded — never a canned starter concept), orient on the graph (`cli.mjs graph` / `walk`) using intent, innovation, and focus — novelty edge bias is on by default.
2. Run `game-production` chain (fixture or live): `S02b_novelty_gate` forces clone-risk / novelty-path / break-strength decisions before branch Choice.
3. When reuse signals set `escalateQualitativeReview` (including high clone-risk), call a **high-end** model for human-facing design review only — do not dump token-heavy generation onto Opus/Astra, and do not spend art until novelty is cleared.
4. Persist optimizer memory under `artifacts/chain-memory.json` so token use improves organically across sessions.
5. At every visual checkpoint (post-Blender `<25k`-tri hero GLB turntable or post-Playwright 60 fps WebGL capture), run the cheap **Jev automated visual-QA gate** (`ai-asset-pipeline/scripts/visual_qa_jev.py` / `d20-visual-qa` / MCP `d20_visual_qa`) before escalating to frontier qualitative review.
6. Continue phase skills from `game-director` / `d20-orchestrator` as usual.

## 5. Security

- No new npm dependencies for the runtime (Node built-ins only).
- Secrets only in env; memory store refuses `api_key` / `sk-` shaped payloads.
- Image / Box requests send `TypeSafe-Danger-Zone-Images: true` only when needed (dreamer-ready upstream feature — see gaps).
- Confirm before paid live Jev spend.
