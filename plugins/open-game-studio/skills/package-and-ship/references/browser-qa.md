# Browser QA and Canvas Inspection

Use when: verifying a web build as a real player sees it (captures, errors, blank canvas, mobile layout, release gates).

Script paths are relative to the `package-and-ship` skill folder. Run commands from the game project and prefix them with that folder.

## Test the production build

1. `pnpm run build`
2. `pnpm run preview`, served on `127.0.0.1`.
3. Capture declared viewport and state evidence with `scripts/inspect_canvas.mjs` (needs `playwright` in the game project or environment).
4. Verify artifacts, runIds and the error/blank gates:

```bash
python3 ../game-director/scripts/check_evidence.py . --manifest artifacts/evidence.json
```

Manifest format and evidence rules: `../../game-director/references/evidence-and-qa.md`.

## Before shipping web builds (every build mode)

- [ ] Relative `base: "./"` in `vite.config.ts`, so the game works on itch.io subpaths, Tauri WebViews and Capacitor assets.
- [ ] Debug overlays (`lil-gui`, stats, test hooks) gated behind dev mode or an explicit query flag.
- [ ] Zero console errors, zero page errors, zero 404 asset requests.
- [ ] Non-blank, varied pixels.
- [ ] HUD fits on desktop (`1280x720`) and mobile (`390x844`).

The full gate contracts are in `../../game-director/references/production-gates.md`. The checklists below are what to verify.

## Mechanic onboarding and help checklist (required)

Reference implementation: `@demos/guidance` in `zotoio/D20-games` (`packages/guidance`).

- [ ] Every mechanic (environment management, guns/weapons, tools, movement, later unlocks) triggers an interactive show-how on first intro or unlock. It advances on real input, is skippable and re-offers on struggle.
- [ ] The Help Codex opens on desktop (`H` / `?` / `F1` / button), touch (`>= 44×44px` safe-area button) and gamepad (`Select`).
- [ ] It pauses gameplay, supports **Replay tutorial**, and dismisses cleanly (tap outside, `X`, `Esc`, same key) with zero lingering input interception.
- [ ] Evidence captured of an active show-how prompt and the open Help Codex on desktop and mobile.

## Hero viewmodel checklist (required whenever hands or held objects exist)

- [ ] Sculpted articulated hands (no boxy or capsule mitts) with hero PBR materials.
- [ ] Separate viewmodel layer with its own near plane and FOV; zero clipping when hugging walls.
- [ ] Polished idle, move and action animations.
- [ ] Aspect-aware placement in mobile portrait.
- [ ] LOD0 on every quality preset.

## Adaptive quality checklist (required on every web/3D game)

API and fps policy: `../../game-director/references/adaptive-quality.md`.

- [ ] `@demos/quality` wired: capability probe, `targetFps` / `fpsPolicy`, `ResolutionGovernor` / `QualityGovernor`, persisted override and settled level. Mobile and low-power default to `quality-first`.
- [ ] QA matrix recorded: low-end mobile (`390x844`, DPR 3, **6× throttle**), mid-range laptop (`1080p`, **4× throttle**), high-end **Ultra 60 fps locked**.
- [ ] Mobile holds a stable locked **30 / 40 / 60** with **p90 within 10% of the locked target** and **no quality drop below the starting tier**.
- [ ] Desktop and capable hardware stay at Ultra 60. No visible popping.
- [ ] Manual override works and survives reload.

## Build-mode parity

Fast Track skips stages, not gates. Confirm all of these passed: visual QA (Jev gate where present), tests, locked 60 fps / Ultra default with fallbacks, adaptive quality, mobile/touch support, `zoto` intro video, adaptive soundtrack and security scans.

## Script

```bash
# Single capture
node scripts/inspect_canvas.mjs --url http://127.0.0.1:5188 --state active --out artifacts/captures

# Full manifest pass (desktop + mobile + multiple states)
node scripts/inspect_canvas.mjs --url http://127.0.0.1:5188 --manifest artifacts/evidence.json
```

Run `node scripts/inspect_canvas.mjs --help` for usage. Add `--mobile` for a single phone-sized capture. It exits 1 on a blank canvas, console or page error, or failed request.
