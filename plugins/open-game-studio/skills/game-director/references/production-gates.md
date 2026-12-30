# Production Stages & Rigor Tiers

Scale ceremony to the user's request. Never force enterprise documentation onto a weekend prototype, and never skip verification on a release-ready build.

## Build Modes & Shared Release Gates

Every build runs in one of three modes classified via `node <plugin-root>/scripts/classify-build-mode.mjs` (see `references/build-modes.md`):

| Mode | Agents | Stage Flow | Release Gates |
| --- | --- | --- | --- |
| **Fast Track** (`fast-track`, `0–4 pts`) | Single agent | Idea straight to polished, playable build (skips separate grey-box/early rungs) | **Identical — Fast Track skips stages, not quality** |
| **Staged** (`staged`, `5–10 pts`) | Single agent (optional split after Rung 4) | Quick-win slice → refinement ladder (Rungs 0–8) with checkpoints | **Identical** |
| **Full Studio** (`full-studio`, `11–18 pts`) | Multi-agent parallel lanes (art, audio, systems, QA) | Multi-stage pipeline with file ownership, typed event contracts, and approved GPU handoff | **Identical** |

**Shared Release Gates (mandatory in EVERY mode — Fast Track, Staged, and Full Studio):**
1. **Visual QA:** Jev visual-QA gate (`d20-visual-qa` / `d20_visual_qa`) pass where present, plus non-blank varied desktop & mobile captures.
2. **Tests & build:** clean production build, unit/bot tests passing, zero console/page/404 errors.
3. **Locked 60 fps / Ultra default with fallbacks:** WebGL2 fallback when WebGPU is absent, capped mobile DPR, reduced particle/effect budgets, `?grey` toggle. Desktop and capable hardware keep **Ultra 60 fps**. On mobile and low-power devices the governor may lock **30 / 40 / 60** to protect visual quality.
4. **Mobile & touch support:** `viewport-fit=cover`, safe-area insets, `touch-action: none`, readable `390x844` layout, touch control parity.
5. **Adaptive quality (capability-based browser performance):** every web/3D game ships the `@demos/quality` contract by default (see gate below).
6. **`zoto` intro video & adaptive soundtrack:** GPU-rendered intro video with real mixed adaptive audio (`MusicSeed` + musical action SFX), poster fallback in `README.md` (for finished games).
7. **Security scan:** secret scan, agent-surface scan, dependency audit, loopback defaults, strict CSP, `.safetensors`-only LoRAs, **no Docker Hub publish**.
8. **Mechanic onboarding & always-available help** (see gate below).
9. **Hero-quality first-person viewmodels** (mandatory whenever first-person hands or held objects exist — see gate below).

## Required Gate: Mechanic Onboarding & Always-Available Help

Every mechanic (environment management, guns/weapons, tools, movement, and any mechanic unlocked later) must satisfy:

- **Interactive show-how on introduction or unlock:** triggers when the mechanic is first introduced or unlocked, **advances on real player input/events** (never auto-dismiss walls of text), is **skippable**, and **re-offers gently on struggle** (repeated failures or idle).
- **Persistent help codex:** always reachable across **desktop** (`H` / `?` / `F1` / button), **touch** (`>= 44×44px` safe-area-aware launcher), and **gamepad** (`Select`). Lists unlocked mechanics with controls and **Replay tutorial**; dismisses cleanly via tap outside, `X`, `Esc`, or the same key; pauses gameplay while open; never intercepts input once closed.
- **Reference implementation:** reuse or mirror **`@demos/guidance`** in `zotoio/D20-games` (`packages/guidance`): `defineMechanic`, `GuidanceDirector` (`locked → unlocked → active → mastered` + `skipped`, persisted under `d20.guidance.<gameId>.v1`), `GuidanceCoachView`, `HelpCodex`, `InputDeviceDetector`, `createPictogram` (zero `innerHTML`, strict CSP-safe, `prefers-reduced-motion` aware).
- **Evidence check:** capture active show-how prompt, open Help Codex on desktop (`1280x720`) and mobile (`390x844`), and confirm replay/skip/dismiss paths plus keyboard/touch/gamepad parity.

## Required Gate: Adaptive Quality (Capability-Based Browser Performance)

Browser performance must adapt to the player's device. Shipping is blocked unless:

- **Adaptive quality is wired in** using the `@demos/quality` API (`packages/quality` in `zotoio/D20-games`; starter copy in `engine-3d-threejs/assets/threejs-vite-starter/src/quality/`). See `references/adaptive-quality.md`.
- **Capability-based Auto preset:** GPU tier from WebGL/WebGPU renderer info, cores, `deviceMemory`, screen × DPR, touch, and battery/power-saving where available.
- **Runtime frame-time governor with hysteresis** and the `targetFps` / `fpsPolicy` API (`quality-first` default on mobile and low-power devices).
- **Mobile / low-power:** lower the fps target first (**60 → 40 → 30** on refresh divisors, steady frame pacing). Degrade visual quality only as a last resort.
- **Desktop / capable hardware:** keep **Ultra 60**. Visual trims (resolution scale, DPR, post-FX, particles, shadows, draw distance, LOD) stay available without visible popping.
- **Per-device persisted settled level**, plus a manual override (**Auto / Mobile / Low / Medium / High / Ultra**) that always wins.
- **First-person hands and held objects stay at LOD0** on every preset.
- **QA matrix recorded:** low-end mobile emulation (`390x844`, DPR 3, **6× throttle**), mid-range laptop (`1080p`, **4× throttle**), and high-end **Ultra at 60 fps locked** on capable GPUs.
- **Mobile gate:** pass at a stable locked **30 / 40 / 60** with **p90 within 10% of the locked target** and **no quality drop below the starting tier**.
- **Target fps held on each tier** with no visible popping, and the **manual override works**.
- Existing **Ultra 60 fps** (desktop / capable) and **mobile/touch** requirements still apply.
- **Gate check:** record the matrix in `artifacts/adaptive-quality-qa.json` and run `node <this-skill-dir>/scripts/check_adaptive_gate.mjs artifacts/adaptive-quality-qa.json` (exit 0 = pass).

## Required Gate: Hero-Quality First-Person Viewmodels

Whenever a game renders first-person hands, arms, tools, weapons, or any object held by the player:

- **Sculpted hands:** articulated palms, wrists, and fingers with natural proportions — never boxy, capsule, or tube mitts.
- **Hero PBR materials:** dedicated albedo (`SRGBColorSpace`), normal, roughness, metallic, and AO maps (`NoColorSpace`), calibrated under `ACESFilmicToneMapping` + environment map.
- **Separate viewmodel layer:** rendered in its own layer/pass with a **dedicated near plane and FOV** (depth buffer cleared or isolated) so held hands/objects never clip through world walls or suffer Z-fighting.
- **Polished animations:** breathing idle, walk/sprint bob & sway, equip/unequip, recoil/use, reload/interact, and follow-through crossfaded cleanly.
- **Aspect-aware placement on mobile:** adjust FOV/offset/anchor across narrow portrait (`390x844`) and wide desktop (`1280x720`) viewports so viewmodels never clip off-screen or block the crosshair/HUD.
- **Evidence check:** inspect close-up viewmodel captures (`hero_closeup` + wall-hug clipping check) and mobile portrait framing via Jev visual-QA (`d20-visual-qa`).

## Rigor Tiers

| Tier | When to Use | Required Artifacts | Verification Gate |
| --- | --- | --- | --- |
| **Minimal** (default for quick wins) | quick ideas, spikes, jams, prototypes | `design/game-brief.md` (1 page) + playable browser vertical slice | Production build succeeds + non-blank active-play capture + zero console/page errors |
| **Standard** | Multi-level games, upgrades, "polished" builds | Brief + `artifacts/game-progress.md` + asset manifest (`README.md`) | Desktop + mobile captures, real input loop (play → score/damage → fail → retry), Jev visual-QA gate (`d20-visual-qa` / `d20_visual_qa`) pass, visual scorecard check |
| **Full** | "AAA / showcase / release-ready", multiplayer, store packaging | Brief + architecture notes + asset manifest + `artifacts/final-evidence.md` | Manifested multi-state captures, Ultra 60 fps default w/ fallbacks (`d20-capture-webgl`), adaptive-quality QA matrix (mobile 6× / laptop 4× / Ultra 60), Jev visual-QA gate (`--mode asset` + `--mode gameplay`) pass at every visual checkpoint, scripted playtest bot metrics, `zoto` intro video, security scanning & packaging checklist (no Docker Hub publish) |

## Tiers and the Refinement Ladder

`refinement-ladder.md` lists the **Quick Win First → Guided Refinement Ladder** (Rungs 0–8, mapped to the legacy 8 stages). Each tier uses it differently — **never front-load later rungs ahead of the user's first playable quick win**:

| Tier | Rungs | Playtest Checkpoints & Stops |
| --- | --- | --- |
| **Minimal** | 0 (Elicitation) → 1 (Quick-Win Slice) → 2 (Core Loop Feel) → 3 (Objectives & Clarity) | **"Try it now"** after Rung 1, plus multi-select refinement questions after Rungs 2–3 |
| **Standard** | Rungs 0–7 (add Content, Art/Audio, UX/Mobile, Polish & Perf) | Checkpoint after each rung with multi-select questions (+ free-text `other`); game stays playable after every step |
| **Full** | Rungs 0–8 (add Intro Video, Security & Release — **no Docker Hub publish**) | Same per-rung checkpoints, plus final look, intro video, security scan, and release dry-run sign-off |

## Progress File

`artifacts/game-progress.md` holds the active `build_mode`, `mode_reason`, `mode_switch_history`, and answers from each refinement-ladder checkpoint, so a later session does not repeat them:

```markdown
- **build_mode:** `staged` (available: `Fast Track` | `Staged` | `Full Studio`)
- **mode_reason:** Complexity score 7/18 (5–10 → Staged; top drivers: assets=2/3, mechanics=1/3, campaign=1/2).
- **mode_switch_history:** `[]`

| Rung / Checkpoint | Result | Refinement Choices (multi-select / other) | User's words | Date |
| --- | --- | --- | --- | --- |
| 1. Quick-win slice ("try it now") | confirmed | crisp restart, earlier first cue | "controls feel immediate" | 2026-12-25 |
| 3. Objectives & clarity (fun check) | not confirmed (no one to play) | - | - | - |
```

## 7-Stage Lifecycle (For Multi-Session Projects)

This is the project view. The eight stages above happen inside steps 1 to 6: pitch in Concept; grey box to lighting in Pre-Production; world, VFX and audio in Production; playtest in Polish.

1. **Concept:** One-page `design/game-brief.md` approved.
2. **Systems Design:** Core loop, entities, economy/progression, and data contracts defined.
3. **Technical Setup:** Engine, bundler, physics, audio, and headless verification harness wired and compiling cleanly.
4. **Pre-Production (Vertical Slice):** One complete representative encounter with real controls, real physics/AI and target camera. It starts grey, and gets finished art for the hero only after the fun check, feel and lighting are confirmed.
5. **Production:** Content expansion (levels, enemies, audio tracks, multiplayer rooms) one feature at a time.
6. **Polish:** Visual scorecard pass, `three.quarks` VFX timing, Tone.js/ACE-Step audio mix, frame-time profiling, responsive HUD/touch polish.
7. **Release:** Security checklist, strict CSP/capabilities, debug UI stripped/gated, desktop/mobile packaging, dry-run publish preview, human sign-off.

## Collaboration Protocol (Vendor-Neutral)

- Make routine technical decisions directly; ask the user when a choice changes player-visible design, spending money, or publishing externally.
- When delegating independent modules (e.g., UI overlay + audio engine while lead wires core gameplay), give each worker explicit file ownership, typed event contracts, and acceptance checks; consolidate into one final verification pass.
- Treat user corrections as updates to pending work — preserve already verified assets and passing systems rather than discarding good work.
