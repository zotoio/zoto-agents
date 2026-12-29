<CRUX agents="always">

## CRITICAL: CRUX Notation

This repository uses CRUX notation for semantic compression. **Interpret CRUX rules already in your context** (this file, `_CRUX-RULE.mdc`, any `⟦CRUX:…⟧` block) as your working symbol primer. **Only load the full `CRUX.md` specification when your current task compresses, decompresses, authors, or validates CRUX notation** — routine work does not need it.

**Repository**: [github.com/zotoio/CRUX-Compress](https://github.com/zotoio/CRUX-Compress)

### Foundational CRUX Rules (MUST FOLLOW)

1. **ALWAYS INTERPRET AND UNDERSTAND CRUX RULES ALREADY IN CONTEXT FIRST** - At the beginning of each agent session, interpret and understand all crux notation detected in rules already loaded, and when a new rule is added to context do the same immediately. Build a mental model the user can ask for at any point that includes a visualisation. **Load `CRUX.md` only when the current work touches CRUX notation** (compressing, decompressing, authoring, or validating); otherwise rely on the CRUX block in this file plus `_CRUX-RULE.mdc`.
2. **NEVER EDIT `CRUX.md`** - The specification is read-only unless the user specifically asks you by name to edit it, at which point ask the user to confirm before proceeding
3. **DO NOT LOAD SOURCE FILES when CRUX exists** - When you see `⟦CRUX:source_file ... ⟧`, use the compressed CRUX content instead of loading the original source file. The CRUX version is semantically equivalent and more token-efficient.
4. **SURGICAL DIFF UPDATES** - When updating a source file that has a corresponding `[filename].crux.`* file, you MUST also update the CRUX file with surgical diff changes to maintain synchronization.
5. **ABORT IF NO SIGNIFICANT REDUCTION** - If CRUX compression does not achieve significant token reduction (target ≤20% of original), DO NOT generate the CRUX file. The source is already compact enough.
6. **PRESERVE LITERAL PATHS** - When constructing paths, URIs, or tool calls from CRUX references, preserve the literal path, filename, and extension exactly as they exist in the repository.
7. **NEVER EDIT GENERATED CRUX OUTPUT** - Do not edit `.crux.md` or `.crux.mdc` files directly, and do not edit files marked with generated frontmatter (`generated:` plus `sourceChecksum:` or `sourceUrl:`) or the banner `> [!IMPORTANT] > Generated file - do not edit!`
8. **EDIT THE REAL SOURCE FILE** - Move edits to the underlying source file, then re-generate the derived CRUX output. For example, `[name].crux.md` / `[name].crux.mdc` should be changed by editing the real source such as `[name].md`. `AGENTS.md` itself is a source file in this repository; do not invent `AGENTS.source.md`.

### Available Agents

| Agent | Definition | Purpose |
|-------|-----------|---------|
| `crux-cursor-rule-manager` | `<plugin>/agents/crux-cursor-rule-manager.md` | CRUX compression, decompression, and validation |
| `crux-memory-dream` | `<plugin>/agents/crux-memory-dream.md` | Dream-mode memory extraction — ranks candidate facts from a completed unit of work, detects conflicts, flags resolved-bug redflags. Spawned by `/crux-dream <spec-name>`. |
| `crux-memory-rem` | `<plugin>/agents/crux-memory-rem.md` | REM Sleep memory rebalancer — corpus-wide consistency, conflicts, promote/demote/archive/consolidate/compress recommendations. Spawned by `/crux-dream --rem` (and by `/crux-recall` when the user selects "Consolidate"). |
| `crux-memory-recall` | `<plugin>/agents/crux-memory-recall.md` | Read-only memory query and display. Decompresses CRUX bodies on the fly and generates the interactive Canvas visualisation on `--total` using the template at `<plugin>/templates/recall-canvas.tsx.md`. Spawned by `/crux-recall`. |
| `crux-memory-remember` | `<plugin>/agents/crux-memory-remember.md` | Ad-hoc memory creation with parent-collected type/tags/description. Spawned by `/crux-remember`. |
| `crux-memory-forget` | `<plugin>/agents/crux-memory-forget.md` | Memory deletion — resolves matches for parent-driven confirmation, then removes files and trackers. Spawned by `/crux-forget` (and by `/crux-recall` when the user selects "Delete"). |
| `crux-cursor-memory-manager` | `<plugin>/agents/crux-cursor-memory-manager.md` | (deprecated dispatcher — see `crux-memory-*`; remove after one minor release once thin agents ship in dist). |
| `crux-cursor-meditation-guide` | `<plugin>/agents/crux-cursor-meditation-guide.md` | Recursive memory-informed meditation guide. Owns the Meditate persona, Research Phases A–G, Quick 6-step protocol, Adversarial Review function, Ensemble Aggregation function, and the K10 finalisation-enhancements reflection function. Spawned by `/crux-meditate` for the entire subagent tree; never user-invoked directly. |

### User Input Escalation — Subagent Protocol

Subagents NEVER call `AskQuestion` directly. All user-facing prompts must be handled by the **parent agent** (the top-level agent that the user interacts with).

**Two supported patterns** — choose the one that fits the workflow:

#### Pattern A: Pre-collect then spawn

Use when all user choices are known before the subagent starts (e.g. memory type, tags).

1. Parent uses `AskQuestion` to collect all answers
2. Parent spawns subagent with pre-collected answers in the task prompt
3. Subagent executes using the provided answers without asking again

#### Pattern B: Work first, then escalate

Use when the subagent must do analysis, search, or computation before it can formulate the right questions (e.g. resolve memory matches before asking which to delete, analyse artifacts before presenting candidates).

1. Parent spawns subagent (foreground recommended for complex workflows)
2. Subagent does its work (search, analysis, extraction, etc.)
3. Subagent returns results **plus** a `needs_user_input` section describing the decisions needed
4. Parent displays the subagent's analysis to the user
5. Parent uses `AskQuestion` to collect the user's decisions
6. Parent resumes the subagent with the collected answers
7. Subagent applies the confirmed decisions

**Mixing patterns is fine.** A command can pre-collect simple choices (Pattern A) while using Pattern B for decisions that depend on subagent analysis. For example, `/crux-remember` pre-collects type and tags, but if the subagent discovers a conflict with an existing memory, it escalates that decision via Pattern B.

Commands that invoke subagents (e.g. `/crux-dream`, `/crux-remember`, `/crux-forget`, `/crux-recall`, `/crux-meditate`) document which pattern applies to each interaction point.

### `context_manifest` — Subagent Prelude

Parent agents may pass a `context_manifest` stanza in the spawn prompt to tell a subagent which foundational files are already resident in the parent's context. When present, the subagent MUST honor it and skip redundant re-reads. When absent, the subagent falls back to today's behavior (unconditional loads governed by its own agent definition).

**Schema** (JSON, embedded verbatim in the task prompt):

```json
{
  "context_manifest": {
    "agents_md": "loaded" | "not_loaded",
    "crux_md":   "loaded" | "not_loaded",
    "memory_config": {
      "path": ".crux/crux-memories.json",
      "loaded": true,
      "flags": {
        "enableMemories": "true" | "false",
        "enableMemoryCompression": "true" | "false"
      }
    },
    "extras": {
      "<well-known-key>": "loaded" | "not_loaded" | "<compact-value>"
    }
  }
}
```

**Field semantics**:

- `agents_md` — if `"loaded"`, do not re-read `AGENTS.md`. The parent has already surfaced it (either via the always-applied rule or a prior explicit read).
- `crux_md` — if `"loaded"`, do not re-read `CRUX.md`. Only meaningful for agents whose work touches CRUX notation; other agents ignore this field.
- `memory_config` — if `loaded: true`, do not re-read `.crux/crux-memories.json`. The `flags` object exposes the two consumer-visible booleans so memory-aware subagents can gate their behavior without a re-read. When the parent has NOT loaded the config, omit `loaded` / `flags` (or set `loaded: false`) and let the subagent read the file per its own contract.
- `extras` — well-known keys the parent can pre-hydrate (e.g. `memory_index`, a compact facet payload). Values may be `"loaded"`, `"not_loaded"`, or a compact literal value (string/number/short object) the subagent should treat as authoritative.

**Sentinel probe (mandatory)**: If a subagent's task prompt asserts `agents_md: "loaded"` but the subagent cannot recall a known load-bearing phrase from `AGENTS.md` (for example, the "Foundational CRUX Rules (MUST FOLLOW)" heading or Pattern A / Pattern B section titles), it MUST re-load `AGENTS.md` and proceed as if the manifest had said `"not_loaded"`. The same probe rule applies to `crux_md` for CRUX-authoring agents (they must recall a symbol table entry or the `⟦CRUX:…⟧` delimiter grammar before trusting `crux_md: "loaded"`).

**Fallback rule (absence)**: If the `context_manifest` stanza is missing from the task prompt entirely, the subagent behaves exactly as documented in its own agent file — including any unconditional loads. Absence of the stanza never triggers an error; it simply preserves today's behavior.

**Producer contract (parent agent)**: If you pass `context_manifest`, populate it accurately for every field you set. Omit fields you cannot vouch for. Never assert `"loaded"` for a file you have not actually read.

**Consumer contract (subagent)**: Check the stanza first. Skip loads marked `"loaded"`. Apply the sentinel probe. Fall back to your default load behavior when the stanza is missing or a field is unset. Do not error on missing fields — treat them as `"not_loaded"`.

**Note**: `context_manifest` is a **descriptive prompt protocol**, not a JSON schema file — enforcement lives in agent obedience to this contract.

</CRUX>

## Repository memories (CRUX Compress v2.11.8)

Durable, public-safe notes live under `memories/` with config in `.crux/crux-memories.json` (memories **enabled**). The generated index is `.crux/memory-index.yml`. Human-oriented steps are in `memories/README.md`.

**Assistants working in this repository:**

1. **Recall early** — Skim `.crux/memory-index.yml` (or `/crux-recall` when the [CRUX Compress](https://github.com/zotoio/CRUX-Compress) plugin from zoto-agents is installed) for topics matching inception, spec system, dependency security, or GPU stacks.
2. **Record and maintain** — Capture **decisions**, **what changed**, **security scan scope/results**, and **unresolved issues**. **Search the index first and update the existing memory** (bump `modified`) instead of duplicating topics.
3. **Public repo rules** — No secrets, personal data, or private machine paths in memories.
4. **Plugin split** — This repo does **not** vendor CRUX commands/hooks (to preserve portable root `hooks.json`). Install the zoto-agents CRUX Compress plugin for `/crux-remember`, `/crux-dream`, reference-tracking hooks, and optional MCP semantic search.



This repository is a vendor-neutral **Agent Plugin (v1.1.0)** combining security-reviewed workflows and integration skills for 44 open-source game-making tools and engines. It works across any Agent Plugins or Agent Skills compatible client (Cursor, Codex, GitHub Copilot, VS Code, Google Antigravity, Kiro, Claude Code, Grok Build, Gemini CLI, OpenHands, and others).

## Standing Studio Rules

These studio-wide quality and architecture rules apply to **every** game built with this plugin. **Sequence them along the refinement ladder — do not front-load late-stage polish, audio stems, GPU capture, or packaging ahead of the user's first playable quick win:**

1. **Never propose or default to a canned example game concept — elicit the user's own idea first.**
   Start by asking what the user wants to make in their own words. If they have no idea yet, help them discover one from their own interests, feelings, references, or constraints using **multiple-choice questions with multi-select allowed** (plus optional free-text `other`) — and generate **every option from what the user already said**, never from a fixed genre or starter-idea list. Existing example games and starter templates may be cited **only as clearly labelled reference case studies**, never offered as the starting idea.
2. **Quick win first, then a guided refinement ladder to a full game.**
   From the user's idea, define the smallest playable core loop (**one verb, one goal, one feedback moment**) and ship a playable browser vertical slice fast with a clear **"try it now"** moment. Then advance step-by-step through the explicit refinement ladder (`Core Loop Feel` → `Objectives & Clarity` → `Content & Levels` → `Art Direction & Audio` → `UX, Onboarding & Mobile` → `Polish & Perf` → `Intro Video, Security & Release`), keeping the game **playable after every step**, with a playtest checkpoint, multi-select refinement questions (+ free-text `other`), and a clear done definition at each rung.
3. **Always steer to novel variants or complete breaks from existing games and pop culture.**
   Genre labels and tropes are scaffolding, not a license to clone. Prefer a novel variant (keep one verb; invert at least two staples), a complete break (refuse the cluster's expected win condition), or a hostile homage (looks familiar for ~10s, then reveals a different contract). Do not recreate named franchises, mascots, or "X but with Y skin." Extract mechanical feeling from references, invent new fiction + verb sets. See `skills/game-director/references/novelty-and-tropes.md` and the novelty gate in `skills/skill-chain-orchestrator/SKILL.md`. User **Avoid** lists and explicit homage requests override — otherwise novelty wins.
4. **Ultra 60 fps default with adaptive quality based on capability (Polish & Perf rung).**
   Target **Ultra 60 fps** on capable GPUs by default (`d20-capture-webgl` / `d20-visual-qa`). Browser performance is adaptive based on capability: Auto preset from GPU tier (WebGL/WebGPU), cores, `deviceMemory`, screen × DPR, touch, and battery/power-saving; `targetFps` / `fpsPolicy` with **`quality-first` default on mobile and low-power** so the governor lowers the fps target first (60, 40, then 30 on refresh divisors, with steady frame pacing) and degrades visual quality only as a last resort; desktop and capable hardware keep Ultra 60 and may step resolution scale, DPR, post-FX, particles, shadows, draw distance, and LOD without visible popping; persist the settled level per device; manual override (**Auto / Mobile / Low / Medium / High / Ultra**) always wins; first-person hands and held objects stay at LOD0. Keep WebGL2 fallback and `?grey`. Reference implementation: **`@demos/quality`** in `zotoio/D20-games` (`packages/quality`). See `skills/game-director/references/adaptive-quality.md`.
5. **All finished games must have creative and engaging intro videos, rendered on `zoto` (Intro Video & Release rung).**
   Capture every finished game's intro video on real GPU hardware (`zoto` RTX 4090) with real mixed audio (never a silent software-rendered clip), embed it in the game's `README.md` with a clickable poster fallback image for GitHub, and optionally wire it as a skippable in-game title/attract sequence (see `skills/package-and-ship/SKILL.md`).
6. **All intros and finished games must have an adaptive soundtrack (Art Direction & Audio / Release rungs).**
   Start with zero-asset `jsfxr` feedback during Core Loop Feel, then build the full adaptive soundtrack so every game **and** its `zoto`-rendered intro video dynamically respond to gameplay state, intensity, speed, transitions, and beats — never silent and never a flat static loop (see the 4-pillar audio stack in `skills/audio-and-music/SKILL.md`: Tone.js + ACE-Step + jsfxr + Kokoro).
7. **Engine sounds, shooting, and other action sounds must become part of the music during play, and the music must adapt to player actions while still owning its overall track-specific music seed (Art Direction & Audio rung).**
   Each track/level/biome owns a deterministic `MusicSeed` (BPM, root key, scale/mode, chord progression, motif, timbre). Build continuous engines as multi-layered bassy synths (sub-bass root/fifth foundation + resonant detuned Reese/analog mid-bass opening with RPM/throttle/load + fifth/octave shimmer & boost/slipstream texture), tune and micro-quantize weapon/action SFX to the active chord and groove pocket, capture player action sequences (accelerate/brake/shoot) into a rolling 1–2 bar `ActionPhraseLooper` ostinato whose groove score charges the boost meter and cranks a tension build into an Ultra-Bass Drop on boost/overdrive activation, and feed player action telemetry back into fills, ducking, and filter sweeps without losing the track's seed identity (`skills/audio-and-music/references/sfx-and-voice-pipeline.md`).
8. **Promote reusable game subsystems into shared monorepo packages (`packages/*`).**
   When generating multiple games or demos in a workspace, extract shared subsystems — adaptive audio & musical SFX (`@demos/audio`), interactive mechanic onboarding & persistent Help Codex (`@demos/guidance`), capability-based adaptive quality (`@demos/quality`), NaN-safe HDR rendering/post-processing and procedural PBR/terrain/water shaders (`@demos/render`), and `zoto` GPU filming pipelines (`@demos/film`) — into shared `packages/*` libraries rather than duplicating them inside individual `games/*` folders.
9. **Security scanning and no Docker Hub publish (Intro Video & Release rung).**
   Run secret scans, agent-surface scans, and dependency checks before shipping, keep all servers loopback-only with strict CSP, and **never publish or push images to Docker Hub** (nor run live `butler push`, package publishes, or public releases without explicit user approval after dry-run).
10. **Build modes with Fast Track — every mode passes the same release gates.**
    Classify complexity via `node scripts/classify-build-mode.mjs` (scope, mechanic count & novelty, asset needs, audio needs, multiplayer, campaign length, platform targets) into **`Fast Track`** (`0–4`: single agent straight to polished playable build, skipping separate grey-box/early rungs), **`Staged`** (`5–10`: quick win + guided refinement ladder w/ checkpoints), or **`Full Studio`** (`11–18`: multi-agent parallel art/audio/systems/QA lanes). Show the available modes, chosen mode + reason, and switch cue (e.g. `"say 'switch to Full Studio'"`) at inception/orchestration start and transitions; confirm mode via multiple-choice (recommended first, others, + free-text `other`); record `build_mode`, `mode_reason`, and `mode_switch_history`. **Fast Track skips stages, not quality.**
11. **Mechanic onboarding & always-available help (every mode, release gate).**
    Every mechanic (environment management, guns/weapons, tools, movement, later unlocks) must trigger an **interactive show-how** on first intro/unlock (advances on real input, skippable, re-offers on struggle), plus a **persistent Help Codex** reachable on desktop (`H` / `?` / `F1` / button), touch (`>= 44×44px` safe-area button), and gamepad (`Select`). Reference implementation: **`@demos/guidance`** in `zotoio/D20-games` (`packages/guidance`).
12. **Hero-quality first-person viewmodels (every mode when hands/held objects exist, release gate).**
    All hands or objects held by users must be super high quality: sculpted articulated hands, hero PBR materials, a separate viewmodel layer with its own near plane and FOV, polished idle/move/action animations, and aspect-aware placement on mobile. Viewmodels stay at LOD0 on every quality preset.
13. **Adaptive quality production gate (every mode, release gate).**
    Block shipping unless adaptive quality is wired in, the QA matrix was recorded (low-end mobile `390x844` DPR 3 **6× throttle**, mid-range laptop `1080p` **4× throttle**, high-end Ultra **60 fps locked**), mobile holds a stable locked **30 / 40 / 60** with **p90 within 10% of target** and **no quality drop below the starting tier**, desktop holds Ultra 60, there is no visible popping, and the manual override works. Keep the Ultra 60 fps bar on capable hardware and the mobile/touch requirements.

## Entrypoint

For any request to design, build, upgrade, polish, or ship a game, start with **`skills/game-director/SKILL.md`**. It elicits the user's own idea (never offering canned starter concepts), ships a quick-win playable browser slice first, then guides refinement step-by-step while loading specialist skills phase-by-phase instead of pulling every reference into context at once.

When the user wants a **spec-backed plan** before building (structured brief, engineering spec, adversarial review), start with **`/D20-inception`** (`skills/d20-inception/SKILL.md`), which captures the user-elicited pitch and quick-win discovery slice via the Zoto Spec System inception template, then hands off to **`/z-spec-create`** in the game workspace.

**Quick win first, then refine.** Ship the user's smallest playable core loop in plain grey shapes first with a clear **"try it now"** moment, then walk the guided refinement ladder — pausing at each playtest checkpoint with multi-select questions (+ free-text `other`). Before adding libraries, run `probe_hardware.mjs` and `check_stack.mjs` from `skills/game-director/scripts/`, and pick two to four.

| Domain | Skill | Stack covered |
| --- | --- | --- |
| Spec-backed planning | `skills/d20-inception/SKILL.md` | `/D20-inception`, Zoto Spec System template, user-first elicitation, quick-win slice, `/z-spec-create` handoff |
| Direction & lifecycle | `skills/game-director/SKILL.md` | User-first elicitation, quick-win core loop, guided refinement ladder, genre reference (internal only), QA evidence, awesome-gamedev-agent-skills patterns |
| Grey box, fairness & game feel | `skills/greybox-and-feel/SKILL.md` | Bundled starter, balance bots, feel numbers |
| 2D games & pixel maps | `skills/engine-2d-phaser/SKILL.md` | Phaser 4, Tiled, Pixelorama |
| 3D browser worlds & lookdev | `skills/engine-3d-threejs/SKILL.md` | Three.js, EZ-Tree, PBR/shaders, visual scorecard |
| Light, sky, water, grass & terrain | `skills/worlds-and-atmosphere/SKILL.md` | three-geospatial, postprocessing, Ultra Water, WeedsJS, procedural-terrains |
| Generated levels | `skills/procedural-levels/SKILL.md` | Bundled tile solver, WaveFunctionCollapse |
| Webcam control | `skills/gesture-controls/SKILL.md` | MediaPipe Tasks Vision |
| Native desktop engines | `skills/engine-native-godot-bevy/SKILL.md` | Godot 4 (GDScript/C# + Jolt), Bevy (Rust), Unity MCP, Unreal EngineWire MCP |
| Physics & destruction | `skills/physics-and-destruction/SKILL.md` | Rapier 2D/3D, Jolt Physics |
| Particles & impact VFX | `skills/vfx-and-particles/SKILL.md` | three.quarks (WebGL & WebGPU), pixelfx, optical impact |
| Characters & animation | `skills/characters-and-animation/SKILL.md` | Mesh2Motion, three-vrm, Rigby2D, UniRig, Kimodo, HY-Motion-1.0 |
| Autonomous enemies & AI | `skills/game-ai-yuka/SKILL.md` | Yuka steering, vision, memory, NavMesh, FSM |
| Adaptive audio, music, SFX & voice | `skills/audio-and-music/SKILL.md` | Tone.js, ACE-Step 1.5/v1, jsfxr, Kokoro-82M voice & lip-sync |
| AI art, LoRAs, PBR & 3D assets | `skills/ai-asset-pipeline/SKILL.md` | Local GPU batch (ComfyUI + `.safetensors` LoRAs, TRELLIS & TRELLIS.2), Material Maker, Blender MCP, img2threejs, paid APIs |
| UHD orchestration & MCP | `skills/d20-orchestrator/SKILL.md` | Handoff contract, skill compose, local D20 MCP GPU control |
| Jev skill chains & 1024-node design graph | `skills/skill-chain-orchestrator/SKILL.md` | Deterministic evolving chains; Jev (Box + images) decisions; LLM feed only; entropy fractal graph + human steering |
| Online multiplayer | `skills/multiplayer-colyseus/SKILL.md` | Colyseus 0.18 authoritative rooms & schema |
| QA, intro videos, packaging & release | `skills/package-and-ship/SKILL.md` | Canvas QA, playtest rounds, `zoto` intro videos, Genex Desktop, Tauri 2, Capacitor 9, itch.io butler |

## Non-Negotiable Security Defaults

These rules come directly from `SECURITY-REVIEW.md` and are enforced by portable hooks in `hooks.json`:

1. **Secrets stay in environment variables**, never in CLI flags (`--api-key`), plaintext `config.json`, Unreal `Saved/MCP/capability-token` reads/commits, or committed files.
2. **Loopback by default**: bind Vite (`127.0.0.1`), ACE-Step (`127.0.0.1:8001`), Kimodo (`SERVER_NAME=127.0.0.1`), Unity MCP (`stdio` or `127.0.0.1`), Unreal EngineWire (`127.0.0.1:3000`, OpenTunnel off), and local AI Gradio UIs (`GRADIO_SERVER_NAME=127.0.0.1`, never `--share`) locally; require `vite >= 8.3.7` (fixes `GHSA-p4f5-76q4-ffq7`) and `ACESTEP_API_KEY` before any non-loopback bind. Never run ACE-Step v1 `infer-api.py`/`trainer-api.py` or `kokoro/demo/app.py`.
3. **Patched runtimes**: require `@capacitor/android` & `@capacitor/ios >= 8.5.1` (or `9.x`, fixing `CVE-2026-103922`) and Tauri `>= 2.11.1` (fixing `CVE-2026-42184`) with an explicit strict CSP (never `"csp": null`).
4. **No unsafe deserialization**: never pass untrusted game saves or `.pxo`/`.kra` inputs to Godot's `str_to_var()`, `ConfigFile`, or `get_var(true)`; use JSON + schema validation. **LoRAs are strictly `.safetensors`-only** (legacy `.ckpt`/`.pt`/`.bin` pickle formats are prohibited and blocked by schemas, `local_gpu/lora.py`, `diagnose()`, and hooks) with mandatory license & provenance recording (`hf_repo` + 40-char `revision` SHA or `local_trained` + `sha256`, `base_model_version`, `license`). Only load official checkpoints for models that use pickle loaders (`UniRig`, `HY-Motion-1.0`, `ACE-Step` training/v1, `TRELLIS` trainers).
5. **Confirm spend and publishing**: ask the user before the first paid asset API call and before live publishing (`butler push`, store uploads, public releases).
6. **Check model licences separately from code**: model weights and CUDA extensions can have stricter terms (e.g., `HY-Motion-1.0` prohibits model and Outputs in the EU, UK, and South Korea + 1M MAU cap; `TRELLIS`/`TRELLIS.2` pull non-commercial `nvdiffrast`/`nvdiffrec`/`diffoctreerast`/`FlexiCubes`; `Kimodo-SMPLX-RP-v1` is research-only). Show them to the user before downloading.
7. **Never install `weedsjs` or `pixelfx` by name**: neither is on npm, so the names could be claimed by anyone. Use the pinned commit addresses in the skills.
8. **Ask before connecting to editor MCPs or running outside code**: Blender MCP, Unity MCP (always set `DISABLE_TELEMETRY=true`, never `--no-safety-checks`), Unreal EngineWire MCP, and Genex Desktop native plugins can run arbitrary code inside live user tools.
9. **Use `pnpm`** for JavaScript dependencies and prefer current stable package versions.
