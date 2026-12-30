# Build Modes (Fast Track, Staged, Full Studio)

Use when: choosing or changing the build mode, classifying complexity, or logging a mode switch.

Every mode passes the same release gates (`production-gates.md`). **Fast Track skips stages, not quality.**

## Mode table

| Mode | Score | Agents | Flow | When to Use |
| --- | --- | --- | --- | --- |
| **Fast Track** (`fast-track`) | `0–4 / 18` | Single agent | Goes straight from the user's idea to a polished, playable build — skips grey box and early ladder rungs as separate stages | Simple games, single-screen loops, one-verb arcade builds, compact browser projects |
| **Staged** (`staged`) | `5–10 / 18` | Single agent (optional specialist splits after Rung 4) | Quick-win vertical slice first, then the guided refinement ladder (Rungs 0–8) with playtest checkpoints | Medium single-player games with a few mechanics, 3D worlds, or short campaigns |
| **Full Studio** (`full-studio`) | `11–18 / 18` | Multi-agent parallel lanes (art, audio, systems, QA) | Multi-stage pipeline with explicit file ownership, typed event contracts, parallel lanes, and approved GPU handoff | Large campaigns, online multiplayer, custom rigged characters, many systems, multi-platform targets |

## Reading scope from the user's words

- **"Make something quick / small / prototype"** → likely **Fast Track**, or a **Staged** quick-win slice. Still pass every applicable release gate.
- **"Polished / premium / AAA / showcase / release-ready / full game"** → classify (**Staged** or **Full Studio**) and pass every release gate: visual QA (Jev gate where present), tests, Ultra 60 fps default with fallbacks, adaptive quality, mobile/touch support, intro video and adaptive soundtrack, security scan, mechanic onboarding and help, and hero-quality first-person viewmodels when hands or held objects exist.
- **Narrow edit to an existing game** → preserve unrelated systems, load only the affected specialist skill(s), and verify the changed path.

## Complexity classifier

Run from the plugin root (pass `--text "<brief>"` or explicit dimension scores, plus `--json` or `--table`):

```bash
node <plugin-root>/scripts/classify-build-mode.mjs --text "<brief>" --table
```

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

## Visibility and mode choice

- **Confirm the mode with a multiple-choice question:** offer the recommended mode first, marked `(Recommended)`, then the other two modes, plus an optional free-text **other**.
- **Show a short mode note** at inception start, orchestration start, stage transitions, and escalation points:

  > Build mode: **`<Chosen Mode>`** (available: `Fast Track` | `Staged` | `Full Studio`). Why: `<short score/reason>`. Switch anytime: say `'switch to <Other Mode 1>'` or `'switch to <Other Mode 2>'`.

- Record the mode in `design/game-brief.md` and `artifacts/game-progress.md` as `build_mode`, `mode_reason`, and `mode_switch_history`. For spec-system handoffs, the same fields go in the inception template.

## Escalate or de-escalate mid-build

When scope or complexity grows or shrinks, recommend a switch and log it:

```bash
node <plugin-root>/scripts/classify-build-mode.mjs --switch --from <old> --to <new> --reason "<why>"
```

## Per-mode roles

`studio-roles.md` says who owns what in each mode. Fast Track: one agent end to end. Staged: one agent through Rung 4, then optional specialist splits. Full Studio: parallel lanes with file ownership.
