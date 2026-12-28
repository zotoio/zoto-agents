# Open Game Studio

Marketplace packaging of the [D20 Open Game Studio](https://d20.zoto.io) Agent Plugin for Cursor, Claude Code, and Codex.

| | |
|---|---|
| **Upstream** | [`zotoio/D20`](https://github.com/zotoio/D20) (public — source of truth) |
| **Pinned commit** | See `upstream.json` |
| **Plugin id** | `open-game-studio` |
| **License** | MIT |

## Marketplace install

Add the `zotoio/zoto-agents` marketplace in your client, then install **Open Game Studio** (`open-game-studio`).

## Sync from upstream

Maintainers with read access to `zotoio/D20` can refresh this package:

```bash
# From a local checkout of D20 at the desired commit:
pnpm -C plugins/open-game-studio sync-upstream --dir /path/to/D20 --ref <sha>

# Or clone by ref from public zotoio/D20:
pnpm -C plugins/open-game-studio sync-upstream --ref <sha>

# Idempotency gate (exit 0 when already in sync):
pnpm -C plugins/open-game-studio check-upstream --dir /path/to/D20 --ref <sha>
```

The sync copies distributable skills, hooks, scripts, assets, and notices; marketplace-owned files (`plugin.json`, Cursor/Claude manifests, `/z-*` commands, Cursor hook adapters, sync tooling) are preserved. Source commit is recorded in `upstream.json`.

---

# Open Game Studio — Vendor-Neutral Agent Plugin

A single, security-hardened **[Agent Plugin (v1.1.0)](https://agent-plugins.org/specification)** that unifies 44 reviewed open-source game-making tools, engines, and workflows — **not tied to Claude** and ready for **Cursor, Codex, GitHub Copilot, VS Code, Google Antigravity, Kiro, Claude Code, Grok Build, Gemini CLI, OpenHands**, and any other Agent Plugins or Agent Skills client.

Read **[`SECURITY-REVIEW.md`](./SECURITY-REVIEW.md)** for the full commit-pinned security audit of all 44 upstream repositories and every mitigation built into this plugin.

---

## Standing Studio Rules

Every game produced with Open Game Studio follows four non-negotiable studio rules:

1. **All games must have creative and engaging intro videos, rendered on `zoto`.**
   Rendered on real GPU hardware (`zoto` RTX 4090) with real mixed audio (never a silent software-rendered clip), embedded in the game's `README.md` with a clickable poster fallback image for GitHub, and optionally playable as a skippable in-game title/attract sequence (`skills/package-and-ship/SKILL.md`).
2. **All intros and games must have an adaptive soundtrack.**
   Every game **and** its `zoto`-rendered intro video must feature an adaptive soundtrack that dynamically responds to gameplay state, intensity, speed, transitions, and beats — never silent and never a flat static loop — built on our 4-pillar local audio stack (**Tone.js + ACE-Step + jsfxr + Kokoro-82M** in `skills/audio-and-music/SKILL.md`).
3. **Engine sounds, shooting, and other action sounds must become part of the music during play, and the music must adapt to player actions while still owning its overall track-specific music seed.**
   Each track/level/biome owns a deterministic `MusicSeed`; engines are multi-layered bassy synths locked to the active chord, action/weapon SFX are scale-tuned and micro-quantized, sequences of player actions (accelerate/brake/shoot) feed a rolling 1–2 bar `ActionPhraseLooper` whose groove score charges the boost bar and cranks a tension build into an Ultra-Bass Drop on boost/overdrive, and player telemetry feeds back into fills, ducking, and filter sweeps (`skills/audio-and-music/references/sfx-and-voice-pipeline.md`).
4. **Promote reusable subsystems into shared workspace packages (`packages/*`).**
   Across multi-game/demo workspaces, extract shared subsystems (`@demos/audio`, `@demos/render` for NaN-safe HDR/PBR/terrain/water shaders, `@demos/film` for `zoto` GPU capture) into `packages/*` instead of duplicating them inside individual `games/*` folders.

---

## Fun Before Polish: Eight Stages

New games start as flat grey boxes. Art, effects and downloads wait until the game is worth them.

| Stage | Result | You decide |
| --- | --- | --- |
| 1. Pitch | One sentence | |
| 2. Grey box | A playable game in plain shapes, checked by bots over 40 random levels | **Does it work?** |
| 3. Fun check | You play three rounds | **Did you want a fourth?** |
| 4. Game feel | Controls, hits, sound and camera respond well | **Does it feel right?** |
| 5. Lighting and reflections | Sun, sky and colour, still on boxes | **Is this the mood?** |
| 6. World and biomes | Real shapes, characters and enemies | |
| 7. VFX and adaptive audio | Every important event can be seen and heard, backed by an adaptive soundtrack | |
| 8. Playtest & intro video | At least three playtest rounds (fixing the worst problem each time) plus a creative `zoto`-rendered intro video with an adaptive soundtrack | |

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
| `game-director` | `Claude-Code-Game-Studios`, `threejs-game-skills`, `awesome-gamedev-agent-skills`, `godogen` | **Entrypoint.** One-round genre-aware brief, eight stages with user checkpoints, hardware and library checks, standing studio rules, studio roles, rigor scaling, stack routing, safe credential probe, QA evidence verification |
| `d20-inception` | Zoto Spec System (`zoto-spec-system` 0.9.0+ from zotoio/zoto-agents) | **`/z-d20-inception`.** Template-guided interview for game-director stages 1–4, captured brief/plan artifacts, handoff to `/z-spec-create` before `game-director` execution |
| `greybox-and-feel` | `Claude-Code-Game-Studios`, `awesome-gamedev-agent-skills`; ideas from `seeconever/game-studio` | Grey-box rules, balance bots over many seeds, the fun check, starting numbers for jumps, hits and camera |
| `engine-2d-phaser` | `phaser` (4.3+), `tiled` (1.12+), `Pixelorama` (1.2+) | Phaser 4 rules & v3→v4 migration traps, headless Tiled JSON map export, headless Pixelorama spritesheet export |
| `engine-3d-threejs` | `three.js` (0.188+), `ez-tree` (1.1+), `threejs-game-skills` | Hardened Vite 8.4+ / TS 7 / Three.js starter scaffold, grey-box starter, procedural trees & LODs, PBR lighting, 10-category visual scorecard |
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

Open any compatible agent in a new or existing game project and describe your game idea, e.g.:
- *"Make a 3D forest survival arena with Three.js, EZ-Tree foliage, Rapier physics, Yuka enemies that patrol and chase me, three.quarks fireballs, Tone.js adaptive music, jsfxr SFX, and a zoto-rendered intro video."*
- *"Build a 2D pixel-art dungeon crawler in Phaser 4 using Tiled maps, Rigby2D lip-synced NPCs voiced with Kokoro-82M, and Pixelorama spritesheets, packaged for iOS/Android with Capacitor."*
- *"Add Colyseus 0.18 online co-op, package for PC/Mac with Tauri 2, and prepare an itch.io butler dry-run."*

The agent loads **`game-director`** (or **`d20-inception`** when invoked), asks at most one short round of design questions when needed, and pulls in only the specialist skills required for each phase.

---

## Local Validation & Testing

Requires Node.js >= 20 and Python 3.10+ (`pnpm` recommended; zero npm dependencies needed to validate the plugin itself):

```bash
pnpm test
```

This runs:
- `pnpm run validate` — validates `plugin.json`, `hooks.json`, `assets/`, path containment, all 19 `skills/*/SKILL.md` frontmatter and local links, all 44 catalog entries against their schema, notices, security review and skills, and verifies zero Claude-only lock-in or hidden Unicode/embedded credential issues.
- `pnpm run scan:agent-surface` — scans for prompt injection, env-var dumps, access-token reads, and embedded secrets.
- `pnpm run test:hooks` — tests all 3 portable hooks (`SessionStart`, `PreToolUse`, `PostToolUse`) against Agent Plugins v1.1.0 event inputs and outputs.
- `pnpm run test:scripts` — unit-tests the bundled Python and Node scripts: assets, music, evidence, credentials, hardware, library checks, local-GPU security and installer checks, level solver, bots, scaffold and playtest options.
- `pnpm run test:skill-chains` — tests the fixture-first skill-chain runtime, model router, Jev headers, and 1024-node design graph.
- `pnpm run test:inception` — tests the `d20-inception` template, spec-system bootstrap, and handoff binding.
- `pnpm run test:sync` — tests `sync-upstream.mjs` metadata, preservation rules, dotenv exclusion, and idempotency.

---

## Credits

The eight stages, grey-box rules, feel numbers and "two to four libraries" rule are adapted from [seeconever/game-studio](https://github.com/seeconever/game-studio) (MIT). See [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md) for this notice and every upstream licence.
