# Architecture — Skill Chains + Design Graph

Use when: running or inspecting the skill chain, generating or replaying the LLM feed, choosing model tiers, or tuning token use.

## Script

The runtime is shared code at `<plugin-root>/scripts/skill-chains/` (not under this skill folder); import surface `<plugin-root>/scripts/skill-chains/index.mjs`.

```bash
node <plugin-root>/scripts/skill-chains/cli.mjs graph --seed d20-graph-v1
node <plugin-root>/scripts/skill-chains/cli.mjs walk --seed d20-graph-v1 --steps 5
node <plugin-root>/scripts/skill-chains/cli.mjs run --chain game-production
node <plugin-root>/scripts/skill-chains/cli.mjs run --chain game-production --feed ollama --feed-cache ./artifacts/feed-cache.json
node <plugin-root>/scripts/skill-chains/cli.mjs run --chain game-production --feed deterministic
```

Run `node <plugin-root>/scripts/skill-chains/cli.mjs --help` for commands, flags, and environment variables.

## Skill chain contract

Default chain: `<plugin-root>/scripts/skill-chains/chains/game-production.chain.json`.

| Layer | Owns |
| --- | --- |
| Deterministic code | Graph walk, gates, hashing, scaffolds, memory I/O, offline feed fallback |
| Cheap LLM (built-in Ollama / OpenAI-compatible) | Candidates, rubrics, state drafts for Jev; cached for replay |
| Jev System One | Noul / Choice / Score / **Box** (+ image assets) decisions |
| High-end LLM | **Original design** (short seed) + qualitative / human-interaction review — never token-heavy feed |

**Jev proposes; code promotes.** Confidence gates: `act | ask_human | deny | abstain`. Box act floor: confidence `>= 0.3` (`BOX_MIN_CONF`, matching splat-explode / presentation sandbox).

Fixture mode is default (no API key). Live mode (`--live`) requires `TYPESAFE_API_KEY` or `JEV_API_KEY` in the environment — never CLI `--api-key`.

```bash
node skills/game-director/scripts/probe_credentials.mjs   # includes TYPESAFE_API_KEY / JEV_API_KEY = SET|MISSING
```

## Security

- No new npm dependencies for the runtime (Node built-ins only).
- Secrets only in env; the memory store refuses `api_key` / `sk-` shaped payloads.
- Image / Box requests send `TypeSafe-Danger-Zone-Images: true` only when needed (dreamer-ready upstream feature — see `references/gaps.md`).
- Confirm before paid live Jev spend.

## Goals

1. **Deterministic yet evolving** — a chain version + seed + memory snapshot fingerprints a run; evolution is append-only feedback into optimizer/steer memory.
2. **Jev bulk decisions** — Noul, Choice, Score, Box (+ images) via TypeSafe System One.
3. **LLM feed** — built-in OpenAI-compatible / Ollama adapter authors candidates, rubrics, and compressed state; deterministic templates remain the offline/test fallback. Feeds are **cached/recorded** for replay.
4. **Token optimization** — Jev + actual LLM feed usage tracked; yield tracking prunes low-signal questions and compresses state over time.
5. **Unconventional rubrics** — reuse scores/boxes/entropy for routing budgets with hard safeguards.
6. **High-end for design + review** — Opus/Astra/etc. for `original_design` (short authorship) and `qualitative_review` / `human_interaction` / `design_review`. **Never** token-heavy feed generation.
7. **Novelty-first** — steer to novel variants or complete breaks from existing games / pop culture.

## Data flow

```
      intent + innovation + focus
            │
            ▼
   high-end original_design (short JSON seed, cached)
            │
            ▼
   cheap LLM feed (Ollama/OpenAI-compatible, cached) ──► System One questions + state
   └─ deterministic templates when --feed deterministic / no creds
            │
            ▼
        Jev (propose) ──► typed answers + confidence + usage
            │
            ▼
   code gates (act|ask_human|deny|abstain) + rubric reuse signals
            │
            ├─► advance 1024-node graph (entropy walk ⊕ Choice ⊕ novelty bias)
            ├─► load next D20 skill
            └─► optional high-end qualitative review
```

## LLM adapter

- OpenAI-compatible `POST {baseURL}/chat/completions` (Ollama default `http://127.0.0.1:11434/v1`).
- Env: `D20_LLM_PROVIDER`, `D20_LLM_BASE_URL` / `OPENAI_BASE_URL` / `OLLAMA_HOST`, `D20_LLM_API_KEY` / `OPENAI_API_KEY`, `D20_LLM_MODEL`, `D20_LLM_DESIGN_MODEL`, `D20_LLM_FEED_CACHE`.
- `auto` without credentials → deterministic templates (CI-safe). `--feed ollama|openai|llm` enables live feed.
- Cache key fingerprints model + role + draft; replay skips the network and keeps runs stable.

## 1024-node matrix

Axes, edges, walks, and human steering: `references/design-graph.md`.

## Evolution

`recordFeedback` updates per-question yield from Jev usage. `recordFeedUsage` tracks actual LLM feed/design tokens. Keys with repeated low confidence/act rate enter `pruneQuestionKeys`. `tokenBudgetMultiplier` (from innovation Score reuse + heavy feed pressure) drives `compressState`. Next chain run with the same memory + feed cache is still reproducible.
