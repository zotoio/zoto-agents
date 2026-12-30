# Open Game Studio — Vendor-Neutral Agent Plugin

A single, security-hardened **[Agent Plugin (v1.1.0)](https://agent-plugins.org/specification)** that unifies 44 reviewed open-source game-making tools, engines, and workflows — **not tied to Claude** and ready for **Cursor, Codex, GitHub Copilot, VS Code, Google Antigravity, Kiro, Claude Code, Grok Build, Gemini CLI, OpenHands**, and any other Agent Plugins or Agent Skills client.

Read **[`SECURITY-REVIEW.md`](./SECURITY-REVIEW.md)** for the full commit-pinned security audit of all 44 upstream repositories and every mitigation built into this plugin.

---

## Standing Studio Rules

Every game built with Open Game Studio follows standing studio rules — **sequenced along the refinement ladder so quality bars never block the user's first playable quick win:**

1. **Never propose or default to a canned example game concept.**
   Start by eliciting the user's own idea. If they do not have one yet, help them discover one from their own interests, feelings, references, or constraints using **multiple-choice questions with multi-select allowed** (plus optional free-text `other`), generating **every option from what the user already said** — never from a fixed genre or starter-idea list. Existing example games stay clearly labelled as reference case studies only, never offered as the starting idea.
2. **Quick win first, then a guided refinement ladder.**
   Define the smallest playable core loop (**one verb, one goal, one feedback moment**) and ship a playable browser vertical slice fast with a clear **"try it now"** moment. Then iterate through the refinement ladder while keeping the game playable after every step.
3. **Ultra 60 fps default with adaptive quality based on capability (Polish & Perf rung).**
   Target Ultra 60 fps on capable GPUs by default. Browser performance adapts to the device (`@demos/quality`): capability-based Auto preset, `targetFps` / `fpsPolicy` (`quality-first` on mobile and low-power so fps drops to 60/40/30 before visual quality), hysteresis governor, persisted settled level, and a manual Auto/Mobile/Low/Medium/High/Ultra override. Keep WebGL2 fallback and `?grey` so players on modest hardware can still play cleanly.
4. **All finished games must have creative and engaging intro videos, rendered on `zoto` (Intro Video & Release rung).**
   Rendered on real GPU hardware (`zoto` RTX 4090) with real mixed audio (never a silent software-rendered clip), embedded in the game's `README.md` with a clickable poster fallback image for GitHub, and optionally playable as a skippable in-game title/attract sequence (`skills/package-and-ship/SKILL.md`).
5. **All intros and finished games must have an adaptive soundtrack (Art Direction & Audio / Release rungs).**
   Start with zero-asset `jsfxr` SFX in Core Loop Feel, then wire an adaptive soundtrack that dynamically responds to gameplay state, intensity, speed, transitions, and beats — never silent and never a flat static loop — built on our 4-pillar local audio stack (**Tone.js + ACE-Step + jsfxr + Kokoro-82M** in `skills/audio-and-music/SKILL.md`).
6. **Engine sounds, shooting, and other action sounds must become part of the music during play, and the music must adapt to player actions while still owning its overall track-specific music seed (Art Direction & Audio rung).**
   Each track/level/biome owns a deterministic `MusicSeed`; engines are multi-layered bassy synths locked to the active chord, action/weapon SFX are scale-tuned and micro-quantized, sequences of player actions (accelerate/brake/shoot) feed a rolling 1–2 bar `ActionPhraseLooper` whose groove score charges the boost bar and cranks a tension build into an Ultra-Bass Drop on boost/overdrive, and player telemetry feeds back into fills, ducking, and filter sweeps (`skills/audio-and-music/references/sfx-and-voice-pipeline.md`).
7. **Promote reusable subsystems into shared workspace packages (`packages/*`).**
   Across multi-game/demo workspaces, extract shared subsystems (`@demos/audio`, `@demos/guidance` for mechanic onboarding & Help Codex, `@demos/quality` for capability-based adaptive quality, `@demos/render` for NaN-safe HDR/PBR/terrain/water shaders, `@demos/film` for `zoto` GPU capture) into `packages/*` instead of duplicating them inside individual `games/*` folders.
8. **Security scanning and no Docker Hub publish (Intro Video & Release rung).**
   Run secret scans, agent-surface scans, and dependency audits; enforce loopback defaults and strict CSP; never publish or push images to Docker Hub or run live releases without explicit user approval after dry-run.
9. **Mechanic onboarding & always-available help (every mode, release gate).**
   Every mechanic (environment management, guns/weapons, tools, movement, later unlocks) provides an interactive show-how (advances on real input, skippable, re-offers on struggle) plus a persistent **Help Codex** reachable on desktop (`H` / `?` / `F1` / button), touch (`>= 44×44px` safe-area button), and gamepad (`Select`), referencing **`@demos/guidance`** in `zotoio/D20-games` (`packages/guidance`).
10. **Hero-quality first-person viewmodels (every mode when hands/held objects exist, release gate).**
    All hands or objects held by users must be super high quality: sculpted articulated hands, hero PBR materials, a separate viewmodel layer with its own near plane and FOV, polished idle/move/action animations, and aspect-aware placement on mobile. Viewmodels stay at LOD0 on every quality preset.
11. **Adaptive quality production gate (every mode, release gate).**
    Block shipping unless adaptive quality is wired in, the QA matrix was recorded (low-end mobile `390x844` DPR 3 6× throttle, mid-range laptop 1080p 4× throttle, high-end Ultra 60 fps locked), mobile holds a stable locked 30/40/60 with p90 within 10% of target and no quality drop below the starting tier, desktop holds Ultra 60, there is no visible popping, and the manual override works.

---

## Build Modes (with Fast Track)

Every game is classified with `node scripts/classify-build-mode.mjs` across seven dimensions (**scope**, **mechanic count & novelty**, **asset needs**, **audio needs**, **multiplayer**, **campaign length**, and **platform targets**):

| Mode | Score (`/ 18`) | Agents | Flow | Release Gates |
| --- | --- | --- | --- | --- |
| **Fast Track** (`fast-track`) | `0–4` | Single agent | Goes straight from the user's idea to a polished, playable build (skips separate grey-box & early ladder stages) | **Same gates — skips stages, not quality** |
| **Staged** (`staged`) | `5–10` | Single agent (optional splits after Rung 4) | Quick-win slice → guided refinement ladder (Rungs 0–8) with playtest checkpoints | **Same gates** |
| **Full Studio** (`full-studio`) | `11–18` | Multi-agent parallel lanes (art, audio, systems, QA) | Multi-stage pipeline with explicit file ownership, typed event contracts, and approved GPU handoff | **Same gates** |

```bash
node scripts/classify-build-mode.mjs --text "Single-screen one-verb arcade loop in the browser"
node scripts/classify-build-mode.mjs --table
node scripts/classify-build-mode.mjs --switch --from fast-track --to staged --reason "Added unlockable tools"
```

Skills and spec-system templates (`d20-game-inception.template.yml`) surface the active mode, reason, and switch cue (e.g. `"say 'switch to Full Studio'"`) at start and transitions, offer the recommended mode first in multiple-choice prompts (+ free-text `other`), and record `build_mode`, `mode_reason`, and `mode_switch_history` (escalations and de-escalations). Every mode passes the exact same release gates: Jev visual QA, tests & clean build, locked 60 fps / Ultra default w/ fallbacks, adaptive quality, mobile/touch support, `zoto` intro video & adaptive soundtrack, security scan, mechanic onboarding & Help Codex, and hero-quality first-person viewmodels (when applicable).

---

## Quick Win First → Guided Refinement Ladder

New games start with **your** idea — never a canned starter concept — and ship a tiny playable browser vertical slice before adding layers. Quality bars are sequenced along the ladder instead of front-loaded:

| Rung | Focus | Playtest Checkpoint & Refinement | Done When |
| --- | --- | --- | --- |
| **0. Idea Elicitation** | User's own idea first (no canned concepts; no fixed genre menu) | If blank, discover from your words via multi-select MCQs + free-text `other` | One-sentence pitch in your words + `one verb, one goal, one feedback moment` |
| **1. Quick-Win Vertical Slice** | Smallest playable browser core loop in flat grey shapes | **Try it now:** live link, controls, one-key restart | Playable end-to-end in the browser with clear feedback |
| **2. Core Loop Feel** | Responsiveness, hitstop/squash, camera, starter `jsfxr` SFX | Play a quick run; pick feel tweaks (multi-select + `other`) | Core verb feels crisp; shake toggle & reduced motion wired |
| **3. Objectives & Clarity** | First-30s readability, win/loss/retry, risk/reward, fairness bots | Fun check: did you want another round? Pick clarity fixes (multi-select + `other`) | Player sees goal & danger immediately; user confirms fun check |
| **4. Content & Levels** | Escalation, encounters/AI, handcrafted opener, optional procgen | Play progression; pick content priorities (multi-select + `other`) | Complete short session arc with meaningful decisions |
| **5. Art Direction & Audio** | Lighting/sky on boxes first, then silhouettes/assets/VFX + adaptive `MusicSeed` soundtrack | Inspect look & mix; pick visual/audio refinements (multi-select + `other`) | Mood, silhouettes, and adaptive music work together |
| **6. UX, Onboarding & Mobile** | Learn-by-doing prompts, cohesive HUD, touch/safe-area layout | Test desktop + phone view; pick UX fixes (multi-select + `other`) | Playable cleanly on desktop & mobile with mute/pause |
| **7. Polish & Perf** | Ultra 60 fps default + adaptive quality, visual scorecard, Jev visual-QA, playtest rounds | Review captures & perf metrics; pick top defect fixes (multi-select + `other`) | Zero errors, adaptive-quality QA matrix recorded, fallback path works, clean playtest round |
| **8. Intro Video, Security & Release** | `zoto` GPU intro video w/ adaptive audio, security scans, Tauri/Capacitor/`butler --dry-run`, **no Docker Hub publish** | Watch intro & review dry-run summary; approve ship steps | Intro embedded in `README.md`, scans clean, dry-run approved |

The game stays **playable after every step** (legacy stage mapping: stages 1–4 cover elicitation through feel; stages 5–8 cover lighting/art/audio, UX/perf, playtest, and intro video/release — see `skills/game-director/SKILL.md`).

Local **NVIDIA GPUs and Linux are optional** — you do not need them to use D20. Make games your own way: start with the computer and tools you already have, then choose, adapt, and build your own setup. Some technical pipelines may assume a capable GPU host when you opt into them.

The agent also checks your computer before suggesting tools, so it will not download a 24 GB model for a laptop that cannot run it:

```bash
node skills/game-director/scripts/probe_hardware.mjs
node skills/game-director/scripts/check_stack.mjs kimodo trellis-2 postprocessing weedsjs --commercial
```

The full catalog, with licences for code and model weights, hardware needs and security notes, is in [`library-catalog.json`](./skills/game-director/references/library-catalog.json).

---

## What It Combines (All 44 Repositories → 19 Cohesive Skills)

| Skill (`skills/<name>/`) | Upstream Repos Unified | Capabilities |
| --- | --- | --- |
| `d20-inception` | Zoto Spec System (`zoto-spec-system` 0.9.0+ from zotoio/zoto-agents) | **`/D20-inception`.** User-first elicitation and quick-win slice capture (no canned starter concepts), multi-select discovery questions, handoff to `/z-spec-create` and guided refinement execution |
| `game-director` | `Claude-Code-Game-Studios`, `threejs-game-skills`, `awesome-gamedev-agent-skills`, `godogen` | **Entrypoint.** Elicits the user's own idea (never canned concepts), ships a quick-win playable slice first, then guides the refinement ladder with playtest checkpoints, hardware/library checks, studio rules, stack routing, safe credential probe, and QA evidence verification |
| `greybox-and-feel` | `Claude-Code-Game-Studios`, `awesome-gamedev-agent-skills`; ideas from `seeconever/game-studio` | Grey-box rules, balance bots over many seeds, the fun check, starting numbers for jumps, hits and camera |
| `engine-2d-phaser` | `phaser` (4.3+), `tiled` (1.12+), `Pixelorama` (1.2+) | Phaser 4 rules & v3→v4 migration traps, headless Tiled JSON map export, headless Pixelorama spritesheet export |
| `engine-3d-threejs` | `three.js` (0.188+), `ez-tree` (1.1+), `threejs-game-skills` | Hardened Vite 8.4+ / TS 7 / Three.js starter scaffold with adaptive quality by default, grey-box starter, procedural trees & LODs, PBR lighting, 10-category visual scorecard |
| `worlds-and-atmosphere` | `three-geospatial`, `postprocessing` (6.39+), `Ultra-Water`, `WeedsJS`, `ProceduralTerrains` (2.1+) | Lighting on boxes, realistic sky and haze, bloom, reflections, sea, grass, terrain, and which of these work together |
| `procedural-levels` | `WaveFunctionCollapse` | Bundled tile solver that rejects levels with cut-off areas, plus layouts learned from a picture |
| `gesture-controls` | `mediapipe` (tasks-vision 1.5+) | Webcam steering and pinch, keyboard fallback, self-hosted models, blocked usage reports |
| `engine-native-godot-bevy` | `godogen`, `Claude-Code-Game-Studios`, `JoltPhysics`, `unity-mcp`, `Unreal_mcp` | Godot 4 (GDScript & C#/.NET + Jolt Physics) `SceneTree` builders, deterministic movie capture, Bevy offscreen capture, Unity MCP & Unreal EngineWire MCP guardrails |
| `physics-and-destruction` | `rapier` (0.21+), `JoltPhysics` (1.1+), `threejs-game-skills` | Rapier 2D/3D WASM & Jolt Physics WASM/C++/Godot, fixed timesteps, CCD, sensor events, proxy colliders, destructible debris |
| `vfx-and-particles` | `three.quarks` (0.18+), `pixelfx`, `threejs-game-skills` | WebGL & WebGPU `BatchedRenderer` fire/smoke/explosions/trails, `QuarksCompositor`, anticipation→impact→aftermath timing, 244 ready pixel-art effects |
| `characters-and-animation` | `Mesh2Motion`, `three-vrm` (3.7+), `rigby2d`, `UniRig`, `kimodo`, `HY-Motion-1.0`, `godogen` | 170+ CC0 3D animations & rigging via Mesh2Motion, VRM 0.x/1.0 avatars, Rigby2D 2D skeletal animation & Kokoro lip-sync across 9 runtimes, automatic rigging & text-to-motion on NVIDIA GPUs (with strict licence gates) |
| `game-ai-yuka` | `yuka` (0.7.8), `Claude-Code-Game-Studios` | Autonomous enemy steering, `Vision` sightlines, `MemorySystem`, `NavMesh` pathfinding, FSMs, TypeScript declaration shim |
| `audio-and-music` | `Tone.js` (15+), `ACE-Step-1.5`, `ACE-Step` (v1), `jsfxr` (1.4+), `kokoro` (82M), `godogen` | **4-pillar adaptive audio stack:** real-time Tone.js adaptive layering & FFT reactivity, local ACE-Step AI music & equal-power loops, zero-dep public-domain `jsfxr` arcade SFX, local Apache-2.0 Kokoro-82M voice acting & lip-sync handoff, intro-video mastering |
| `ai-asset-pipeline` | `godogen`, `threejs-game-skills`, `mcp-for-blender`, `img2threejs`, `TRELLIS`, `TRELLIS.2`, `material-maker` | Local GPU 3D GLB/O-Voxel PBR generation (TRELLIS & TRELLIS.2), deterministic ComfyUI/TRELLIS.2 batches with `.safetensors`-only single/stacked LoRA workflows & curated style presets (`lora_workflow.py`, optional `ai-toolkit`/`sd-scripts` art-bible training), procedural PBR textures (Material Maker), headless Blender `bpy`, live Blender MCP, img2threejs, paid APIs with cost confirmation, safe `grid_slice.py` & `find_loop_frame.py` |
| `d20-orchestrator` | Open Game Studio handoff + D20 MCP | Production handoff contract, skill composition, and local stdio MCP for deterministic UHD GPU batches after design approval |
| `skill-chain-orchestrator` | TypeSafe Jev + design graph | Deterministic evolving skill chains; Jev (Noul/Choice/Score/**Box**+images) bulk decisions; LLM feed only; seeded **1024-node** gameplay×aesthetics×features fractal graph with human steering; high-end models reserved for qualitative review |
| `multiplayer-colyseus` | `colyseus` (0.18+), `Claude-Code-Game-Studios` | Authoritative rooms, `@colyseus/schema` v5, `@colyseus/sdk`, Zod input validation, fail-closed `JWT_SECRET` & monitor hardening |
| `package-and-ship` | `tauri` (2.13+), `capacitor` (9.2+), `butler`, `genex-desktop`, `threejs-game-skills` | Playwright canvas QA inspector, four-round playtest script, `zoto` GPU intro video production & README embed, Genex Desktop companion, Tauri 2 (strict CSP), Capacitor 9 (`CVE-2026-103922`-safe), itch.io `butler` dry-run release gate |

---

## One-Command D20 Workflows & Jev Visual-QA Gate

D20 packages three composable local-GPU / WebGL workflows as one-command CLIs (exposed via `package.json` `bin` & `pnpm run d20:*`) and matching stdio MCP tools in `skills/ai-asset-pipeline/mcp/d20_mcp_server.py`:

| Workflow | CLI (`bin` / script) | MCP Tool | What It Does |
| --- | --- | --- | --- |
| **Hero Asset Build** | `d20-hero-asset` (`skills/ai-asset-pipeline/scripts/hero_asset_build.py`) | `d20_hero_asset_build` | ComfyUI (+ optional `.safetensors` LoRA) → TRELLIS.2 → Blender 5.2.1 visible postprocess (`<25k`-tri GLB, no-splash, no-Cycles-enum, Wayland quit SIGSEGV salvage) → turntable contact sheet → optional Jev visual-QA |
| **60 fps WebGL Capture** | `d20-capture-webgl` (`skills/package-and-ship/scripts/capture_webgl_60fps.mjs`) | `d20_capture_webgl` | Loopback Playwright real-GPU (`--enable-gpu`) fixed-step frame capture → `ffmpeg` 1080p60 MP4 (optional `--nvenc`, `--tilt-shift`, `--subtitles`, `--audio --loudnorm`) → 4 keyframes (`hero_closeup`, `wide_shot`, `action_frame`, `hud_frame`) + `poster.png` → optional Jev visual-QA |
| **Jev Visual-QA Gate** | `d20-visual-qa` (`skills/ai-asset-pipeline/scripts/visual_qa_jev.py`) | `d20_visual_qa` | Cheap deterministic TypeSafe Jev vision gate (`--mode asset` & `--mode gameplay`, `JEV_API_KEY` env-only, `--dry-run` / `--mock` CI-safe) returning structured `pass`, `score`, `findings`, and `fix_instructions` |

See [`skills/ai-asset-pipeline/references/visual-qa-and-workflows.md`](./skills/ai-asset-pipeline/references/visual-qa-and-workflows.md) for full CLI flags, JSON schema, and rubric details.

---

## Repository memories (CRUX Compress)

Cross-session notes for this plugin repo (inception handoff, dependency security, GPU stack status) live in [`memories/`](./memories/) with index [`.crux/memory-index.yml`](./.crux/memory-index.yml). **CRUX Compress v2.11.8** scaffolding is project-local; install the [CRUX Compress plugin](https://github.com/zotoio/zoto-agents) (zoto-agents) in your agent client for `/crux-recall` and `/crux-remember`. See [`memories/README.md`](./memories/README.md) and `AGENTS.md`.

---

## Portable Security Hooks (`hooks.json` — Agent Plugins v1.1.0)

Pure Node.js (`node` built-ins only — no bash/PowerShell/jq dependencies, zero outbound network calls, zero file writes):

1. **`SessionStart` (`hooks/session-context.mjs`)** — Read-only workspace detection of game engines (Three.js, Phaser, Godot 4, Unity, Bevy, Colyseus, Tauri 2, Capacitor), libraries (including `jsfxr` and `kokoro-js`), and active brief/evidence artifacts.
2. **`PreToolUse` (`hooks/security-guard.mjs`)** — Uses portable `tool_profile` (`shell`, `file.read`, `file.modify`, `web.fetch`) to block:
   - Reading/modifying `.env*` secrets, `butler_creds`, `.pem`/`.p12`/`.keystore`/`.jks`, legacy ACE-Step plaintext `config.json`, and Unreal EngineWire `Saved/MCP/capability-token`
   - Destructive commands (`rm -rf /`, `git push --force`, `git reset --hard`, `git clean -f`, `chmod 777`, `curl | sh`, `irm | iex`)
   - `--api-key` passed on CLI argv
   - Network-exposed `vite --host 0.0.0.0` (`GHSA-p4f5-76q4-ffq7`), unauthenticated `0.0.0.0` ACE-Step 1.5 binds, ACE-Step v1 `infer-api.py`/`trainer-api.py`, `kokoro/demo/app.py`, and `--share`/`0.0.0.0` Gradio AI model UIs (`TRELLIS`, `TRELLIS.2`, `HY-Motion-1.0`, `acestep/gui.py`)
   - Unity MCP bound to `0.0.0.0`/`::` without remote API-key validation or launched with `--no-safety-checks`
   - Kimodo servers without a loopback address, UniRig scripts with file names that could run commands, and `weedsjs`/`pixelfx` installed by name
   - Live `butler push`, `npm/pnpm/yarn/bun publish` without `--dry-run`, and `gh release create` (or explicit `ALLOW_LIVE_PUBLISH=1` after user confirmation)

   Each command in a chain is judged on its own, including those inside `;`, `&&`, `||`, `|`, `&`, line breaks, subshells, `$( )`, `bash -c "..."` and here-documents. `--dry-run` and `ALLOW_LIVE_PUBLISH=1` therefore cover only the command they are written on (or later ones after `export ALLOW_LIVE_PUBLISH=1`). This is a safety net against mistakes, not a sandbox: it cannot see what a script file does.
3. **`PostToolUse` (`hooks/post-edit-check.mjs`)** — Flags vulnerable `vite` (`GHSA-p4f5-76q4-ffq7`), vulnerable `@capacitor/android|ios` (`CVE-2026-103922`), `capacitor.config.*` with `server.url`, `tauri.conf.json` with `"csp": null`, `@colyseus/auth` fail-open reminder, Godot `str_to_var()` / `get_var(true)` RCE patterns, non-`.safetensors` LoRA paths or missing LoRA provenance in ComfyUI workflows and asset manifests, and `three` versions that a listed library does not accept, right after edits.

---

## Installing Across Agent Clients

### 1. Native Agent Plugins v1.1.0 Clients
Clients with native Agent Plugins v1.1.0 support (**Cursor, ChatGPT/Codex, GitHub Copilot, VS Code, Google Antigravity, Kiro, Grok Build, Hermes, OpenClaw, OpenHands, Devin, Command Code**) can load this directory directly via root `plugin.json`, `hooks.json`, and `skills/`.

### 2. Via the `plugins` CLI (Translates & Installs Plugins + Hooks)
```bash
# Auto-detect installed clients, or pass --target (cursor, claude-code, vscode, github-copilot, grok, kimi, codex)
pnpm dlx plugins add /path/to/this-repo --target cursor
pnpm dlx plugins add /path/to/this-repo --target claude-code
pnpm dlx plugins add /path/to/this-repo --target vscode
```

### 3. Via the `skills` CLI (Any Agent Skills Client)
Works across **Codex, Antigravity, Gemini CLI, Cursor, Claude Code, Copilot, OpenCode, Windsurf, Cline, Roo Code**, and more:
```bash
pnpm dlx skills add /path/to/this-repo
```

---

## Usage

Open any compatible agent in a new or existing game project and describe **your own intent** — whatever fantasy, feeling, reference, or constraint you actually want to explore. D20 never drops you into a canned starter concept or a fixed genre menu.

- **Have an idea?** Share it in a sentence or two (or start `/D20-inception` with `@design/notes.md`).
- **No idea yet?** Just say so (or run `/D20-inception` with no prompt). The agent helps you discover one from your own interests, feelings, references, or constraints using **multi-select multiple-choice questions** plus an optional free-text **other** — building every option from what you already said.

The agent loads **`game-director`** (or **`d20-inception`** when invoked), turns your idea into the smallest playable browser quick win (**one verb, one goal, one feedback moment**), gives you a **"try it now"** build, and then guides you step-by-step up the refinement ladder — keeping the game playable after every step and pulling in specialist skills only when the current rung needs them.

*Reference case studies note:* Existing sample files bundled in the plugin (for example, the structural `--greybox` template in `skills/engine-3d-threejs/assets/greybox-overlay/` and `skills/procedural-levels/assets/example-tiles.json`) are **technical reference case studies and test fixtures only** — never starting game ideas.

---

## Skill Layout (Agent Skills spec)

Each skill is a folder under `skills/<name>/` with a `SKILL.md` (frontmatter, an intent decision table, always-on rules, and a `Done when` list) and optional `references/`, `scripts/` and `assets/`. The table tells the agent which reference or script to load for each intent, so only what a run needs enters context. Deterministic steps live in `scripts/` with `--help`; secrets are read only from environment variables.

Check the layout with the Agent Skills reference validator, which is installed separately:

```bash
pip install --user git+https://github.com/agentskills/agentskills.git#subdirectory=skills-ref
for d in skills/*/; do skills-ref validate "$d"; done
```

Measure the token cost of a typical run against a git ref:

```bash
node scripts/skill-token-report.mjs --before origin/main --scenario scripts/fixtures/token-scenario-fast-track.json
```

---

## Local Validation & Testing

Requires Node.js >= 20 and Python 3.10+ (`pnpm` recommended; zero npm dependencies needed to validate the plugin itself):

```bash
pnpm test
```

This runs:
- `pnpm run validate` — validates `plugin.json`, `hooks.json`, `assets/`, path containment, all `skills/*/SKILL.md` frontmatter and local links, all 44 catalog entries against their schema, notices, security review and skills, and verifies zero Claude-only lock-in or hidden Unicode characters.
- `pnpm run test:hooks` — tests all 3 portable hooks (`SessionStart`, `PreToolUse`, `PostToolUse`) against Agent Plugins v1.1.0 event inputs and outputs.
- `pnpm run test:scripts` — unit-tests the bundled Python and Node scripts: assets, music, evidence, credentials, hardware, library checks, level solver, bots, scaffold and playtest options.
- `pnpm run test:build-mode` — unit-tests `scripts/classify-build-mode.mjs` (Fast Track / Staged / Full Studio classification, exact threshold boundaries, escalation & de-escalation logging, CLI persistence).
- `pnpm run test:quality` — unit-tests the starter `@demos/quality` mirror (capability classification, persistence, governor hysteresis, LOD0 viewmodels).
- `pnpm run test:skill-chains` — fixture-first skill-chain runtime, model router, Jev Box/image headers, and the seeded **1024-node** design graph (entropy fractal + human steering).
- `pnpm run test:skill-tools` — checks the Agent Skills layout: every `SKILL.md` stays under 300 lines with an intent decision table whose references and scripts resolve, no orphan reference files, the adaptive-quality gate script (template pass and seeded failures), the eight-intent routing fixture (`scripts/fixtures/routing-qa.json`), and the package-and-ship safety guards (butler live-push refusal, Cloudflare purge dry run, shipping security checks).

---

## Credits

The eight stages, grey-box rules, feel numbers and "two to four libraries" rule are adapted from [seeconever/game-studio](https://github.com/seeconever/game-studio) (MIT). See [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md) for this notice and every upstream licence.
