# Architecture — Skill Chains + Design Graph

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

Nodes are cells in gameplay × aesthetics × features. Fractal structure is power-of-two clustering on each axis. Human steering is an overlay: it never mutates the seeded base weights in place; `withSteer` returns a new graph view with a new fingerprint.

## Evolution

`recordFeedback` updates per-question yield from Jev usage. `recordFeedUsage` tracks actual LLM feed/design tokens. Keys with repeated low confidence/act rate enter `pruneQuestionKeys`. `tokenBudgetMultiplier` (from innovation Score reuse + heavy feed pressure) drives `compressState`. Next chain run with the same memory + feed cache is still reproducible.
