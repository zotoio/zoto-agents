---
name: package-and-ship
description: "QA, film, package and release web games: canvas QA, playtest rounds, performance profiling, zoto intro videos, Tauri 2 desktop, Capacitor 9 iOS/Android, itch.io butler. Use when the user says test, verify, playtest, record a trailer or intro video, build a desktop or mobile app, deploy, purge Cloudflare cache, security check, or ship/publish to itch.io."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.0"
  repos: tauri-apps/tauri, ionic-team/capacitor, itchio/butler, genex-games/genex-desktop, majidmanzarpour/threejs-game-skills
---

# QA, Packaging and Shipping

Verify the game as a real player sees it, then package it safely for Web, desktop (Tauri 2, v2.13+), iOS/Android (Capacitor 9, v9.2+) and itch.io (`butler`). Done means evidence from the production build, passing release gates, and nothing published without the user's approval.

## When each step happens

Sequence along the refinement ladder. Do not front-load late-stage work.

- **Rung 1 (quick win):** no heavy capture, intro video or packaging.
- **Rung 6 (UX, Onboarding & Mobile):** responsive mobile and HUD QA.
- **Rung 7 (Polish & Perf):** Ultra 60 fps default with graceful fallbacks, Jev visual-QA, playtest rounds.
- **Rung 8 (Intro Video, Security & Release):** `zoto` intro video, security scans, packaging and dry-runs.

## Always-on rules

- Strict CSP: never `csp: null`. Set an explicit one. Serve builds on `127.0.0.1`.
- Require Tauri `>= 2.11.1` (`CVE-2026-42184`) and Capacitor `>= 8.5.1` / `9.x` (`CVE-2026-103922`).
- No `server.url` in production Capacitor builds.
- butler: validate, dry-run, then explicit user approval before any live publish. The same approval applies to deploys and releases.
- **NO Docker Hub publish**, ever.
- Secrets come from environment variables only. Never `VITE_`-prefix a key.
- Fast Track skips stages, not gates.
- Release gates for every mode: onboarding and Help Codex (`@demos/guidance`), hero viewmodels, Adaptive quality checklist, `zoto` intro video, adaptive soundtrack, security scans. Contracts: `../game-director/references/production-gates.md`.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Browser QA, canvas inspection, "does it work on mobile" | Build, preview on loopback, capture desktop and mobile, run the release checklists | `references/browser-qa.md`; run `node scripts/inspect_canvas.mjs --help` |
| Deterministic 60 fps WebGL capture, visual checkpoint, Jev gate | Capture keyframes on a real GPU, run Jev, fix until `pass: true` | `references/webgl-capture-and-jev.md`; run `node scripts/capture_webgl_60fps.mjs --help` |
| Playtest rounds, frame drops, restart or leak bugs, Ultra 60 fps fallbacks | Run at least three rounds, read the contact sheet, add a user round | `references/playtest-rounds.md`; run `scripts/playtest_rounds.mjs` |
| `zoto` intro video or trailer | Capture on `zoto`, direct 10-25 s, verify audible audio, make the poster | `references/intro-video.md`; run `node scripts/intro_video.mjs --help` |
| Adaptive soundtrack mastering for the intro | Mix stems to the video beats, duck narration, master to -14 LUFS | `references/intro-video.md`; `node scripts/intro_video.mjs master` |
| README poster embed, attract mode | Print the snippet with a clickable poster fallback; make attract skippable | `references/intro-video.md`; `node scripts/intro_video.mjs readme-embed` |
| Genex Desktop companion | Keep `cua-driver` off; ask before native plugins or paid tools | `references/genex-desktop.md` |
| Desktop PC/Mac/Linux app | Tauri 2: explicit CSP, least-privilege capabilities | `references/tauri-capacitor-butler.md` |
| iOS / Android app | Capacitor 9: strip `server.url`, safe areas and touch | `references/tauri-capacitor-butler.md` |
| itch.io release | Validate, dry-run, show summary, wait for approval, then push | `references/release-and-butler.md`; run `bash scripts/butler_release.sh --help` |
| Web deploy, stale files, Cloudflare cache purge | Get approval, deploy, plan the purge, then `--apply` | `references/deploy-and-cache.md`; run `node scripts/purge_cloudflare_cache.mjs --help` |
| Shipping security scan | Run secret, agent-surface, dependency and config checks; fix every FAIL | `references/shipping-security.md`; run `node scripts/check_shipping_security.mjs <project-dir>` |

## Done when

- [ ] Production build passes canvas QA on desktop `1280x720` and mobile `390x844`: zero console, page or 404 errors, non-blank varied pixels.
- [ ] Jev gate passes where present; playtest rounds are clean.
- [ ] Adaptive quality checklist, onboarding/Help Codex and viewmodel gates pass with evidence.
- [ ] Intro video has audible adaptive audio and is embedded in `README.md` with a poster.
- [ ] Security scans and `check_shipping_security.mjs` report no FAIL.
- [ ] Packaged builds use an explicit CSP, least-privilege capabilities and no `server.url`.
- [ ] Dry-run shown to the user; nothing went live without their approval.
