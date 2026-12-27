# Changelog

## 1.2.0

- Sync from public `zotoio/D20` @ `2409a08d05485460380e2f6936e24611a8c399d9` (pre-tag; `v1.2.0` tag lands after merge): MCP (`mcp.json`), local GPU pipeline and OSV/PyTorch/flash-attn security hardening (D20 #10), child-process secret stripping and `scan_agent_surface.py`, release tooling (D20 #7), CRUX memories scaffolding, `d20-inception`, `d20-orchestrator`, and `skill-chain-orchestrator` skills (19 skills total), and skill-chains scripts.
- Federated marketplace install: Claude Code and Codex fetch pinned D20 releases (`d20-release-pin.json`); Cursor keeps the synced copy under `plugins/open-game-studio/`.
- Add `apply-d20-release-pin.mjs`, `generate-site-docs.mjs`, and `ensure-skill-wrappers.mjs`; generated `site/open-game-studio/` docs from upstream README.
- `/z-d20-inception`, `/z-d20-orchestrator`, and `/z-skill-chain-orchestrator` command wrappers and evals.

## 1.1.0

- First marketplace packaging of Open Game Studio from `zotoio/D20` commit `ba173fa0c33e132df7382851cfd3269fbbb776c0` (branch `cursor/expand-studio-library-b9eb`).
- Add `scripts/sync-upstream.mjs` for repeatable, idempotent sync from a D20 git commit or local checkout, with `upstream.json` source tracking.
- Register the plugin in Cursor, Claude Code, and Codex marketplace manifests.
- Add Cursor-format hook adapters so SessionStart / PreToolUse / PostToolUse security and context hooks run under Cursor hook events.
- Add `/z-<skill>` command wrappers and eval cases for each of the 16 skills.
- Preserve upstream security-guard PreToolUse behaviour, MIT license, SECURITY-REVIEW, and THIRD_PARTY_NOTICES.
