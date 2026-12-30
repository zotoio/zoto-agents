# Gaps & Naming Notes

Use when: asked about "Bok", or another surface the runtime may not support.

## “Bok” → Box

Andrew’s brief says *“Jev including Bok and images”*. Across TypeSafe docs and Andrew’s wyvern8 repos (`jev-feature-demo`, `agent-sdk-jev-presentation`, Botz/zoto-agents references), there is **no API or product named Bok**.

The matching TypeSafe primitive is **Box** (image localization: `top`/`bottom`/`left`/`right` + `confidence`). This plugin implements **Box**, documents the naming gap here, and does **not** invent a Bok client.

If a separate Bok surface appears later, add it behind a verified contract — do not guess.

## Other gaps

| Topic | Status |
| --- | --- |
| Live Jev in CI | Not required; fixtures cover paths. Live needs `TYPESAFE_API_KEY`. |
| Official JS SDK in-plugin | Skipped for Node 20 + zero-dep policy; raw client mirrors presentation server. |
| Multipart image upload | JSON `data_base64` supported; multipart `part` not implemented in the thin client (gap). |
| img2threejs `--decider jev` | Existing D20 note: leave off unless spend approved; separate from this skill-chain runtime. |
| botz-mcp Jev quality gates | Referenced in presentation slides; not vendored into D20 (integrate later via Botz if needed). |
| Live LLM feed in CI | Not required; `--feed deterministic` / auto-without-creds uses templates. Live: `--feed ollama|openai` + `D20_LLM_*` / `OPENAI_*` / `OLLAMA_HOST`. |
| Native Ollama `/api/chat` | Adapter uses OpenAI-compatible `/v1/chat/completions` (Ollama supports this). Native schema endpoint not wrapped. |
