# Changelog

## 1.3.0

- Sync from public `zotoio/D20` @ `fd735fb083c68c57e609ea6cb920649ef565a87c` (D20 PR #20, `v1.3.0`; federated `ref: "main"` kept until the `v1.3.0` tag exists):
  - **User-first elicitation (no canned example games):** Updated `game-director`, `d20-inception`, `AGENTS.md`, `README.md`, `README.upstream.md`, and `novelty-and-tropes.md` so D20 never proposes or defaults to canned starter concepts or fixed genre/idea option lists. When the user has no idea yet, the agent discovers one from their own interests, feelings, references, or constraints using multi-select multiple-choice questions plus optional free-text `other`, with options generated strictly from what the user already said.
  - **Quick win first → guided refinement ladder:** Re-sequenced the workflow into Rung 0–8 (`Idea Elicitation`, `Quick-Win Vertical Slice`, `Core Loop Feel`, `Objectives & Clarity`, `Content & Levels`, `Art Direction & Audio`, `UX, Onboarding & Mobile`, `Polish & Perf`, `Intro Video, Security & Release`), keeping the game playable after every step with playtest checkpoints, multi-select refinement questions (+ free-text `other`), and explicit done definitions.
  - **Sequenced quality bars:** Retained Ultra 60 fps default with graceful fallbacks, adaptive soundtrack (`MusicSeed`), `zoto` GPU intro video, security scanning, and **no Docker Hub publish** rules — sequenced along the refinement ladder rather than front-loaded.
  - **Reference case studies clearly labelled:** Marked `genre-catalog.md`, the `--greybox` overlay (`src/game/sim.ts`), `procedural-levels` notes, and `audio-and-music` / `visual-qa-and-workflows` CLI snippets as internal reference case studies / technical fixtures only.
  - **Validation & tests:** Synced `validateNoCannedStarterIdeas()` in `scripts/validate-plugin.mjs` and negative regression cases in `scripts/test-tools.mjs`.
- Bumped marketplace plugin versions (`package.json`, `plugin.json`, `.cursor-plugin/plugin.json`, `.claude-plugin/plugin.json`, `d20-release-pin.json`) to `1.3.0` and updated federated pins in `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` to `fd735fb083c68c57e609ea6cb920649ef565a87c`.
- Regenerated `site/open-game-studio/index.html` from `README.upstream.md`.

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
