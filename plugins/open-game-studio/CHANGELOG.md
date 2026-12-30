# Changelog

## 1.6.1

- Sync from public `zotoio/D20` @ `285da4feb293c9f9ce45b9deed3b67d18a85471f` (D20 PR #24, `v1.6.1`; federated `ref: "main"`):
  - **Adaptive quality gate:** `check_adaptive_gate.mjs` rejects a QA run whose `startingTier` or `minTierReached` is missing or unrecognised, and lists the valid tiers (`mobile`, `low`, `medium`, `high`, `ultra`). Synced the corresponding tests and memory.
- Bumped marketplace plugin versions (`package.json`, `plugin.json`, `.cursor-plugin/plugin.json`, `.claude-plugin/plugin.json`, `d20-release-pin.json`) to `1.6.1` and updated federated pins in `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` to `285da4feb293c9f9ce45b9deed3b67d18a85471f`.
- Regenerated `site/open-game-studio/index.html` from `README.upstream.md`.

## 1.6.0

- Sync from public `zotoio/D20` @ `f5ebbb042d248f845428f1935561988442698211` (D20 PR #23, `v1.6.0`; federated `ref: "main"` kept because no `v1.6.0` tag exists):
  - **Agent Skills spec layout:** All 19 skills refactored to the agentskills.io Agent Skills spec. Each `SKILL.md` is under 300 lines and carries an intent decision table linking to `references/*.md` and `scripts/`; detailed guidance moved into per-capability references (no content removed).
  - **New scripts:** `check_adaptive_gate.mjs`, `skill-token-report.mjs`, `test-skill-tools.mjs`, intro video, butler release, Cloudflare purge and shipping security helpers, plus `--help` on existing scripts.
  - **Docs & validation:** Synced `validate-plugin.mjs`, `test-tools.mjs`, `memories/core/d20-agent-skills-layout.memory.md`, and rebuilt `.crux/memory-index.yml`.
- Bumped marketplace plugin versions (`package.json`, `plugin.json`, `.cursor-plugin/plugin.json`, `.claude-plugin/plugin.json`, `d20-release-pin.json`) to `1.6.0` and updated federated pins in `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` to `f5ebbb042d248f845428f1935561988442698211`.
- Added `test:skill-tools` script (and wired it into `test`) in `plugins/open-game-studio/package.json`.
- Regenerated `site/open-game-studio/index.html` from `README.upstream.md`.

## 1.5.0

- Sync from public `zotoio/D20` @ `2d44e6eacfcfed9ea20517cf7c58dc83b6dd7230` (D20 PR #22, `v1.5.0`; federated `ref: "main"` kept until the `v1.5.0` tag exists):
  - **Adaptive quality template default:** Synced capability-based adaptive quality mirroring **`@demos/quality`** (`zotoio/D20-games` `packages/quality`) into the Three.js starter (`src/quality/`) and `--greybox` overlay, including `probeQualityPreset`, `ResolutionGovernor`, `QualityGovernor`, `DEFAULT_BUDGETS`, `targetFps`, `fpsPolicy`, and Auto/Mobile/Low/Medium/High/Ultra. Mobile and low-power default to `fpsPolicy: "quality-first"` (fps 60 → 40 → 30 before visual quality); desktop and capable hardware keep Ultra 60. Viewmodels stay at LOD0.
  - **Adaptive quality production gate:** Synced the shared release gate in `production-gates.md`, `game-director`, `package-and-ship`, `engine-3d-threejs`, `engine-2d-phaser`, `AGENTS.md`, `README.md`, and `README.upstream.md`. Shipping is blocked unless adaptive quality is wired in, the QA matrix is recorded (low-end mobile `390x844` DPR 3 **6× throttle**, mid-range laptop `1080p` **4× throttle**, high-end **Ultra 60 fps locked**), mobile holds a stable locked **30 / 40 / 60** with **p90 within 10% of target** and **no quality drop below the starting tier**, desktop holds Ultra 60, there is no visible popping, and the manual override works.
  - **Docs & validation:** Synced `skills/game-director/references/adaptive-quality.md`, inception checkpoint `adaptive-quality-gate`, `SHARED_RELEASE_GATES` entry `adaptive_quality`, `scripts/test-quality.mjs`, `validateV150Directives()` in `scripts/validate-plugin.mjs`, `memories/core/d20-adaptive-quality-gate.memory.md`, and rebuilt `.crux/memory-index.yml`.
- Bumped marketplace plugin versions (`package.json`, `plugin.json`, `.cursor-plugin/plugin.json`, `.claude-plugin/plugin.json`, `d20-release-pin.json`) to `1.5.0` and updated federated pins in `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` to `2d44e6eacfcfed9ea20517cf7c58dc83b6dd7230`.
- Added `test:quality` script (and wired it into `test`) in `plugins/open-game-studio/package.json`.
- Regenerated `site/open-game-studio/index.html` from `README.upstream.md`.

## 1.4.0

- Sync from public `zotoio/D20` @ `85aae59fd83998964a4a3c313e17005b92c2dfbd` (D20 PR #21, `v1.4.0`; federated `ref: "main"` kept until the `v1.4.0` tag exists):
  - **Build modes with Fast Track:** Added **`Fast Track`** (`0–4 / 18`, single agent straight to polished playable build), **`Staged`** (`5–10 / 18`, quick win + guided refinement ladder w/ checkpoints), and **`Full Studio`** (`11–18 / 18`, multi-agent parallel lanes for art, audio, systems, and QA) across `game-director`, `d20-inception`, `commands/D20-inception.md`, `d20-orchestrator`, `skill-chain-orchestrator`, `studio-roles.md`, `production-gates.md`, `AGENTS.md`, `README.md`, and `README.upstream.md`. Every mode passes the exact same release gates (Fast Track skips stages, not quality).
  - **Complexity classifier & mode-switch logging:** Synced `scripts/classify-build-mode.mjs` (scoring scope, mechanic count & novelty, asset needs, audio needs, multiplayer, campaign length, and platform targets) with explicit scoring table, `formatModeNote()` visibility banner, `recordModeSwitch()` escalation/de-escalation logging, and unit tests in `scripts/test-build-mode.mjs`.
  - **Spec-system inception template wiring:** Synced `build_mode`, `mode_reason`, and `mode_switch_history` `briefFields`, mode-selection interview prompt (recommended mode first, others, + free-text `other`), and verification checkpoints (`build-mode-gate`, `onboarding-help-gate`, `viewmodel-quality-gate`) in `skills/d20-inception/templates/d20-game-inception.template.yml`.
  - **Mechanic onboarding & always-available Help Codex:** Synced mandatory rules and release checklist items in `game-director`, `greybox-and-feel`, `production-gates.md`, `package-and-ship`, `AGENTS.md`, `README.md`, and `README.upstream.md` referencing `@demos/guidance` in `zotoio/D20-games` (`packages/guidance`).
  - **Hero-quality first-person viewmodels:** Synced mandatory rule and production gate in `ai-asset-pipeline`, `characters-and-animation`, `engine-3d-threejs`, `visual-scorecard.md`, `production-gates.md`, `package-and-ship`, `AGENTS.md`, `README.md`, and `README.upstream.md`.
  - **CRUX memory & validation:** Synced `memories/core/d20-build-modes-onboarding-viewmodels.memory.md`, updated `memories/core/d20-inception-spec-handoff.memory.md`, rebuilt `.crux/memory-index.yml`, synced `validateV140Directives()` in `scripts/validate-plugin.mjs`, and synced regression tests in `scripts/test-tools.mjs`.
- Bumped marketplace plugin versions (`package.json`, `plugin.json`, `.cursor-plugin/plugin.json`, `.claude-plugin/plugin.json`, `d20-release-pin.json`) to `1.4.0` and updated federated pins in `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` to `85aae59fd83998964a4a3c313e17005b92c2dfbd`.
- Added `test:build-mode` script (and wired it into `test`) in `plugins/open-game-studio/package.json`.
- Regenerated `site/open-game-studio/index.html` from `README.upstream.md`.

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
