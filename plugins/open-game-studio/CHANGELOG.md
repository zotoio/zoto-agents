# Changelog

## 1.2.0

- Sync from public `zotoio/D20` @ `2c0bcb2ab714d4a7bb28c30556c6f89c5c738664` (includes D20 #18/#19 Jev automated visual-QA gate + `d20-visual-qa` / `d20-hero-asset` / `d20-capture-webgl` CLIs & MCP tools + `jev-visual-qa-and-clis` CRUX memory, D20 #17 first-class `.safetensors`-only ComfyUI LoRA support/presets/provenance, D20 #16 Wayland quit SIGSEGV salvage after valid visible Blender 5.2.1 export, D20 #14 local-GPU runtime/installer fixes for TRELLIS SDPA, Qwen3 TTS 5.27, Kimodo, RMBG, SkinTokens, and D20 #15 visible Blender 5.2.1 postprocess export + CRUX memory; previously `8ca7ccac`, pre-tag `v1.2.0` lands after release): MCP (`mcp.json`), local GPU pipeline and OSV/PyTorch/flash-attn security hardening (D20 #10), child-process secret stripping and `scan_agent_surface.py`, release tooling (D20 #7), CRUX memories scaffolding, `d20-inception`, `d20-orchestrator`, and `skill-chain-orchestrator` skills (19 skills total), and skill-chains scripts.
- Wire `"mcpServers": "./mcp.json"` in `.cursor-plugin/plugin.json` so Cursor discovers the `d20-open-game-studio` stdio MCP server when installed as a local or marketplace plugin.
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
