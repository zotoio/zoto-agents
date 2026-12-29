---
name: game-director
description: Entrypoint and orchestrator for designing, building, upgrading, polishing, and shipping 2D or 3D games across any agent client. Elicits the user's own idea first (never proposing or defaulting to canned starter concepts or fixed genre menus), classifies complexity into Fast Track, Staged, or Full Studio build modes (all passing the same release gates), requires interactive mechanic onboarding with an always-available help codex, hero-quality first-person viewmodels, and capability-based adaptive quality, and sequences Ultra 60 fps fallbacks, adaptive audio, intro video, security scanning, and release gates. Use for any broad request to make, improve, or ship a game.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.5.0"
  repos: Donchitos/Claude-Code-Game-Studios, majidmanzarpour/threejs-game-skills, gamedev-skills/awesome-gamedev-agent-skills, seeconever/game-studio (workflow ideas)
---

# Game Director

Own the end-to-end game outcome: **elicit the user's own idea first**, ship a **quick-win playable vertical slice** fast (**one verb, one goal, one feedback moment**), and guide the user up a **playable-at-every-step refinement ladder** to a full game backed by verifiable runtime evidence.

This skill works identically across any Agent Plugins or Agent Skills client. Use whatever file, shell, question, and delegation tools the active host provides; never assume client-specific slash commands or hook names.

## 1. Read Scope & Select Build Mode Before Planning

The user's own words set the bar:
- **"Make something quick / small / prototype"** → Likely **Fast Track** (single agent straight to a polished playable build) or **Staged** quick-win slice, still passing every applicable release gate.
- **"Polished / premium / AAA / showcase / release-ready / full game"** → Classify via the complexity scorer (**Staged** or **Full Studio**) and pass every release gate: visual QA (Jev gate where present), tests, Ultra 60 fps default with fallbacks, adaptive quality, mobile/touch support, intro video and adaptive soundtrack, security scan, mechanic onboarding & always-available help, and hero-quality first-person viewmodels (when hands/held objects exist).
- **Narrow edit to an existing game** → Preserve unrelated systems; load only the affected specialist skill(s) and verify the changed path.

### Build Modes (All Modes Pass the Same Release Gates)

| Mode | Score | Agents | Flow | When to Use |
| --- | --- | --- | --- | --- |
| **Fast Track** (`fast-track`) | `0–4 / 18` | Single agent | Goes straight from the user's idea to a polished, playable build — skips grey box and early ladder rungs as separate stages | Simple games, single-screen loops, one-verb arcade builds, compact browser projects |
| **Staged** (`staged`) | `5–10 / 18` | Single agent (optional specialist splits after Rung 4) | Quick-win vertical slice first, then the guided refinement ladder (Rungs 0–8) with playtest checkpoints | Medium single-player games with a few mechanics, 3D worlds, or short campaigns |
| **Full Studio** (`full-studio`) | `11–18 / 18` | Multi-agent parallel lanes (art, audio, systems, QA) | Multi-stage pipeline with explicit file ownership, typed event contracts, parallel lanes, and approved GPU handoff | Large campaigns, online multiplayer, custom rigged characters, many systems, multi-platform targets |

**Fast Track skips stages, not quality.** Every mode must pass the exact same release gates (`references/production-gates.md`): visual QA (Jev gate where present), tests & clean build, locked 60 fps / Ultra default with fallbacks, adaptive quality, mobile/touch support, `zoto` intro video and adaptive soundtrack, security scan, mechanic onboarding & always-available help, and hero-quality first-person viewmodels (when applicable).

### Complexity Classifier & Scoring Table

Run `node scripts/classify-build-mode.mjs` from the plugin root (pass `--text "<brief>"` or explicit dimension scores, plus `--json` / `--table`):

| Dimension | 0 pts | 1 pt | 2 pts | 3 pts |
| --- | --- | --- | --- | --- |
| **Scope** (max 3) | Single-screen / jam / tiny loop | Focused multi-level or compact arena | Multiple biomes, zones, or rich progression | Large expansive world or multi-game monorepo |
| **Mechanic count & novelty** (max 3) | 1 core verb, familiar loop | 2–4 mechanics or focused novel variant | 5–7 interacting mechanics or complete break | 8+ interconnected systems, deep simulation, or hostile homage |
| **Asset needs** (max 3) | Simple 2D shapes, procedural primitives, or minimal kit | Custom 2D sprites/tiles or basic 3D props | 3D world with stylized models, PBR, or viewmodels | Custom rigged characters, hero PBR/LoRA/TRELLIS.2 models, or bespoke animation |
| **Audio needs** (max 2) | Minimal adaptive synth / `jsfxr` feedback | Track-seeded adaptive `MusicSeed` soundtrack + musical SFX | Full 4-pillar stack (Tone.js + ACE-Step + `jsfxr` + Kokoro voice/lip-sync) | — |
| **Multiplayer** (max 3) | Single-player only | Local pass-and-play or shared-screen | Peer/co-op session or simple lobby | Authoritative online multiplayer (Colyseus / netcode / matchmaking) |
| **Campaign length** (max 2) | Endless, score-attack, or single short session (`<10 min`) | Short handcrafted campaign or multi-stage run (`10–60 min`) | Long multi-chapter campaign, quests, saves, or meta-progression (`>1 hr`) | — |
| **Platform targets** (max 2) | Browser only (desktop + responsive mobile web) | Browser + one packaged target (Tauri or Capacitor) | Multi-platform (web + desktop + mobile/native engine) | — |

Thresholds (total / `18`): **`0–4`** → **Fast Track** · **`5–10`** → **Staged** · **`11–18`** → **Full Studio**.

### Visibility, Mode Choice & Escalation / De-escalation

- **Confirm the mode via multiple-choice question:** offer the **recommended mode first** (marked `(Recommended)`), the other two modes as options, and an optional free-text **other** (keeping multi-select style consistent across user interviews).
- **Show a brief mode note at start and every mode-relevant step** (inception start, orchestration start, stage transitions, escalation points):
  > Build mode: **`<Chosen Mode>`** (available: `Fast Track` | `Staged` | `Full Studio`). Why: `<short score/reason>`. Switch anytime: say `'switch to <Other Mode 1>'` or `'switch to <Other Mode 2>'`.
- **Escalate or de-escalate mid-build:** when scope or complexity grows (or shrinks), recommend switching mode and log every switch in `design/game-brief.md` / `artifacts/game-progress.md` (and `mode_switch_history` in spec-system handoffs) using `node scripts/classify-build-mode.mjs --switch --from <old> --to <new> --reason "<why>"`.

## 2. User-First Elicitation (Never Lead With Canned Game Ideas)

**Non-negotiable rule:** Never propose, invent, or default to a canned example game concept, starter template concept, or fixed genre/idea option list.

1. **Always elicit the user's own idea first.** Ask what they want to make, feel, explore, or avoid in their own words — skip only questions their prompt already answered.
2. **If the user has no idea yet**, help them **discover** one from their own interests, feelings, references, or constraints:
   - First ask an open prompt (e.g. a mood, activity, world, memory, constraint, or media feeling they care about).
   - Once they share *anything*, ask **multiple-choice questions with multi-select allowed**, plus an optional free-text **other**, where **every option is generated dynamically from what the user already said** — never from a fixed genre list or pre-baked concept menu.
   - Iterate briefly until the user states their own idea in one sentence.
3. **Only after the user has stated their own idea**, consult `references/genre-catalog.md` (strictly as **internal vocabulary / reference case studies**, never shown as a starting-idea menu) and `references/novelty-and-tropes.md` to sharpen mechanics and steer away from stock clones or pop-culture reskins. User **Avoid** lists and explicit homage requests override — otherwise novelty wins.
4. **Never use bundled example games as starting ideas.** Reference files (like the structural `--greybox` overlay or `procedural-levels/assets/example-tiles.json`) are clearly labelled **reference case studies / technical fixtures only** — replace any placeholder rules with the user's own core loop immediately.
5. **Quick-win contract before building:** Distil the user's idea into the smallest playable core loop:
   - **One verb** (the single primary player action)
   - **One goal** (what success or a higher score looks like in the first 30 seconds)
   - **One feedback moment** (the immediate visual/audio/motion payoff when the verb lands)
   Default surface for the fastest **"try it now"** moment is a **playable browser vertical slice** (unless the user explicitly chose another engine/surface).
6. Record the result concisely in `design/game-brief.md` with:
   - **User's pitch** (1 sentence in the user's own words)
   - **Quick-win core loop**: `Verb: [...] | Goal: [...] | Feedback moment: [...]`
   - **Novelty path:** variant | break | hostile homage — plus trope debts kept on purpose and staples inverted/removed
   - **Core loop contract**: `Player does [verb] to achieve [objective] while [pressure] creates risk; success gives [reward], failure causes [cost/retry].`
   - **Current build mode, reason & switch history** (`build_mode`: `fast-track` | `staged` | `full-studio`, `mode_reason`, `mode_switch_history`)
   - **Current refinement rung & non-goals / Avoid list** (explicit removals always win)

For substantial builds, maintain `artifacts/game-progress.md` (intent, decisions, completed rungs, user choices at checkpoints, pending asset jobs, open defects, next step) so work survives compaction or multi-session handoffs.

## 3. Choose the Stack

### Check the computer, then pick two to four libraries

```bash
node <this-skill-dir>/scripts/probe_hardware.mjs          # system, GPU memory, Blender, Node, pnpm
node <this-skill-dir>/scripts/check_stack.mjs --list      # every library, with licence and hardware needs
node <this-skill-dir>/scripts/check_stack.mjs rapier three.quarks weedsjs --commercial
```

- **Pick by the game:** one for the core action, one for the world, one for hits or light, and at most one unusual extra. The engine does not count. Ask first whether a few lines of your own code would do.
- **Tell the user what you left out** and why, in one line.
- `check_stack` prints **STOP** (cannot run here, or the picks clash), **ASK** (needs the user's yes: paid service, model licence, or running outside code) and **WARN**, plus the `three` version to use. Do not download anything while a STOP or an unanswered ASK remains.
- Pass `--commercial` if the game might ever earn money. Some models have their own licence, separate from the code.
- The probe cannot see the player's device. Set phone budgets from the brief.

### Find the skill

Match the brief to the right specialist skills — **load them phase-by-phase as each phase begins**, not all upfront:

| Need | Skill | Primary Tools / Libraries |
| --- | --- | --- |
| Grey-box prototype, balance bots, controls and hit feel | `greybox-and-feel` | Bundled starter and bots |
| 2D browser or mobile game, tilemaps, pixel art | `engine-2d-phaser` | Phaser 4, Tiled, Pixelorama |
| 3D browser world, foliage, PBR lookdev, shaders | `engine-3d-threejs` | Three.js, EZ-Tree, Vite + TypeScript |
| Desktop native 2D/3D (Godot, Bevy, Unity MCP, Unreal MCP) | `engine-native-godot-bevy` | Godot 4 (GDScript/C# + Jolt), Bevy, Unity MCP, Unreal EngineWire MCP |
| Sky, light, reflections, water, grass, terrain | `worlds-and-atmosphere` | three-geospatial, postprocessing, Ultra Water, WeedsJS, procedural-terrains |
| Random dungeons, mazes and maps that can be finished | `procedural-levels` | Bundled tile solver, WaveFunctionCollapse |
| Hand, face or body control by webcam | `gesture-controls` | MediaPipe |
| Rigid bodies, vehicles, ragdolls, destruction, CCD | `physics-and-destruction` | Rapier 2D/3D, Jolt Physics |
| Fire, smoke, explosions, trails, optical impact | `vfx-and-particles` | three.quarks (WebGL & WebGPU), pixelfx |
| 2D/3D heroes, anime avatars, rigging, lip-sync, motion | `characters-and-animation` | Mesh2Motion, three-vrm, Rigby2D, UniRig, Kimodo, HY-Motion-1.0 |
| Autonomous enemies (vision, memory, chase, NavMesh) | `game-ai-yuka` | Yuka |
| Procedural synths, arcade SFX, AI music, local voice acting | `audio-and-music` | Tone.js, ACE-Step 1.5/v1, jsfxr, Kokoro-82M |
| Generated 2D sprites, PBR textures, 3D GLBs, Blender | `ai-asset-pipeline` | Local GPU / TRELLIS & TRELLIS.2 / Material Maker / Blender MCP / img2threejs / paid APIs |
| UHD production handoff & deterministic GPU batches | `d20-orchestrator` | Production handoff contract, skill compose, D20 MCP |
| Jev skill chains, design-graph steering, token-optimised routing | `skill-chain-orchestrator` | TypeSafe Jev (+ Box/images), 1024-node matrix, high-end review only |
| Authoritative online multiplayer & rooms | `multiplayer-colyseus` | Colyseus 0.18 |
| QA captures, intro videos, profiling, PC/Mac/iOS/Android/itch.io | `package-and-ship` | Canvas inspector, `zoto` intro video pipeline, Genex Desktop, Tauri 2, Capacitor 9, butler |

**Optional external discipline reference (`gamedev-skills/awesome-gamedev-agent-skills`):** 82 Apache-2.0 engine/discipline/genre reference skills (Godot, Unity, Unreal, Bevy, Phaser, Three.js, Ebitengine, Defold, LÖVE, pygame, Roblox). Reference individual discipline patterns when helpful, but **do not install its router or overwrite `AGENTS.md`** alongside Open Game Studio (`game-director` stays the single studio director).

**Engine selection rule of thumb:**
- Remote/shareable browser 2D → `engine-2d-phaser` (Phaser 4 + Tiled + Pixelorama)
- Remote/shareable browser 3D → `engine-3d-threejs` (Three.js + Rapier/Jolt + three.quarks + Tone.js)
- Desktop native or deterministic video/cutscene rendering → `engine-native-godot-bevy` (Godot 4 with Jolt Physics, or Bevy for Rust ECS)

## 4. Quick Win First → Guided Refinement Ladder (Legacy 8 Stages Mapped)

Ship the user's smallest playable core loop first — **the game stays playable after every single step**. Sequence every standing quality bar (Ultra 60 fps fallbacks, adaptive soundtrack, intro video, security scanning, no Docker Hub publish) along the ladder instead of front-loading them ahead of playability.

| Rung (Legacy Stage) | Build Focus | Playtest Checkpoint & Multi-Select Refinement | Done Definition | Skills |
| --- | --- | --- | --- | --- |
| **0. Idea Elicitation** (Stage 1: Pitch) | Capture **the user's own idea**; never offer canned game concepts or fixed genre menus. If blank, discover from their words via multi-select questions + free-text `other`. | Reflect back the user's own sentence & check intent (`multi-select` tweaks + `other` grounded in what they said). | One-sentence pitch in the user's words + **one verb, one goal, one feedback moment** recorded in `design/game-brief.md`. | this skill |
| **1. Quick-Win Vertical Slice** (Stage 2: Grey box) | Ship the smallest playable browser core loop in flat grey shapes (real scale, seeded rules separate from visuals, one-key restart). Replace any structural template rules immediately. | **Try it now:** share local URL, controls, and one-line objective. **Stop: let the user play.** | Loads cleanly in browser, playable start→goal/fail→restart in `< 1 s`, zero console errors, user saw the **"try it now"** moment. | `greybox-and-feel` |
| **2. Core Loop Feel** (Stage 4: Feel) | Tune the primary verb first: input latency, squash/anticipation, hitstop, flash, camera response, starter zero-asset `jsfxr` SFX (`action`, `hit`, `hurt`, `reward`, `end`). | Short playtest: ask **multi-select** refinement questions (+ free-text `other`) derived from what felt snappy vs stiff in their run. | Core verb feels crisp, shake toggle & reduced-motion respected, game still playable after every tweak. | `greybox-and-feel`, `audio-and-music` |
| **3. Objectives & Clarity** (Stage 3: Fun check) | First-30s readability, telegraphs, risk/reward choices, win/loss feedback, and optional fairness bots over 40 seeds (`run_bots.mjs`). | Playtest & fun check (play three quick rounds): ask **did you want a fourth?** + **multi-select** clarity tweaks (+ `other`). **Only the user passes fun check.** | Goal/danger legible on sight, fast retry, bots pass fairness (if applicable), user confirms fun check (or marked `not confirmed`). | `greybox-and-feel` |
| **4. Content & Levels** (Stage 6a) | Expand escalation, encounters/AI, handcrafted opening beat, optional seeded level generation (`procedural-levels`), and extract shared `packages/*` when building multiple games. | Play a short progression arc; ask **multi-select** choices (+ `other`) on pacing, variety, and difficulty curve derived from play. | Cohesive multi-beat session with escalating choices and verified reachable objectives. | `procedural-levels`, `game-ai-yuka`, `physics-and-destruction` |
| **5. Art Direction & Audio** (Stages 5, 6b & 7) | Lock lighting/sky/color plan on grey boxes first (stop for mood check), then replace boxes with real silhouettes/assets/VFX and wire the full track-seeded adaptive soundtrack (`MusicSeed`). | Inspect live look & mix; ask **multi-select** mood/silhouette/audio refinements (+ `other`) grounded in the live build. | Mood, distinct silhouettes, VFX readability, and adaptive `MusicSeed` soundtrack respond to player actions (never silent/flat loop). | `worlds-and-atmosphere`, `characters-and-animation`, `vfx-and-particles`, `ai-asset-pipeline`, `audio-and-music` |
| **6. UX, Onboarding & Mobile** (Stages 7b–8a) | **Interactive show-how onboarding** per mechanic when introduced/unlocked (advances on real input, skippable, re-offers on struggle), **persistent Help Codex** on desktop/touch/gamepad (`@demos/guidance` in `zotoio/D20-games` `packages/guidance`), cohesive HUD, responsive desktop (`1280x720`) + mobile (`390x844`) layout, safe-area insets, touch controls, pause/mute/accessibility toggles. | Test on desktop + narrow viewport (plus touch/gamepad help access); ask **multi-select** UX/control refinements (+ `other`). | Zero clipped/overlapping HUD, every mechanic has interactive show-how + help codex entry, touch/keyboard/gamepad parity. | `engine-2d-phaser`, `engine-3d-threejs`, `gesture-controls`, `package-and-ship` |
| **7. Polish & Perf** (Stage 8b) | **Ultra 60 fps default with graceful fallbacks** plus **adaptive quality** (`@demos/quality`: capability Auto preset, `quality-first` fps lock on mobile, hysteresis governor, persisted settled level, Auto/Mobile/Low/Medium/High/Ultra override), visual scorecard (`>= 2.3`, min `2`), Jev visual-QA (`d20-visual-qa`), playtest rounds (`playtest_rounds.mjs`). | Review captures, contact sheet & frame times; ask **multi-select** top-defect priorities (+ `other`). | Zero console/page/404 errors, no memory leaks over restarts, adaptive-quality QA matrix recorded (mobile 6× locked 30/40/60 with p90 within 10% and no quality drop below the starting tier / laptop 4× / Ultra 60), fallback verified, final playtest round clean. | `package-and-ship`, `ai-asset-pipeline` |
| **8. Intro Video, Security & Release** (Stage 8c) | Creative **`zoto` GPU-rendered intro video** (10–25 s) with adaptive soundtrack & poster fallback in `README.md`, security scans (`scan-secrets`, `scan:agent-surface`, dependency audit), strict CSP/loopback, Tauri/Capacitor/`butler --dry-run`. **No Docker Hub publish.** | Watch intro & review security + dry-run summary; ask **multi-select** ship-target choices (+ `other`). **Explicit user approval before any live publish.** | Intro embedded w/ active audio verified, security scans clean, dry-run passes, zero unauthorized live publishes or Docker Hub pushes. | `package-and-ship`, `audio-and-music` |

### Standing Studio Rules (Sequenced Along the Ladder)

1. **User-first elicitation (Rung 0):** Never propose or default to a canned example game concept. Elicit the user's own idea first; if blank, discover via multi-select questions (+ free-text `other`) generated from what the user already said — never a fixed genre/idea list.
2. **Quick win first, playable at every step (Rungs 1–8):** Ship the smallest playable browser core loop (**one verb, one goal, one feedback moment**) with a **"try it now"** moment before expanding. Keep the build runnable after every refinement step.
3. **Novelty & anti-clone hygiene (Rung 0+):** Always steer toward a novel variant, complete break, or hostile homage — never named-IP reskins or trope sandwiches.
4. **Ultra 60 fps default with adaptive quality (Rung 7):** Target **Ultra 60 fps** on capable GPUs by default. Browser performance is adaptive based on capability (`@demos/quality`): Auto preset from GPU tier, cores, memory, screen × DPR, touch, and battery/power-saving; `targetFps` / `fpsPolicy` (`quality-first` default on mobile and low-power) so the governor lowers fps first (60 → 40 → 30 on refresh divisors, steady pacing) and degrades visual quality only as a last resort; desktop keeps Ultra 60 and may trim DPR, post-FX, particles, shadows, draw distance, and LOD; persisted settled level; manual override that always wins; viewmodels stay at LOD0. Keep WebGL2 fallback and `?grey`. See `references/adaptive-quality.md`.
5. **Creative `zoto`-rendered intro videos (Rung 8):** Before calling a finished full game complete, produce a creative, engaging intro video (10–25 s, showcasing the world, hook, core action, impact juice, and title sting) captured on **real GPU hardware on `zoto` (RTX 4090)** with real mixed audio (never a silent software-rendered clip). Embed it in the game's `README.md` with a clickable poster fallback image for GitHub, and optionally wire it as a skippable in-game title/attract sequence.
6. **Adaptive soundtrack & musical action SFX (Rung 2 starter → Rung 5 full → Rung 8 intro):** Every finished game **and** its `zoto`-rendered intro video must feature an adaptive soundtrack that dynamically responds to gameplay state, intensity, speed, transitions, and beats — never silent and never a flat static loop. Every track/biome/level owns a deterministic `MusicSeed` (BPM, root key, mode/scale, chord progression, motif, synth timbre). Continuous engines use multi-layered bassy synths (sub-bass root/fifth foundation + resonant detuned Reese/analog mid-bass opening with RPM/throttle/load + fifth/octave harmonic shimmer & boost/slipstream texture), action/weapon SFX are scale-tuned and micro-quantized, player action sequences (accelerate/brake/shoot) feed a rolling 1–2 bar `ActionPhraseLooper` ostinato whose groove score charges the boost bar and cranks a tension build into an Ultra-Bass Drop on boost/overdrive activation, and telemetry drives call-and-response fills, ducking, and filter sweeps without losing the track's seed identity (see `audio-and-music/SKILL.md` and `audio-and-music/references/sfx-and-voice-pipeline.md`).
7. **Shared workspace packages (`packages/*`) (Rung 4+):** In multi-game or demo repositories, extract reusable subsystems into shared workspace packages (`@demos/audio`, `@demos/guidance`, `@demos/quality`, `@demos/render`, `@demos/film`) instead of duplicating them inside individual `games/*` folders.
8. **Security scanning & no Docker Hub publish (Rung 8):** Run secret scans, agent-surface scans, and dependency audits before shipping; enforce strict CSP and loopback-only local servers; **never publish or push images to Docker Hub**.
9. **Mechanic onboarding & always-available help (every mode, Rung 6 / Release gate):** Environment management, weapons/guns, tools, and every other mechanic must give players an **interactive show-how** when first introduced or unlocked later: advances on real input, is skippable, and re-offers on struggle. Ship a **persistent help codex** reachable on desktop (`H` / `?` / `F1` / button), touch (`>= 44×44px` safe-area button), and gamepad (`Select`), using the reusable **`@demos/guidance`** kit in `zotoio/D20-games` (`packages/guidance`) as the reference implementation.
10. **Hero-quality first-person viewmodels (every mode when hands/held objects exist, Rung 5–7 / Release gate):** All hands or objects held by the player must be super high quality: sculpted articulated hands (never boxy mitts), hero PBR materials, a separate viewmodel layer with its own near plane and FOV (zero wall clipping/depth fighting), polished idle/move/action animations, and aspect-aware placement on mobile. Viewmodels stay at LOD0 on every quality preset.
11. **Adaptive quality (every mode, template default / Release gate):** Browser performance adapts to device capability. Ship the `@demos/quality` contract by default, record the mobile/laptop/Ultra QA matrix, and block shipping if mobile is not stably locked at 30/40/60 with p90 within 10% of target and no quality drop below the starting tier, if desktop Ultra is not locked at 60, if popping appears, or if the manual override fails.

**How the playtest checkpoints work**
- At each rung's checkpoint, give the user the playable link or build, the controls, a crisp summary of what changed, **multi-select refinement questions** (+ optional free-text `other`) grounded in that build, and the done check. End the turn and wait. Record choices in `artifacts/game-progress.md`.
- Only the user can pass the fun check (Rung 3). Bots prove a game is fair, not fun.
- If the user asked you to finish without stopping, or nobody can answer, carry on while keeping the game playable at every step. Mark each skipped stop as **not confirmed** in the progress file and in the final report.
- Do not start paid or slow asset jobs (or heavy Stage 5/8 work) before the quick win is playable and the fun check passes.
- Skip rungs that do not apply (e.g. a narrow edit to an existing game needs none of them). Say what you skipped.
- Commit after each working step, so a bad idea is easy to undo.

Packaging (Tauri, Capacitor) and publishing (`butler --dry-run` first; **never Docker Hub**) come at Rung 8, and only when requested.

For larger jobs, `references/studio-roles.md` says who owns what when work is split between agents.

## 5. Credentials, Cost, and Security Contract

- **Probe credentials safely** without reading secret values or sourcing untrusted shell rc files:
  ```bash
  node <this-skill-dir>/scripts/probe_credentials.mjs
  ```
  It inspects `process.env` only and prints `KEY=SET` or `KEY=MISSING`.
- **Confirm before spending:** Always state an estimated cost and get explicit user approval before the first paid image/3D/audio API call.
- **Confirm before publishing:** Never run live `butler push`, store uploads, or public releases without a passing dry-run/preview and explicit user approval.
- **Confirm before a model licence:** Model weights (and LoRAs — strictly `.safetensors` only, with pinned repo/commit SHA, base model version, and license recorded in manifests/reports) can have different terms from their code. Show the user the terms before downloading.
- **Keep local servers on loopback:** Bind Vite (`127.0.0.1`), ACE-Step (`127.0.0.1:8001`), Kimodo (`SERVER_NAME=127.0.0.1`), Unity MCP (`127.0.0.1:8080` or `stdio`), Unreal EngineWire (`127.0.0.1:3000`, remote tunnel off), and local Gradio model UIs to localhost.
- **Ask before connecting to editor MCPs or running outside code:** Blender MCP, Unity MCP, Unreal EngineWire MCP, and Genex Desktop native plugins execute code inside live user tools — always save work and get explicit approval first.
- **Package manager:** Use `pnpm` for JavaScript dependencies and install current patched stable versions (`vite >= 8.3.7`, `@capacitor/android|ios >= 8.5.1` or `9.x`, Tauri `>= 2.11.1`).

## 6. Evidence Verification & Jev Automated Visual-QA Checkpoints

Before spending frontier tokens or waiting on manual visual review at any visual checkpoint (Stage 5 lighting lock, Stage 6 hero GLB/turntable swap, Stage 8 60 fps gameplay & intro video), run the cheap **Jev visual-QA gate** (`ai-asset-pipeline/scripts/visual_qa_jev.py` / `d20-visual-qa` / MCP `d20_visual_qa`, reading `JEV_API_KEY` from env; `--dry-run` / `--mock` for CI):

```bash
# Asset checkpoint (post-ComfyUI / TRELLIS.2 / Blender <25k-tri GLB + turntable)
python3 ../ai-asset-pipeline/scripts/visual_qa_jev.py \
  --mode asset --style-ref design/org1.jpg \
  --candidate turntable=artifacts/hero-assets/hero/hero_turntable_sheet.png \
  --glb artifacts/hero-assets/hero/hero_final.glb

# Live gameplay checkpoint (post-Playwright 60 fps WebGL capture)
node ../package-and-ship/scripts/capture_webgl_60fps.mjs \
  --url http://127.0.0.1:5188 --out artifacts/capture-60fps \
  --style-ref design/org1.jpg --run-qa
```

Fix every item in `fix_instructions` and re-run until `pass: true` before escalating to frontier qualitative review or human sign-off.

Before claiming a browser game is complete, declare the expected viewport/state captures in `artifacts/evidence.json` (see `references/evidence-manifest.md`), capture them with `package-and-ship/scripts/inspect_canvas.mjs`, and verify coverage:

```bash
python3 <this-skill-dir>/scripts/check_evidence.py ./my-game --manifest artifacts/evidence.json
```

Report what actually ran, observed metrics, controls, local URL or build artifact, and any remaining limitations. Never substitute a completion claim for missing evidence.
