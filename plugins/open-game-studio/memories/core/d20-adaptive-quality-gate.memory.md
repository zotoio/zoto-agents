---
id: "a15e0q1"
title: "D20 v1.5.0 adaptive quality template default and production gate"
description: "Browser performance is adaptive based on capability. Mobile/low-power use fpsPolicy quality-first (lock 60/40/30 before visual cuts). Desktop keeps Ultra 60. Shipping requires the adaptive-quality gate, QA matrix, and a manual override that always wins."
type: "core"
strength: 2
created: 2026-12-29
modified: 2026-12-30
source: "d20-v1.5.0-adaptive-quality"
tags: [adaptive-quality, demos-quality, quality-gate, v1-5-0, ultra-60fps, mobile]
---

## Template default

- Every web/3D scaffold ships adaptive quality by default. Three.js starter vendors `src/quality/`, mirroring **`@demos/quality`** in `zotoio/D20-games` (`packages/quality`, PR #67).
- Auto preset uses GPU tier (WebGL/WebGPU), cores, `deviceMemory`, screen × DPR, touch, and battery/power-saving where available.
- `targetFps` / `fpsPolicy`: mobile and low-power default to `quality-first`. The governor lowers fps first (60, 40, then 30 on refresh divisors, steady pacing) and degrades visual quality only as a last resort. Desktop and capable hardware keep Ultra 60 and may step resolution scale, DPR, post-FX, particles, shadows, draw distance, and LOD.
- Persist the settled Auto level per device. Manual override **Auto / Mobile / Low / Medium / High / Ultra** always wins.
- First-person hands and held objects stay at LOD0.

## Production gate

- Block shipping unless adaptive quality is wired in, the QA matrix is recorded (`390x844` DPR 3 6× throttle; 1080p 4× throttle; Ultra 60 fps locked), mobile holds a stable locked 30/40/60 with p90 within 10% of target and no quality drop below the starting tier, desktop holds Ultra 60, there is no visible popping, and the manual override works.
- Keep the existing Ultra 60 fps bar and mobile/touch requirements.
- Contract: `skills/game-director/references/adaptive-quality.md`.
- Gate script: `skills/game-director/scripts/check_adaptive_gate.mjs`. `startingTier` and `minTierReached` must be one of `mobile`, `low`, `medium`, `high`, `ultra`. A missing or unrecognised tier fails the gate and the error lists those valid tiers.
