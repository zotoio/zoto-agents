# Production Stages & Rigor Tiers

Scale ceremony to the user's request. Never force enterprise documentation onto a weekend prototype, and never skip verification on a release-ready build.

## Rigor Tiers

| Tier | When to Use | Required Artifacts | Verification Gate |
| --- | --- | --- | --- |
| **Minimal** (default for quick ideas) | "make me a game", spikes, jams, prototypes | `design/game-brief.md` (1 page) + playable build | Production build succeeds + non-blank active-play capture + zero console/page errors |
| **Standard** | Multi-level games, upgrades, "polished" builds | Brief + `artifacts/game-progress.md` + asset manifest (`README.md`) | Desktop + mobile captures, real input loop (play → score/damage → fail → retry), Jev visual-QA gate (`d20-visual-qa` / `d20_visual_qa`) pass, visual scorecard check |
| **Full** | "AAA / showcase / release-ready", multiplayer, store packaging | Brief + architecture notes + asset manifest + `artifacts/final-evidence.md` | Manifested multi-state captures, 1080p60 WebGL capture (`d20-capture-webgl`), Jev visual-QA gate (`--mode asset` + `--mode gameplay`) pass at every visual checkpoint, scripted playtest bot metrics, security & packaging checklist |

## Tiers and the Eight Stages

`SKILL.md` lists the eight stages. Each tier uses them differently:

| Tier | Stages | Stops for the user |
| --- | --- | --- |
| **Minimal** | 1 to 4, then one playtest round. Add light only if asked | Grey box and feel, which can be shown together |
| **Standard** | All eight, with three playtest rounds | After grey box, feel and lighting |
| **Full** | All eight, with playtest rounds until one is clean on every target device | The same three, plus approval of the final look and of the release |

## Progress File

`artifacts/game-progress.md` holds the answers from each stop, so a later session does not repeat them:

```markdown
| Stop | Result | User's words | Date |
| --- | --- | --- | --- |
| Grey box | confirmed | "jump feels late but I like the coins" | 2026-12-25 |
| Fun check | not confirmed (no one to play) | - | - |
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
