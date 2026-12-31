# Changelog

## Unreleased

## 0.8.1 (2026-12-31)

- Plugin README opens with the token/speed rationale and quality floor.
- Canonical `botz-mcp` skill v11: `skill_feedback` records canary scores only. Promotion still needs paired-eval, A/B evidence, confirmation, then `skill_promote` or `skill_promotion_submit`.
- Advisory optimisation nudges: Cursor `sessionStart` / `sessionEnd` hooks suggest `/z-botz-optimize` after local usage thresholds, mention token and wall-time cost, and never auto-start generate. Opt out with `BOTZ_OPT_NUDGE_DISABLED=true` or `.botz/policy.json` `optimise_nudges: false`.
- Canary A/B steer: `preToolUse` matcher covers `skill_get`, `skill_get_compressed`, and `skill_resources_get`; paired `beforeMCPExecution` + `preToolUse` fires count as one sample-window event.

## 0.8.0 (2026-12-31)

- Marketplace, root README, and dialect manifests describe the local-first optimisation loop (token-efficiency intent, quality floor, local-only capture default). Cursor dialect lists `hooks` and `agents`. Claude/Codex hook mapping stays honest: Cursor-format hooks apply in Cursor.
- Plugin evals cover `botz-mcp` optimisation-loop mention without auto-mutate, `botz-optimize-skills`, `/z-botz-optimize`, capture/nudge fail-open hooks, and analysis-first `skill-optimizer-agent`.
- Convention wrapper `/z-botz-optimize-skills` exists beside the signed-off `/z-botz-optimize` command so template validation can find `z-<skill>`.
- New `botz-optimize-skills` skill: local-first token/speed analysis, confirmation-gated evolve/fork/request, and a promotion gate.
- New `skill-optimizer-agent`: read-only analysis delegate that waits for confirmation before any mutating optimisation.
- New `/z-botz-optimize` command: shortcut into `botz-optimize-skills` (`/z-botz-optimize`, optional skill name, `--since 7d`).
- New hooks: `record-tool-call` / `flush-session` (trace), `canary-steer`, `nudge-session-start`, and `nudge-session-end`. Default capture is **local-only**.
- `botz-mcp` client skill v10: session-trace telemetry (`metrics_session_*` opt-in remote), explicit `@canary` vs `@live`, `skill_feedback` score, `skill_promotion_submit`, and the `botz-optimize-skills` workflow. Dropped the CRUX decompress primer.

## 0.7.0 (2026-10-29)

- `botz-mcp` client skill v9: org/catalogue-first URIs (`botz://<org>/<catalogue>/skill|agent/<id>`, `/<org>/<catalogue>/skills|agents/<id>/v<N>`). `preferred_skill_uris` are canonical. `skill://`, `agent://`, `botz://skill/<id>` and `/skills/<name>` forms are deprecated (unique-only resolution, 301 over HTTP, ambiguity error otherwise).

## 0.5.0 (2026-10-29)

- Upgraded `botz-mcp` client skill to v7 and added `references/chained-workflows.md`:
  - Documented the canonical chained and batched agent loop: `search -> select -> use (get_compressed + batch resources) -> feedback -> evolve (targeted refinement) / fork (structural divergence) / create (net-new) -> select (@canary / draft) -> test -> rate (sampling/feedback) -> promote`.
  - Documented how draft versions created via `skill_evolve` enter canary A/B testing (`@live` vs `@canary`), how agent result scoring via MCP `sampling/createMessage` and `skill_feedback` automatically promotes high-performing `@canary` drafts to `@live`, and how admin clients can immediately promote via MCP `skill_promote` while non-admin clients use Console review.
  - Documented 24-hour rolling per-user and per-team generation quotas (default `10/24h`) and graceful read-only degradation.

## 0.4.0 (2026-10-29)

- Upgraded `botz-mcp` client skill to v6 covering all 7 MCP specification stages on `https://mcp.botz.ai/mcp`:
  - All 24 MCP tools with `outputSchema` (`SkillToolResponse`) + `structuredContent` and 5-field `ToolAnnotations`.
  - All 4 `@mcp.prompt` slash workflows (`/use_skill`, `/author_skill`, `/evolve_skill`, `/delegate_subagent`).
  - All 16 MCP resource URI templates including binary `BlobResourceContents` (`skill://{name}/illustration`), `resourceLinks` in tool responses, `completion/complete` autocomplete, `notifications/progress`, client `sampling/createMessage` & `roots/list` workspace detection, `notifications/resources/list_changed`, `BoundedMemoryEventStore` SSE resumability, and `swarm_run_completed` lifecycle cleanup.

## 0.3.0 (2026-10-26)

- Upgraded `botz-mcp` client skill to v5:
  - Added two-mode consumption: silent staging (`.botz/staged/<id>@<version>/<variant>/`) and persistent workspace/user installation (`skill_install`, `agent_install`) across Cursor, Claude Code, Codex (`.agents/`), and canonical layouts.
  - Documented RFC 6570 MCP resource templates (`skill://{name}@{version}/SKILL.md`, `SKILL.crux.md`, `resources/{+path}`, `bundle`, and `agent://` equivalents) with `ETag`/`sha256` immutable and TTL caching.
  - Documented batch `skill_resources_get(name, "*")`, `updates_check`, `skill_diff`/`agent_diff`, `requires` preflight, `.botz/policy.json`, and client-side secret redaction before `skill_request`/`agent_request`.

## 0.2.2

- Sync `botz-mcp` skill (v4) from `zotoio/botz-mcp`: reinforce preference for `skill_get_compressed` (and `agent_get_compressed`) which returns the default unified CRUX bundle incorporating the main skill/agent Markdown plus all `references/` and `scripts/` in a single call; document `skill_get(raw=true)` + `skill_resource_get` as the plain-Markdown alternative.

## 0.2.1

- Sync the `botz-mcp` skill from zotoio/botz-mcp: on 401, IDE clients re-run the GitHub sign-in; only headless/CI callers use a `bzt_` API key as an `Authorization: Bearer` header.
- Docs: IDE setup is URL + GitHub OAuth only; add a separate Headless / CI section.

## 0.2.0

- Move the plugin into zoto-agents from `zotoio/botz-mcp` (`marketplace/botz-skills/`, published there as 0.1.0).
- Connect to the hosted server: the MCP entry is now `botz` → `https://mcp.botz.ai/mcp` with OAuth sign-in. The `BOTZ_MCP_URL` / `BOTZ_TOKEN` env variables and the static `Authorization` header are gone.
- Add `.mcp.json` for Claude Code, the `/z-botz-mcp` command, and evals for the skill and command.
- Register the plugin in the Cursor, Claude Code, and Codex marketplaces.
