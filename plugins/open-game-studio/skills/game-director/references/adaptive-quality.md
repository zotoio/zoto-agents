# Adaptive Quality (Capability-Based Browser Performance)

Browser performance is adaptive based on capability. Every web/3D game template or scaffold ships this by default. Mirror the **`@demos/quality`** API in `zotoio/D20-games` (`packages/quality`, PR #67) rather than inventing a different one. The Three.js starter vendors that API under `src/quality/`.

## Public API (keep these names)

| Export | Role |
| --- | --- |
| `QUALITY_PRESETS` | `"mobile" \| "low" \| "medium" \| "high" \| "ultra"` |
| `QUALITY_OVERRIDES` | `"auto"` plus every preset |
| `QUALITY_OVERRIDE_LABELS` | `Auto / Mobile / Low / Medium / High / Ultra` |
| `collectDeviceSignals` / `collectDeviceSignalsAsync` | Capability probe |
| `extractGpuRenderer` / `extractGpuAdapter` | WebGL `UNMASKED_RENDERER_WEBGL` and WebGPU adapter info |
| `classifyDevice` / `classifyGpuTier` | GPU tier + recommended Auto preset |
| `resolveQualityPreset` / `probeQualityPreset` | Manual override always wins over Auto |
| `DEFAULT_BUDGETS` / `MOBILE_PRESET` / `effectivePixelRatio` | Per-preset DPR, post-FX, particles, shadows, draw distance, LOD, `targetFps`, `fpsPolicy` |
| `targetFps` / `fpsPolicy` | Live fps target and policy. Mobile / low-power default is **`quality-first`**. Capable desktop default is **`fps-first`**. |
| `resolveFpsPolicy` / `fpsLadderForRefresh` / `FramePacer` | Pick the policy, keep 60/40/30 only when they divide the display refresh, and pace frames evenly |
| `ResolutionGovernor` | EMA + hysteresis DPR/resolution-scale governor |
| `QualityGovernor` | quality-first: lower `targetFps` first; fps-first: trim DPR then post-FX, particles, shadows, draw distance, and LOD |
| `loadQualityOverride` / `saveQualityOverride` | Persist Auto/Mobile/Low/Medium/High/Ultra |
| `loadSettledQuality` / `saveSettledQuality` | Persist the settled Auto level per device |
| `VIEWMODEL_LOD` | Always `0` — first-person hands and held objects stay at LOD0 |
| `createAdaptiveQuality` | Template bootstrap used by the Three.js starter |

Storage keys: `d20.quality.<gameId>.v1` (override) and `d20.quality.<gameId>.settled.v1` (settled Auto level). Invalid payloads fall back to Auto.

## Capability-based starting preset

Probe, in order:

1. GPU tier from WebGL renderer info and WebGPU adapter info (`software` / `mobile` / `integrated` / `discrete`)
2. `hardwareConcurrency` (cores)
3. `deviceMemory`
4. Screen size × DPR (`screenPixelCount`)
5. Touch / coarse pointer / mobile viewport
6. Battery / power-saving (`getBattery`, `navigator.connection.saveData`) where the browser exposes them

Desktop default is **Ultra**. Software renderers start at **Low**. Phones start at **Mobile**. Weak memory/cores or power-saving steps the recommendation down. A desktop with a fine pointer stays desktop even if the machine has a touchscreen.

## Runtime governor

- Warmup grace, EMA frame time, dead-band hysteresis, hold timers, and cooldown so quality never oscillates or pops.
- **Mobile and low-power (`fpsPolicy: "quality-first"`):** lower the fps target first — **60, then 40, then 30** — keeping only rates that divide the display refresh, with steady frame pacing. Degrade visual quality (DPR, post-FX, particles, shadows, draw distance, LOD) only as a last resort after the fps floor, and never below the starting tier unless that last resort is required to stay playable.
- **Desktop and capable hardware (`fpsPolicy: "fps-first"`):** keep **Ultra 60**. Trim resolution scale / DPR first, then one knob at a time: post-FX → particles → shadows → draw distance / LOD / foliage.
- Recover in reverse after sustained headroom: restore any last-resort visual cuts, then raise the fps target.
- Ignore outlier frames (`dt > 0.25s`).
- First-person hands and held objects ignore world LOD bias and stay at **LOD0**.

## Manual override

The HUD control offers **Auto / Mobile / Low / Medium / High / Ultra**. A manual preset always wins over Auto classification and over a previously settled level. Auto is the only mode that writes the settled level.

## QA matrix (release gate)

Record results in `artifacts/adaptive-quality-qa.md` (or the evidence manifest):

| Tier | Profile | Target |
| --- | --- | --- |
| Low-end mobile | `390x844`, DPR 3, touch, **6× CPU throttle** | Stable locked **30 / 40 / 60** with p90 frame time within **10%** of the locked target, and no quality drop below the starting tier |
| Mid-range laptop | `1920x1080`, **4× CPU throttle** | Hold the active preset target fps with no visible popping |
| High-end | Capable GPU, Ultra locked | **60 fps** locked |

Also verify the manual override changes the active preset immediately and survives reload.
