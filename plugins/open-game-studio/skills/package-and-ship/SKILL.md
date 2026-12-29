---
name: package-and-ship
description: "Run browser QA, canvas pixel inspection, performance profiling, zoto GPU-rendered intro video production (real audio + README embed with poster fallback), Genex Desktop playtest studio workflows, desktop PC/Mac/Linux packaging with Tauri 2 (v2.13+), iOS and Android packaging with Capacitor 9 (v9.2+), and itch.io release uploads with butler. Enforces strict security defaults: explicit Tauri CSP (never null) and Tauri >= 2.11.1, Capacitor >= 8.5.1/9.x (fixing CVE-2026-103922) without production server.url, and mandatory butler dry-run/preview plus explicit user approval before live publish. Use for QA verification, intro videos, debugging, packaging, or releasing any game."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.5.0"
  repos: tauri-apps/tauri, ionic-team/capacitor, itchio/butler, genex-games/genex-desktop, majidmanzarpour/threejs-game-skills
---

# QA, Packaging & Shipping: Canvas Inspector + Tauri 2 + Capacitor 9 + `butler`

Verify the game as a real player sees it, then package safely for Web, PC/Mac/Linux (**Tauri 2**), iOS/Android (**Capacitor 9**), and **itch.io** (`butler`).

**Sequencing along the refinement ladder:** Skip heavy capture, intro video, and packaging work during the quick-win vertical slice (Rung 1). Bring in responsive mobile/HUD QA at **Rung 6 (UX, Onboarding & Mobile)**, **Ultra 60 fps default with graceful fallbacks** + Jev visual-QA + playtest rounds at **Rung 7 (Polish & Perf)**, and the `zoto` intro video + security scans + packaging/dry-run (never Docker Hub publish) at **Rung 8 (Intro Video, Security & Release)**.

## 1. Browser QA & Canvas Inspection

Run the production build first (`pnpm run build`), serve it on `127.0.0.1` (`pnpm run preview`), and capture declared viewport/state evidence with `scripts/inspect_canvas.mjs` (requires `playwright` in the game project or environment):

```bash
# Single capture
node <this-skill-dir>/scripts/inspect_canvas.mjs \
  --url http://127.0.0.1:5188 --state active --out artifacts/captures

# Full manifest pass (desktop + mobile + multiple states)
node <this-skill-dir>/scripts/inspect_canvas.mjs \
  --url http://127.0.0.1:5188 --manifest artifacts/evidence.json

# Verify all artifacts, runIds, and error/blank gates
python3 ../game-director/scripts/check_evidence.py . --manifest artifacts/evidence.json
```

### Deterministic 60 fps WebGL Gameplay Capture & Jev Visual-QA Gate

Run `scripts/capture_webgl_60fps.mjs` (`d20-capture-webgl`, MCP `d20_capture_webgl`) for deterministic 1080p60 Playwright real-GPU frame stepping (`--enable-gpu`, never SwiftShader), `ffmpeg` H.264/NVENC MP4 encoding (with optional `--tilt-shift`, `--subtitles`, and `--audio --loudnorm` `-14 LUFS` hooks), and automatic 4-keyframe extraction (`hero_closeup`, `wide_shot`, `action_frame`, `hud_frame` + `poster.png`):

```bash
# Deterministic 1080p60 capture + keyframe extraction + automatic Jev gameplay visual-QA gate
node <this-skill-dir>/scripts/capture_webgl_60fps.mjs \
  --url http://127.0.0.1:5188 --out artifacts/capture-60fps \
  --width 1920 --height 1080 --fps 60 --duration 12 \
  --tilt-shift --audio artifacts/audio/intro-mix.wav --loudnorm \
  --style-ref design/org1.jpg --run-qa

# Or run the Jev gameplay visual-QA gate standalone on extracted keyframes (reads JEV_API_KEY from env)
python3 ../ai-asset-pipeline/scripts/visual_qa_jev.py \
  --mode gameplay --style-ref design/org1.jpg \
  --frames-dir artifacts/capture-60fps/keyframes \
  --fps-report artifacts/capture-60fps/capture-report.json
```

**Automatic visual checkpoint rule:** Run the cheap Jev visual-QA gate (`d20-visual-qa --mode gameplay` or MCP `d20_visual_qa`) at every live visual checkpoint (lighting lock, hero swap, playtest polish, and intro video) **before** spending frontier tokens or waiting on manual review. Feed any returned `findings` and `fix_instructions` (contact shadows, lighting contrast, foliage density, tilt-shift on wide shots/sweeps, zero UI/title edge clipping, 60 fps errors) straight back into the build loop until `pass: true`. See `ai-asset-pipeline/references/visual-qa-and-workflows.md`.

### Playtest Rounds & Ultra 60 fps Fallbacks (Rung 7 / Legacy Stage 8b)

Default to **Ultra 60 fps** on capable GPUs, with **adaptive quality** (`@demos/quality` / starter `src/quality/`) so weaker devices stay playable: capability-based Auto preset, `targetFps` / `fpsPolicy` (`quality-first` on mobile and low-power: lock 60/40/30 before visual cuts), hysteresis governor, persisted settled level, and a manual Auto/Mobile/Low/Medium/High/Ultra override. Keep WebGL2 fallback when WebGPU is absent and the `?grey` toggle.

```bash
node <this-skill-dir>/scripts/playtest_rounds.mjs --url http://127.0.0.1:5188 --out artifacts/playtest
```

It plays four rounds: a bot, a player who does nothing, random key mashing, and a phone-sized screen. It checks for errors, restart time and memory growth over ten restarts, measures frame time, and writes `report.json` with a contact sheet of pictures. It needs the test hooks that `--greybox` sets up.

- **Look at the contact sheet.** A run can pass every check and still look wrong.
- **Fix the worst problem, then run again.** Do at least three rounds. Add a round played by the user, because scripts cannot judge fun.
- If the report says frame time was **not measured**, the browser had no real GPU. Measure on real hardware.

**Before shipping web builds (every build mode — Fast Track, Staged, and Full Studio):**
- Set relative `base: "./"` in `vite.config.ts` so the game works on itch.io subpaths, Tauri WebViews, and Capacitor assets.
- Gate debug overlays (`lil-gui`, stats, test hooks) behind dev mode or an explicit query flag.
- Confirm zero console errors, zero page errors, zero 404 asset requests, non-blank varied pixels, and responsive HUD fit on desktop (`1280x720`) and mobile (`390x844`).
- **Mechanic onboarding & always-available help checklist (required):**
  - Every mechanic (environment management, guns/weapons, tools, movement, later unlocks) triggers an **interactive show-how** on first intro/unlock that advances on real input, is skippable, and re-offers on struggle.
  - Persistent **Help Codex** is reachable on desktop (`H` / `?` / `F1` / button), touch (`>= 44×44px` safe-area button), and gamepad (`Select`), pauses gameplay while open, supports **Replay tutorial**, and dismisses cleanly (`tap outside`, `X`, `Esc`, same key) with zero lingering input interception (`@demos/guidance` in `zotoio/D20-games` `packages/guidance`).
  - Capture evidence of both an active show-how prompt and the open Help Codex on desktop and mobile.
- **Hero-quality first-person viewmodel checklist (required whenever hands/held objects exist):**
  - Sculpted articulated hands (no boxy/capsule mitts), hero PBR materials, separate viewmodel layer with its own near plane & FOV (verify zero clipping when hugging walls), polished idle/move/action animations, and aspect-aware mobile portrait placement.
  - Viewmodels stay at **LOD0** on every quality preset.
- **Adaptive quality checklist (required on every web/3D game):**
  - `@demos/quality` API wired (capability probe, `targetFps` / `fpsPolicy`, `ResolutionGovernor` / `QualityGovernor`, persisted override + settled level). Mobile and low-power default to `quality-first`.
  - QA matrix recorded: low-end mobile (`390x844`, DPR 3, **6× throttle**), mid-range laptop (`1080p`, **4× throttle**), high-end **Ultra 60 fps locked**.
  - Mobile passes at a stable locked **30 / 40 / 60** with **p90 within 10% of the locked target** and **no quality drop below the starting tier**. Desktop / capable hardware stays Ultra 60. No visible popping; manual override works and survives reload.
- **Build-mode parity:** Fast Track skips stages, not gates — confirm visual QA (Jev gate where present), tests, locked 60 fps / Ultra default w/ fallbacks, adaptive quality, mobile/touch support, `zoto` intro video, adaptive soundtrack, and security scans all passed.

## 2. Standing Studio Rules: `zoto` Intro Videos & Adaptive Soundtracks

> **All games must have creative and engaging intro videos, rendered on `zoto`.**
> **All intros and games must have an adaptive soundtrack.**

Every finished game (Stage 8) must ship with a short, high-craft intro video — **never** a silent software-rendered clip, **never** a static title screen, and **never** a flat static music loop:

1. **Render on real GPU hardware (`zoto` RTX 4090):** Capture on `zoto` using GPU-accelerated rendering (never SwiftShader / CPU fallback):
   - **Browser games (Three.js / Phaser 4):** Drive a choreographed camera/gameplay script against `http://127.0.0.1:5188` with hardware GPU Chromium (`--enable-gpu`, real WebGL2/WebGPU) or capture the headed GPU window with `ffmpeg` (`x11grab`/NVENC `h264_nvenc`).
   - **Godot 4:** Run deterministic GPU movie capture (`godot --write-movie artifacts/intro_raw.avi --fixed-fps 60`) or hardware display capture on `zoto`.
   - **Bevy / Unity / Unreal:** Capture offscreen/sequencer frames at 60 fps on `zoto` and encode with `ffmpeg`.
2. **Direct it like a real trailer (10–25 seconds, 1280x720 or 1920x1080, 30–60 fps):**
   - **0–3 s (Hook & World):** Dramatic camera sweep or atmospheric establishing beat that immediately sets the mood.
   - **3–12 s (Core Action & Juice):** Choreographed real gameplay showing the signature verb, enemy pressure, hits/VFX, and escalating stakes.
   - **12–18 s (Payoff & Title Sting):** Clean climax moment cutting into the readable game title and tagline.
3. **Adaptive soundtrack & real mixed audio (mandatory — never silent, never a flat static loop):** Pair the GPU video stream with an **adaptive soundtrack** mastered from `audio-and-music` (BPM/key-locked ACE-Step/Tone.js stems that dynamically build from the atmospheric opening into action escalation, speed/intensity beats, and title resolution, ducked under `Kokoro-82M` narration and punctuated by `jsfxr` impact/UI stings), loudness-normalized to `-14 LUFS`, encoded as H.264 `yuv420p` + AAC (`-movflags +faststart`) for universal browser/GitHub playback. Verify the muxed file has an active, non-silent audio track:
   ```bash
   ffprobe -v error -show_entries stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate -of compact public/assets/intro.mp4
   ffmpeg -i public/assets/intro.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean_volume|max_volume"
   ```
4. **Extract a crisp poster frame** from the peak visual frame (never frame 0 if it fades from black):
   ```bash
   ffmpeg -y -ss 00:00:06 -i public/assets/intro.mp4 -frames:v 1 -q:v 2 public/assets/intro-poster.png
   ```
5. **Embed in the game's `README.md` with clickable poster fallback** so GitHub always renders an eye-catching preview even where inline `<video>` tags don't autoplay:
   ```markdown
   ## Intro Video

   [![Watch the intro video](public/assets/intro-poster.png)](public/assets/intro.mp4)

   <video src="public/assets/intro.mp4" poster="public/assets/intro-poster.png" controls playsinline width="100%"></video>
   ```
   (For GitHub-hosted releases/PRs where a raw repo MP4 needs external hosting or GitHub user-attachment drag-and-drop, keep the clickable poster image linked to the hosted video URL and commit the poster PNG.)
6. **Optional in-game attract / intro mode:** Play `public/assets/intro.mp4` (or the live scripted camera attract sequence with the same adaptive audio cues) on the title screen with instant skip on any key/click/tap and a mute toggle.

### Optional Studio Companion: `genex-games/genex-desktop`
For multi-engine desktop orchestration and an integrated visual playtest loop across Three.js, Godot, Unity, Unreal, Blender, and Roblox, **`genex-games/genex-desktop`** (MIT, Electron v43 desktop app) provides a hardened sandboxed renderer (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`) with opt-in telemetry. **Security gates before use:** keep its optional computer-use driver (`cua-driver`) off unless explicitly requested, get user approval before enabling unsandboxed native editor plugins (`runs-code`), and confirm before enabling paid cloud Genex Tools (`mcp.genex.games/mcp`).

## 3. Desktop PC / Mac / Linux Packaging (`Tauri 2`)

```bash
pnpm add @tauri-apps/api
pnpm add -D @tauri-apps/cli
pnpm exec tauri init
```

**Mandatory Tauri 2 security checklist (from audit):**
- **Require `tauri >= 2.11.1` / `@tauri-apps/cli >= 2.13.x`** (fixes `CVE-2026-42184` origin confusion allowing remote pages to call local-only IPC commands).
- **Replace `"csp": null` with an explicit strict CSP** in `src-tauri/tauri.conf.json` (Tauri's default template leaves `"csp": null`!). Include `'wasm-unsafe-eval'` only if bundling Rapier/Jolt WASM.
- **Least-privilege capabilities:** Grant only the specific Tauri v2 capability permissions the game actually uses in `src-tauri/capabilities/default.json` (never broad filesystem wildcards).
- **Never prefix updater private keys with `VITE_`** (`CVE-2023-46115` class leak into client bundles).

## 4. iOS & Android Packaging (`Capacitor 9`)

```bash
pnpm add @capacitor/core @capacitor/ios @capacitor/android
pnpm add -D @capacitor/cli
pnpm exec cap init "My Game" "com.example.mygame" --web-dir dist
pnpm run build
pnpm exec cap add ios && pnpm exec cap add android
pnpm exec cap sync
```

**Mandatory Capacitor security checklist (from audit):**
- **Require `@capacitor/android` and `@capacitor/ios >= 8.5.1` (or `9.2.1+`)** — fixes **CRITICAL `CVE-2026-103922`** (remote content loaded at the app origin via internal proxy routes).
- **Strip `server.url` in production builds:** Only use `server.url` temporarily for local LAN live-reload; shipping with `server.url` hands full native bridge origin access to that host.
- **Mobile gameplay readiness:** Include `viewport-fit=cover`, CSS `env(safe-area-inset-*)` HUD padding, `touch-action: none`, and multi-touch controls.

## 5. Publishing to itch.io (`butler`)

Read `references/tauri-capacitor-butler.md` for full configs and multi-platform channel layouts.

**Mandatory `butler` & release security workflow (Rung 8 — human approval required before any live publish):**
1. **No Docker Hub publish:** Never build-and-push or publish container images to Docker Hub. Keep local GPU/dev workflows local and loopback-only.
2. **Security scans first:** Run `pnpm run scan-secrets`, `pnpm run scan:agent-surface`, dependency audits, and confirm strict CSP (never `"csp": null`) and zero `.ckpt`/`.pt`/`.bin` LoRAs.
3. Authenticate via `BUTLER_API_KEY` environment variable (never commit `butler_creds`, never enable `BUTLER_DEBUG_PORT` on non-localhost).
4. Validate the build folder first:
   ```bash
   butler validate dist/
   ```
5. Preview the upload without mutating itch.io:
   ```bash
   butler push --dry-run --if-changed --userversion 1.0.0 dist/ youruser/your-game:html5
   # Or inspect exact diff against the live channel:
   butler push-preview dist/ youruser/your-game:html5
   ```
6. Present the dry-run summary (target channel, version, file count/size) to the user and wait for explicit approval before executing a live `butler push`.
7. Never run `butler upgrade --force` unattended in CI; pin official `butler` release checksums instead.
