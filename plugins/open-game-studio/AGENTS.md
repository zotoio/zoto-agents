# Open Game Studio — Agent Instructions

This repository is a vendor-neutral **Agent Plugin (v1.1.0)** combining security-reviewed workflows and integration skills for 44 open-source game-making tools and engines. It works across any Agent Plugins or Agent Skills compatible client (Cursor, Codex, GitHub Copilot, VS Code, Google Antigravity, Kiro, Claude Code, Grok Build, Gemini CLI, OpenHands, and others).

## Standing Studio Rules

These studio-wide quality and architecture rules apply to **every** game built with this plugin:

1. **Always steer to novel variants or complete breaks from existing games and pop culture.**
   Genre labels and tropes are scaffolding, not a license to clone. Prefer a novel variant (keep one verb; invert at least two staples), a complete break (refuse the cluster's expected win condition), or a hostile homage (looks familiar for ~10s, then reveals a different contract). Do not recreate named franchises, mascots, or "X but with Y skin." Extract mechanical feeling from references, invent new fiction + verb sets. See `skills/game-director/references/novelty-and-tropes.md` and the novelty gate in `skills/skill-chain-orchestrator/SKILL.md`. User **Avoid** lists and explicit homage requests override — otherwise novelty wins.
2. **All games must have creative and engaging intro videos, rendered on `zoto`.**
   Capture every game's intro video on real GPU hardware (`zoto` RTX 4090) with real mixed audio (never a silent software-rendered clip), embed it in the game's `README.md` with a clickable poster fallback image for GitHub, and optionally wire it as a skippable in-game title/attract sequence (see `skills/package-and-ship/SKILL.md`).
3. **All intros and games must have an adaptive soundtrack.**
   Every game **and** its `zoto`-rendered intro video must feature an adaptive soundtrack that dynamically responds to gameplay state, intensity, speed, transitions, and beats — never silent and never a flat static loop (see the 4-pillar audio stack in `skills/audio-and-music/SKILL.md`: Tone.js + ACE-Step + jsfxr + Kokoro).
4. **Engine sounds, shooting, and other action sounds must become part of the music during play, and the music must adapt to player actions while still owning its overall track-specific music seed.**
   Each track/level/biome owns a deterministic `MusicSeed` (BPM, root key, scale/mode, chord progression, motif, timbre). Build continuous engines as multi-layered bassy synths (sub-bass root/fifth foundation + resonant detuned Reese/analog mid-bass opening with RPM/throttle/load + fifth/octave shimmer & boost/slipstream texture), tune and micro-quantize weapon/action SFX to the active chord and groove pocket, capture player action sequences (accelerate/brake/shoot) into a rolling 1–2 bar `ActionPhraseLooper` ostinato whose groove score charges the boost meter and cranks a tension build into an Ultra-Bass Drop on boost/overdrive activation, and feed player action telemetry back into fills, ducking, and filter sweeps without losing the track's seed identity (`skills/audio-and-music/references/sfx-and-voice-pipeline.md`).
5. **Promote reusable game subsystems into shared monorepo packages (`packages/*`).**
   When generating multiple games or demos in a workspace, extract shared subsystems — adaptive audio & musical SFX (`@demos/audio`), NaN-safe HDR rendering/post-processing and procedural PBR/terrain/water shaders (`@demos/render`), and `zoto` GPU filming pipelines (`@demos/film`) — into shared `packages/*` libraries rather than duplicating them inside individual `games/*` folders.

## Entrypoint

For any request to design, build, upgrade, polish, or ship a game, start with **`skills/game-director/SKILL.md`**. It runs a short genre-aware brief when needed and loads specialist skills phase-by-phase instead of pulling every reference into context at once.

**Fun before polish.** New games start as flat grey boxes and move through eight stages. Stop and show the user after the grey box, after game feel, and after lighting. Before adding libraries, run `probe_hardware.mjs` and `check_stack.mjs` from `skills/game-director/scripts/`, and pick two to four.

| Domain | Skill | Stack covered |
| --- | --- | --- |
| Direction & lifecycle | `skills/game-director/SKILL.md` | Briefs, genre defaults, stage gates, QA evidence, awesome-gamedev-agent-skills patterns |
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
| AI art, PBR & 3D assets | `skills/ai-asset-pipeline/SKILL.md` | Local GPU batch (TRELLIS & TRELLIS.2, ComfyUI), Material Maker, Blender MCP, img2threejs, paid APIs |
| UHD orchestration & MCP | `skills/d20-orchestrator/SKILL.md` | Handoff contract, skill compose, local D20 MCP GPU control |
| Jev skill chains & 1024-node design graph | `skills/skill-chain-orchestrator/SKILL.md` | Deterministic evolving chains; Jev (Box + images) decisions; LLM feed only; entropy fractal graph + human steering |
| Online multiplayer | `skills/multiplayer-colyseus/SKILL.md` | Colyseus 0.18 authoritative rooms & schema |
| QA, intro videos, packaging & release | `skills/package-and-ship/SKILL.md` | Canvas QA, playtest rounds, `zoto` intro videos, Genex Desktop, Tauri 2, Capacitor 9, itch.io butler |

## Non-Negotiable Security Defaults

These rules come directly from `SECURITY-REVIEW.md` and are enforced by portable hooks in `hooks.json`:

1. **Secrets stay in environment variables**, never in CLI flags (`--api-key`), plaintext `config.json`, Unreal `Saved/MCP/capability-token` reads/commits, or committed files.
2. **Loopback by default**: bind Vite (`127.0.0.1`), ACE-Step (`127.0.0.1:8001`), Kimodo (`SERVER_NAME=127.0.0.1`), Unity MCP (`stdio` or `127.0.0.1`), Unreal EngineWire (`127.0.0.1:3000`, OpenTunnel off), and local AI Gradio UIs (`GRADIO_SERVER_NAME=127.0.0.1`, never `--share`) locally; require `vite >= 8.3.7` (fixes `GHSA-p4f5-76q4-ffq7`) and `ACESTEP_API_KEY` before any non-loopback bind. Never run ACE-Step v1 `infer-api.py`/`trainer-api.py` or `kokoro/demo/app.py`.
3. **Patched runtimes**: require `@capacitor/android` & `@capacitor/ios >= 8.5.1` (or `9.x`, fixing `CVE-2026-103922`) and Tauri `>= 2.11.1` (fixing `CVE-2026-42184`) with an explicit strict CSP (never `"csp": null`).
4. **No unsafe deserialization**: never pass untrusted game saves or `.pxo`/`.kra` inputs to Godot's `str_to_var()`, `ConfigFile`, or `get_var(true)`; use JSON + schema validation. Only load official checkpoints for models that use pickle loaders (`UniRig`, `HY-Motion-1.0`, `ACE-Step` training/v1, `TRELLIS` trainers).
5. **Confirm spend and publishing**: ask the user before the first paid asset API call and before live publishing (`butler push`, store uploads, public releases).
6. **Check model licences separately from code**: model weights and CUDA extensions can have stricter terms (e.g., `HY-Motion-1.0` prohibits model and Outputs in the EU, UK, and South Korea + 1M MAU cap; `TRELLIS`/`TRELLIS.2` pull non-commercial `nvdiffrast`/`nvdiffrec`/`diffoctreerast`/`FlexiCubes`; `Kimodo-SMPLX-RP-v1` is research-only). Show them to the user before downloading.
7. **Never install `weedsjs` or `pixelfx` by name**: neither is on npm, so the names could be claimed by anyone. Use the pinned commit addresses in the skills.
8. **Ask before connecting to editor MCPs or running outside code**: Blender MCP, Unity MCP (always set `DISABLE_TELEMETRY=true`, never `--no-safety-checks`), Unreal EngineWire MCP, and Genex Desktop native plugins can run arbitrary code inside live user tools.
9. **Use `pnpm`** for JavaScript dependencies and prefer current stable package versions.
