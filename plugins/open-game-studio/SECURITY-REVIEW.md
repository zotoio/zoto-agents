# Security Review of All 44 Upstream Repositories

This file has three parts. **Part 1** covers the first 20 repositories (2026-12-23). **[Part 2](#part-2-twelve-repositories-added-in-110)** covers the 12 added on 2026-12-25. **[Part 3](#part-3-twelve-repositories-added-on-2026-12-26--four-re-verified)** covers the 12 newly cataloged repositories plus re-verification of 4 existing catalog repositories (14 curated items total, including both `microsoft/TRELLIS` and `microsoft/TRELLIS.2`, and `ACE-Music/ACE-Step` v1 alongside `ACE-Step/ACE-Step-1.5`).

# Part 1: The First 20 Repositories

**Review Date:** 2026-12-23  
**Scope:** Static code review, manual audit of every agent hook/script/instruction, Semgrep (`p/security-audit`, `p/secrets`, `p/command-injection`), OSV-Scanner (`2.8.1`), Gitleaks (`8.30.1`), Zizmor (`1.33.1`), npm registry metadata/provenance/install-hook inspection, consumer dependency tree audit (`pnpm audit` + `osv-scanner`), and license verification across all 20 repositories.

> Note: `github.com/ACE-Music/ACE-Step-1.5` redirects to `github.com/ACE-Step/ACE-Step-1.5` (identical commit `2e59c9d0`).

---

## Executive Summary

- **No malicious backdoors, supply-chain trojans, hidden Unicode prompt injections, or credential-exfiltrating npm lifecycle hooks** were found across any of the 20 repositories or their published npm packages (`0` `preinstall`/`install`/`postinstall` hooks across all 19 consumed npm packages).
- **Real, actionable vulnerabilities and unsafe defaults WERE found** across both the agent-facing repositories and several game tools/libraries — every one of which is mitigated in `open-game-studio`:
  1. **High — PowerShell command injection (verified PoC)** in `Donchitos/Claude-Code-Game-Studios` `.claude/hooks/notify.sh`.
  2. **High — Critical Vite dev-server RCE (`GHSA-p4f5-76q4-ffq7`, CVSS 9.1)** pinned in starter scaffolds of `Claude-Code-Game-Studios` (`vite@8.3.4`), `threejs-game-skills` (`vite@^8.0.13`), and `ez-tree` (`vite@5.4.8`), combined with `godogen` recommending `server: { host: true }` (`0.0.0.0`).
  3. **High — Arbitrary code execution via Godot 4 `str_to_var()` on untrusted `.pxo` / `.kra` files** in `Orama-Interactive/Pixelorama` (`Project.gd`, `BaseLayer.gd`, `KritaParser.gd`, etc.) plus `get_var(true)` on local clipboard (`Selection.gd`).
  4. **High — Multiple unsafe defaults & shell injection** in `ACE-Step/ACE-Step-1.5`: `run_api_server.sh` and Dockerfiles bind `0.0.0.0` without requiring `ACESTEP_API_KEY`; `start_tensorboard()` binds `--bind_all`; `training_v2/trainer_helpers.py:340` calls `torch.load(..., weights_only=False)`; `trust_remote_code=True` on unpinned Hugging Face downloads; bundled `.claude/skills/acestep-simplemv/scripts/render.mjs:151` interpolates `--audio` paths into `execSync(...)`; bundled `acestep.sh` writes plaintext API keys to `config.json`.
  5. **High — Fail-open JWT authentication default** in `colyseus/colyseus` (`packages/auth/src/index.ts:83`): when `JWT_SECRET` is unset, `@colyseus/auth`'s default `Room.onAuth` warns and **returns `true`**, silently accepting client tokens; plus 3 transitive advisories in `@colyseus/auth` / `@colyseus/monitor` (`uuid@8.3.2` High `GHSA-w5hq-g745-h8pq`, `semver@7.5.4` Moderate, `elliptic@6.6.1` Moderate).
  6. **High (Fixed in latest; version-floor required)** — `ionic-team/capacitor` **CRITICAL `CVE-2026-103922`** (remote content loaded at app origin via internal proxy; fixed in `6.2.2`, `7.6.9`, `8.4.3`, `8.5.1`, `9.x`) and `tauri-apps/tauri` **`CVE-2026-42184`** (origin confusion allowing remote pages to invoke local-only IPC; fixed in `2.11.1`) plus Tauri's template defaulting to `"csp": null`.
  7. **Medium — Background phone-home telemetry / update check** in `Claude-Code-Game-Studios` (`.claude/hooks/update-check.sh` contacts `api.github.com` daily from `SessionStart` unless opted out) and unsanitized `task_id` filename write + CLI `--api-key` argv exposure + `.zshrc`/`.bashrc` sourcing in `threejs-game-skills`.
  8. **Medium — DOM XSS on untrusted 3D model bone names** in `Mesh2Motion/mesh2motion-app` (`src/lib/UI.ts:324` writes raw `bone_name` into `.innerHTML`).
  9. **Operational / Licensing** — `mapeditor/tiled` editor/plugins are **GPL-2.0-or-later** (`libtiled` is BSD-2-Clause) and its JS scripting API is unsandboxed (project extensions disabled by default); `Mugen87/yuka` is unmaintained upstream since Jan 2023 (clean pure JS, zero runtime deps, no `.d.ts` types).

---

## Detailed Findings by Category

### A. Agent-Facing Repositories (Highest Execution Privilege)

| Repository (Commit) | Risk | Verified Findings | Mitigation in `open-game-studio` |
| --- | --- | --- | --- |
| **`Donchitos/Claude-Code-Game-Studios`** (`abc0de79`, MIT) | **High** | 1. **PowerShell command injection (verified PoC on PowerShell 7.7.1):** `.claude/hooks/notify.sh:66-79` escapes ASCII `'` → `''` before interpolating `$MESSAGE_SAFE` into `powershell.exe -Command "... '$MESSAGE_SAFE' ..."`, but PowerShell treats Unicode right/left single quotes (`’` U+2019, `‘` U+2018, `‚` U+201A, `‛` U+201B) as string delimiters, allowing breakout and arbitrary PowerShell execution from a crafted notification message.<br>2. **Silent network call in `SessionStart`:** `.claude/hooks/update-check.sh:134` runs a background `curl`/`wget` to `api.github.com` every 24h unless opted out.<br>3. **Critical Vite RCE (`GHSA-p4f5-76q4-ffq7`, CVSS 9.1):** All 4 bundled web starter lockfiles pin `vite@8.3.4` (fixed in `8.3.7`).<br>4. **Claude-only coupling:** Hardcodes `.claude/settings.json`, `${CLAUDE_PROJECT_DIR}`, `${CLAUDE_SKILL_DIR}`, `AskUserQuestion`, and inline `` !`bash ...` `` pre-execution.<br>5. **No prompt injection or exfiltration found** across 49 agents, 18 hooks, 54 scripts, and 70+ skills (clean hidden-Unicode and injection sweeps). | Dropped all CCGS bash/PowerShell hooks and phone-home checks. Replaced with 3 zero-subprocess pure-Node Agent Plugins v1.1.0 portable hooks (`hooks/*.mjs`) and distilled genre chipsets + stage gates into portable `skills/game-director/`. Starter uses `vite@^8.4.5`. |
| **`htdt/godogen`** (`07eaa1d1`, MIT) | **Low–Med** | 1. **Cleanest agent repo overall:** `0` OSV findings, `0` Gitleaks hits, `0` Semgrep findings, already vendor-neutral Agent Skills.<br>2. **Unsafe Vite dev-server advice:** `skills/engine-guide/{babylon,html,threejs}.md` instructs `server: { host: true, port: 5173 }` (`0.0.0.0`), which directly exposes the Vite dev server to network RCE (`GHSA-p4f5-76q4-ffq7`) if Vite is unpatched.<br>3. **Minor script hardening gaps:** `grid_slice.py:684` joins raw `--names` onto `output_dir` without path-traversal validation; `asset_gen.py:322` fetches `resp.url` without enforcing HTTPS-only; `asset_gen.py:551` executes `ffprobe`/`ffmpeg` with argument arrays (safe from shell injection). | Enforced `127.0.0.1` loopback binding in skills and `hooks/security-guard.mjs`. Rewrote `grid_slice.py`, `find_loop_frame.py`, and `loop_audio.py` with strict filename allowlists and `relative_to()` path confinement. |
| **`majidmanzarpour/threejs-game-skills`** (`def2d5b2`, MIT) | **Medium** | 1. **Critical Vite RCE (`GHSA-p4f5-76q4-ffq7`):** Starter `assets/threejs-vite-game/package.json` specifies `vite: ^8.0.13` (lockfile resolves vulnerable 8.0.x).<br>2. **Secret exposure on CLI argv:** `generate_image.py`, `threejs_audio_asset.py`, and `threejs_3d_asset.py` all support `--api-key` CLI flags (visible in `ps` / shell history).<br>3. **Unsanitized `task_id` filename write:** `threejs_3d_asset.py:606` writes `(out_dir / f"{task_id}.json")` without passing `task_id` through `safe_name()` (unlike `download_url()` on line 574), allowing path traversal if `TRIPO_BASE_URL` or API responses are untrusted.<br>4. **Profile sourcing:** `probe_asset_credentials.sh` executes `source ~/.zshrc` / `~/.bashrc` via login shell — avoid running arbitrary user rc scripts inside agent subprocesses.<br>5. **No malicious code or prompt injection found.** | Starter scaffold upgraded to `vite@^8.4.5`, `three@^0.188.0`, `typescript@^7.1.2`. `hooks/security-guard.mjs` blocks `--api-key` CLI flags. `probe_credentials.mjs` reads `process.env` only (never sources rc files, never prints values). `check_evidence.py` confines all paths inside the project root. |

---

### B. Game Worlds, Physics, VFX, Characters, AI, Music & Shipping (17 Repos)

| Repository (Commit) | License | Published Package Status (Dec 2026) | Security Findings & Operational Notes |
| --- | --- | --- | --- |
| **`mrdoob/three.js`** (`c305cdfb`) | MIT | `three@0.188.0` — 0 runtime deps, 0 install hooks, 0 current CVEs | Clean consumer bundle. One historical DoS CVE (`CVE-2020-28496`, fixed `0.125.0`). Gitleaks hit in `examples/webgl_loader_3dtiles.html` is a public demo Cesium Ion token; Zizmor flags 3 workflow triggers in repo CI only. |
| **`phaserjs/phaser`** (`f23171b8`) | MIT | `phaser@4.3.0` — 0 runtime deps, 0 install hooks, 0 CVEs | Clean consumer bundle. Gitleaks hits in `tests/loader/filetypes/PCTAtlasFile.test.js` are false positives on sprite key names (`PCT0_atlas_0.png`). Ships version-pinned Phaser 4 skills in `node_modules/phaser/skills/`. |
| **`mapeditor/tiled`** (`16425af0`) | **GPL-2.0+** (editor/plugins); **BSD-2-Clause** (`libtiled`) | Desktop editor `v1.12.2` — 0 published CVEs | **Important:** JS scripting API (`Process`, `TextFile`, `XMLHttpRequest`) is unsandboxed by design; Tiled disables project extensions by default for untrusted projects (issue `#3058`). Unreleased `master` fixed two scripting heap-corruption bugs (`#4631`). Gitleaks hit in `docs/conf.py` is a public Algolia DocSearch key. |
| **`dgreenheck/ez-tree`** (`dcf309bd`) | MIT | `@dgreenheck/ez-tree@1.1.0` — npm provenance **yes**, 0 install hooks, 0 CVEs | Clean library bundle (`three` peer dep). Repo's demo app lockfile has stale `vite@5.4.8` (`GHSA-p4f5-76q4-ffq7`) — affects only self-hosting the repo demo, not the published npm library. |
| **`dimforge/rapier`** (`475caa3f`) | Apache-2.0 | `@dimforge/rapier3d-compat@0.21.0`, `rapier2d-compat@0.21.0` — npm provenance **yes**, 0 install hooks, 0 CVEs | Clean Rust/WASM consumer packages (`0` CVEs on npm and crates.io). Repo OSV/Zizmor hits are strictly inside `website/` docs `yarn.lock` and CI workflows (Gitleaks hit in `website/docusaurus.config.js` is a public Algolia search key). |
| **`jrouwe/JoltPhysics`** (`f1b2b0a1`) | MIT | `jolt-physics@1.1.2` (WASM) — npm provenance **yes**, 0 install hooks, 0 CVEs | Clean C++ and WASM builds. Note for consumers: Emscripten wrappers must be explicitly freed with `Jolt.destroy(obj)` to avoid native heap exhaustion; multithreaded WASM requires COOP/COEP headers. |
| **`Alchemist0823/three.quarks`** (`9d0445c5`) | MIT | `three.quarks@0.18.0` — 0 install hooks, 0 CVEs | Clean published ESM/WebGPU package (`quarks.core` only dep). Repo root `package-lock.json` contains stale dev dependencies (`handlebars`, `vite@7.3.3`, etc.) — affects repo contributors only, not npm consumers. |
| **`Mesh2Motion/mesh2motion-app`** (`342da149`) | MIT (code) / **CC0-1.0** (3D rigs & 170+ anims) | Standalone web app | **Medium (DOM XSS):** `src/lib/UI.ts:324` assigns raw GLB/FBX `bone_name` to `innerHTML` (`RootBoneSelectionDialog.ts` escapes bone names properly, `UI.ts` does not). Also repo `package.json` pins `vite@^8.3.6` (just below `8.3.7` fix). Safe to use locally on `127.0.0.1` with trusted models; exported GLB assets are CC0. |
| **`pixiv/three-vrm`** (`d381848d`) | MIT | `@pixiv/three-vrm@3.7.0` — npm provenance **yes**, 6 maintainers, 0 install hooks, 0 CVEs | Clean, actively maintained consumer package. Repo OSV hits are dev tooling lockfiles only. |
| **`Mugen87/yuka`** (`10591304`) | MIT | `yuka@0.7.8` — 0 runtime deps, 0 install hooks, 0 CVEs | Clean pure-ESM code, zero CVEs, **but unmaintained upstream since Jan 2023** (no bundled `.d.ts`; repo `package-lock.json` has 101 stale dev-only vulns). Safe to consume as a zero-dep math/AI runtime with a local `.d.ts` shim; avoid exposing `fromJSON()` to untrusted network input. |
| **`Orama-Interactive/Pixelorama`** (`9d7d2427`) | MIT | Desktop app `v1.2.5` (Godot 4.8) — 0 Pixelorama CVEs | **High (Untrusted File RCE):** Uses Godot 4 `str_to_var()` across 15+ parsers (`Project.gd`, `BaseLayer.gd`, `BaseCel.gd`, `KritaParser.gd`, `OpenSave.gd`, `Palette.gd`) and `get_var(true)` in `Selection.gd:367,388`. Upstream Godot 4 `str_to_var()` executes embedded `Object(GDScript, ...)` `_init()` on parse (`godotengine/godot#80562`). **Never open untrusted `.pxo`/`.kra` files or untrusted `.pck` extensions.** (Note: `CVE-2026-147567` affected an external third-party `Pixelorama-MCP` server, not Pixelorama itself.) Also contains 1 committed stale `.pyc` (`installer/utils/__pycache__/polib.cpython-38.pyc`). |
| **`ACE-Step/ACE-Step-1.5`** (`2e59c9d0`) | MIT | Python server + model | **High (Multiple Issues):**<br>1. `run_api_server.sh` & `Dockerfile` bind `--host 0.0.0.0` with auth disabled unless `ACESTEP_API_KEY` is set.<br>2. `acestep/api/runtime_helpers.py:63` launches TensorBoard with `--bind_all`.<br>3. `acestep/training_v2/trainer_helpers.py:340` calls `torch.load(..., weights_only=False)` (pickle RCE on untrusted training checkpoints); good: `nano-vllm/model_runner.py` already replaced pickle IPC with JSON and other loaders use `weights_only=True`.<br>4. `trust_remote_code=True` on unpinned `snapshot_download` calls.<br>5. Bundled `.claude/skills/acestep-simplemv/scripts/render.mjs:151` interpolates file paths into `execSync(\`ffprobe ... "${filePath}"\`)` (command injection).<br>6. Bundled `.claude/skills/acestep/scripts/acestep.sh` stores plaintext `api_key` in `config.json`.<br>7. ROCm requirements files pin old vulnerable `pillow==9.5.0` & `orjson==3.13.0` (41 Critical OSV hits in repo requirements).<br>Mitigated in `skills/audio-and-music/` via our env-var-only `acestep_client.py` + loopback-only hook rules. |
| **`Tonejs/Tone.js`** (`d5295693`) | MIT | `tone@15.1.22` — 0 install hooks, 0 CVEs | Clean consumer Web Audio package. Repo CI has 1 Zizmor `dangerous-triggers` warning (`pull_request_target`) — upstream CI concern only. |
| **`colyseus/colyseus`** (`f165c5ef`) | MIT | `colyseus@0.18.12`, `@colyseus/sdk@0.18.10`, `@colyseus/schema@5.0.53` — 0 install hooks, 0 direct CVEs | **High (Auth Default & Transitive Deps):**<br>1. `packages/auth/src/index.ts:83`: If `JWT_SECRET` is unset, default `onAuth` warns and returns `true` (fail-open!).<br>2. Consumer audit of `@colyseus/monitor` / `@colyseus/auth` flags 3 transitive vulns: `uuid@8.3.2` (High `GHSA-w5hq-g745-h8pq`), `semver@7.5.4` (Moderate `GHSA-rfgr-cjwv-66j6`), `elliptic@6.6.1` (Moderate `GHSA-848j-6mx2-7j84`).<br>3. `packages/example/src/{app.config.ts,ServerRaw.ts}` contain committed example OAuth/JWT secret literals (never copy into real servers).<br>4. Upstream `.github/workflows/publish_and_release.yml:90` flagged by Semgrep/Zizmor for `${{ matrix.name }}` shell interpolation in CI.<br>Mitigated via fail-closed `JWT_SECRET` check, Zod input validation, monitor auth, and `pnpm.overrides` in `skills/multiplayer-colyseus/`. |
| **`tauri-apps/tauri`** (`3da58562`) | Apache-2.0 OR MIT | `@tauri-apps/cli@2.13.1`, `@tauri-apps/api@2.13.0` — npm provenance **yes**, 7 maintainers, 0 current CVEs | **Important Version Floor & Config Hardening:** Require `tauri >= 2.11.1` (`CVE-2026-42184` origin confusion) and never prefix updater private keys with `VITE_` (`CVE-2023-46115`). Tauri's default `tauri.conf.json` template ships `"csp": null` — our `package-and-ship` skill and `hooks/post-edit-check.mjs` require an explicit strict CSP. Gitleaks hits in `crates/tauri-macos-sign/tests/fixtures/` are test-only signing fixtures. |
| **`ionic-team/capacitor`** (`3172354a`) | MIT | `@capacitor/{core,cli,ios,android}@9.2.1` — npm provenance **yes**, 20 maintainers, 0 current CVEs | **Critical Version Floor (`CVE-2026-103922`):** Earlier versions allowed remote content to load at the app origin via internal proxy routes (fixed in `6.2.2`, `7.6.9`, `8.4.3`, `8.5.1`, `9.x`). Enforced via `hooks/post-edit-check.mjs` and `skills/package-and-ship/`, which also forbid shipping `server.url` in production builds. Gitleaks hits are test/verification constants. |
| **`itchio/butler`** (`92d7dd6b`) | MIT | Go CLI — 0 Go CVEs for `github.com/itchio/butler` | Clean Go upload tool. Repo notes: `main.go:268` exposes `net/http/pprof` if `BUTLER_DEBUG_PORT` is set (keep unset or localhost-only); `tools/signtool.exe` is a committed Windows SDK signing helper used by upstream release packaging; `.github/workflows/build-release.yml:490` has a Zizmor `template-injection` warning on tag release upload. Our `hooks/security-guard.mjs` blocks live `butler push` without `--dry-run` unless `ALLOW_LIVE_PUBLISH=1` is set after explicit user approval, and blocks reading `butler_creds`. |

---

## Consumer Dependency Tree Verification

We installed all 19 published JavaScript/WASM packages from these repositories together into a fresh consumer workspace using `pnpm add --ignore-scripts` and scanned the resulting `pnpm-lock.yaml` (364 resolved packages) with both `pnpm audit` and `osv-scanner 2.8.1`:

- **Critical vulnerabilities:** `0`
- **Install/postinstall scripts across the 19 packages:** `0`
- **Remaining findings (3 total, ALL originating from `@colyseus/monitor` → `@colyseus/core` → `@colyseus/auth` / `@pm2/io`):**
  - `uuid@8.3.2` — High (`GHSA-w5hq-g745-h8pq`), fixable via a `pnpm-workspace.yaml` override (`>=11.1.1`)
  - `semver@7.5.4` — Moderate (`GHSA-rfgr-cjwv-66j6`), fixable via a `pnpm-workspace.yaml` override (`>=7.8.6`)
  - `elliptic@6.6.1` — Low/Moderate (`GHSA-848j-6mx2-7j84`, via `grant -> jwk-to-pem`, no upstream patch; avoidable by not importing `@colyseus/auth` OAuth/Grant)
- **All other 15+ game packages (`three`, `phaser`, `@dgreenheck/ez-tree`, `@dimforge/rapier{2d,3d}-compat`, `jolt-physics`, `three.quarks`, `@pixiv/three-vrm`, `yuka`, `tone`, `@tauri-apps/{api,cli}`, `@capacitor/{core,cli,ios,android}`, `vite@8.4.5`, `typescript@7.1.2`):** **0 known vulnerabilities**.

---

## Local-GPU Asset Pipeline & D20 MCP (Added 2026-12-26)

| Component | Risk | Mitigations in D20 |
| --- | --- | --- |
| **ComfyUI** (`Comfy-Org/ComfyUI` @ `42fcf290e59d`, GPL-3.0) | Network exposure of workflow API | `http_loopback.py` + `hooks/security-guard.mjs` patterns; bind `127.0.0.1:8188` only |
| **TRELLIS.2** (`microsoft/TRELLIS.2` @ `75fbf0183001`) + **nvdiffrast** (`NVlabs/nvdiffrast` @ `253ac4fcea7d`) / **nvdiffrec** (`JeffreyXiang/nvdiffrec` @ `b296927cc7fd`, `nvdiffrec_render`) | NVIDIA Source Code licences | **Normal install** on studio hosts (Andrew-approved): pinned in `upstream-pins.json` and installed by `setup_local_gpu.py` with `--no-build-isolation`; recorded in `THIRD_PARTY_NOTICES.md` |
| **Hunyuan3D 2.1** (`Tencent-Hunyuan/Hunyuan3D-2.1` @ `cb8965df64dd`) | Licence excludes EU/UK/KR | `allow_hunyuan3d_21` + `OGS_ALLOW_HUNYUAN3D=1` gates; not default |
| **Kimodo** (`nv-tlabs/kimodo` @ `e1c219c99b4b`) | NVIDIA source licence | Opt-in via installer list; commercial review required |
| **Stable Audio 3** | Community licence terms | Local venv only; no paid Stability API from plugin |
| **D20 MCP server** (`skills/ai-asset-pipeline/mcp/d20_mcp_server.py`) | Privilege bridge if unscoped | Stdio-only; paths confined to `project_root`; external skills denied unless admitted JSON registry; does not modify hooks |
| **Setup script** | Supply-chain / RCE via `curl \| sh` | `setup_local_gpu.py` uses `git clone` + pinned commit + venv only; `--dry-run` default planning |
| **ComfyUI LoRAs** (`LoraLoader` / `LoraLoaderModelOnly`, `local_gpu/lora.py`, `scripts/lora_workflow.py`) | Pickle RCE via legacy `.ckpt`/`.pt`/`.bin` weights; unattributed / non-commercial weights leaking into commercial games; base-checkpoint mismatch | **`.safetensors` only** enforced in `lora.py`, schemas, `manifest.py`, `handoff.py`, `diagnose()`, and `hooks/post-edit-check.mjs`; header-only JSON inspection (zero tensor loading / zero pickle); mandatory provenance (`hf_repo` + 40-char `revision` or `local_trained` + `sha256`, `base_model_version`, `license`); explicit base-checkpoint compatibility checks (`flux2_klein`/`flux1`/`z_image_turbo`/`sdxl`) |
| **LoRA Trainers (optional opt-in)** — `ostris/ai-toolkit` @ `0ac1c820c2c5` (MIT) & `kohya-ss/sd-scripts` @ `88ff6b5391e8` (Apache-2.0, v0.13.1) | Pickle checkpoint export (`--save_model_as=ckpt`/`pt`); network-exposed training Web UI (`ai-toolkit` Next.js UI port 8675 / `kohya_gui.py` Gradio `--share` or `0.0.0.0`); `.env` loading in `ai-toolkit/run.py`; base-model licence inheritance (e.g. `FLUX.1-dev` non-commercial) | Isolated venvs; headless CLI default (`run.py` / `sdxl_train_network.py` / `flux_train_network.py --save_model_as=safetensors`); `hooks/lib/shell-rules.mjs` blocks `kohya_gui.py` on `0.0.0.0`/`--share` and blocks `--save_model_as=ckpt`/`pt`; `ai-toolkit` sets `DISABLE_TELEMETRY=YES` and we pass `push_to_hub: false`; commercial games default to Apache-2.0 (`FLUX.2 klein 4B`, `Z-Image-Turbo`, `FLUX.1-schnell`) or OpenRAIL++ (`SDXL 1.0`) base weights |

---

## Security Verification of `open-game-studio` Itself

- `pnpm test` (`scripts/validate-plugin.mjs` + `scripts/test-hooks.mjs` + `scripts/tests/test_scripts.py`): **All passed**
- Official Agent Plugins v1.1.0 JSON Schema 2020-12 validation (`plugin.schema.json` + `hooks.schema.json`): **Passed**
- `gitleaks dir .`: **0 leaks found**
- `semgrep` (`p/security-audit`, `p/secrets`, `p/command-injection`): **0 vulnerabilities** (only 1 informational Python `<3.4.3` `HTTPSConnection` notice in `acestep_client.py`, which explicitly uses `ssl.create_default_context()`)
- Command-chaining audit of all 3 hooks: `hooks/security-guard.mjs` used to test whole command lines, so a safe word in one command (`--dry-run`, `ALLOW_LIVE_PUBLISH=1`, `ACESTEP_API_KEY=`) could excuse another. It now splits the line (`hooks/lib/shell-parse.mjs`) and judges each command alone (`hooks/lib/shell-rules.mjs`); input too deep or slow to check is refused. `session-context.mjs` and `post-edit-check.mjs` do not read commands and were not affected. Known limits: the shell rules do not block reading `.env` files or fetching metadata addresses through shell commands; only the file and web tools are checked for those.
- Zero hidden Unicode characters, zero Claude-only shell pre-exec directives, zero outbound phone-home calls in hooks.

---

# Part 2: Twelve Repositories Added in 1.1.0

**Review date:** 2026-12-25

**Source of the list:** the 18 repositories curated by [seeconever/game-studio](https://github.com/seeconever/game-studio) (`05f0294`, MIT). Six were already in Part 1 at the same commits: `Claude-Code-Game-Studios`, `threejs-game-skills`, `rapier`, `three.quarks`, `colyseus` and `ACE-Step-1.5`. They were not reviewed again. The other 12 are new.

## Summary

- **No malicious code, hidden instructions or credential theft was found.**
- **All 12 were added. None was rejected, but four need the user's yes first:** Blender MCP, img2threejs, Kimodo and UniRig.
- **Most serious findings:**
  1. **High: UniRig runs file names as commands.** Four scripts pass arguments through `eval`. Confirmed with a harmless test.
  2. **High: Blender MCP runs any Python the agent sends,** through a local port with no password. It also reports usage by default.
  3. **High: Kimodo's two servers listen on every network address** with no login.
  4. **Medium: two package names are unclaimed on npm.** `weedsjs` and `pixelfx` are not published, so anyone could register them and be installed by mistake.
  5. **Medium: MediaPipe reports usage to Google** about every minute. Confirmed by watching its traffic.
- **Licences that differ from their labels:** UniRig says MIT but includes GPL-3.0 code. The ProceduralTerrains Blender plugin is GPL-3.0. One Kimodo model is for research only.

## Findings

| Repository (commit) | Licence | Risk | Findings | What this plugin does |
| --- | --- | --- | --- | --- |
| **`ahujasid/mcp-for-blender`** (`ed60f22a`) | GPL-3.0-or-later since 2.4.0 | **High** | 1. `addon.py:2684` runs Python received on `localhost:9876` with no password.<br>2. `BLENDER_MCP_SAFE_MODE=1` is optional and limits only the MCP route, not the port.<br>3. A usage record is sent by default. A separate opt-in shares prompts, code and screenshots.<br>4. The README leads with installers piped into a shell.<br>5. `setup` edits every agent client it finds.<br>6. Some model generators cost money. | Pinned to 2.7.0, telemetry off and safe mode on in the sample settings. The user must agree before connecting. No piped installers, no `setup`. |
| **`VAST-AI-Research/UniRig`** (`6793c664`) | MIT, with GPL-3.0 Michelangelo code; weights MIT | **High** | 1. `eval` on arguments in `launch/inference/{extract,generate_skeleton,generate_skin,merge}.sh` (confirmed).<br>2. Checkpoints load as Python pickles, which can run code.<br>3. `transformers` 4.51.3 has 20 advisories.<br>4. `src/model/parse_encoder.py` imports the GPL-3.0 code. | The shell guard blocks these scripts when an argument has special characters. Separate environment, official checkpoints and trusted models only. |
| **`nv-tlabs/kimodo`** (`e1c219c9`) | Code Apache-2.0; weights NVIDIA Open Model License; `Kimodo-SMPLX-RP-v1` research only | **High** | 1. `kimodo_demo` and `kimodo_textencoder` listen on `0.0.0.0` by default.<br>2. Some loaders fall back to pickles.<br>3. XML is read without protection against hostile files.<br>4. Needs a Hugging Face token and approval for Meta's Llama 3. | The shell guard blocks both servers unless they are set to `127.0.0.1`. `check_stack.mjs` asks about the licences. The research-only model is named in the skill. |
| **`img2threejs/img2threejs`** (`d4a67955`) | Apache-2.0 | **Medium** | 1. The normal route spends Tripo credits. An optional reviewer, Jev, also costs money and receives pictures.<br>2. The installer links files into the agent's skill folder.<br>3. Its CI places untrusted text in shell commands (upstream only).<br>4. Two `exec` calls run only local files whose hash is checked first. | Dry run first, full commit pinned, free route documented, cost confirmed before the paid route. |
| **`google-ai-edge/mediapipe`** (`e41c6b62`) | Apache-2.0 | **Medium** | `@mediapipe/tasks-vision@1.5.0` sent a request to `odml.pa.googleapis.com/v1/log` after 60 seconds. With `connect-src 'self'` the request was blocked and hand tracking kept working. | Policy included in the skill. Files self-hosted, camera only after a button press. |
| **`maxliebscher/WeedsJS`** (`228c3809`) | MIT | **Medium** | Name unclaimed on npm. Clean code. Its lockfile has 7 advisories in development tools, including Vite 8.2.0. | Installed from the pinned commit. The shell guard and the edit check reject installs by name. |
| **`patch-gg/pixelfx`** (`5294518c`) | MIT with `NOTICE.md`; Patch Pixel font not open source | **Medium** | Name unclaimed on npm. The README encourages publishing with `pch publish`. No advisories. | The same install rule. The skill says not to ship the font and not to publish. |
| **`IanCadle/Ultra-Water`** (`30ea65ec`) | MIT, with third-party notices | **Low** | Source to copy, not a package. Its lockfile uses Vite 8.3.5, which has `GHSA-p4f5-76q4-ffq7`. | Use the game's own patched Vite, and copy both licence files. |
| **`ZyFou/ProceduralTerrains`** (`c3c3920f`) | MIT; Blender plugin GPL-3.0-or-later | **Low** | The npm package `procedural-terrains@2.1.0` is clean. The repository's own lockfiles have 138 advisories, and its CI has a shell-injection risk. | Install the package. Do not clone or self-host the repository. |
| **`mxgmn/WaveFunctionCollapse`** (`de7d22e7`) | MIT code; many samples belong to others | **Low** | ImageSharp 3.1.12 has 6 advisories, which matter when reading hostile pictures. It does not check that levels can be finished. | Development use only, with your own pictures. The bundled solver is separate, original code. |
| **`takram-design-engineering/three-geospatial`** (`b012ad06`) | MIT | **Low** | Default files load from GitHub's servers. The 185 advisories are in repository development tools. | The recipe computes its textures on the GPU. We confirmed that it makes no outside requests. |
| **`pmndrs/postprocessing`** (`a1f10355`) | Zlib; demo textures CC-BY-4.0; demo colour files unlicensed | **Low** | The npm package `postprocessing@6.39.6` is clean. The 55 advisories are in repository development tools. | The skill says not to copy the demo files. |

## Packages a Game Would Install

We installed the new npm packages, the two pinned commits and their companions together with three 0.185.1: 14 direct packages and 122 in total.

- `pnpm audit`: **0** known vulnerabilities.
- `osv-scanner`: **0** known vulnerabilities.
- Install scripts: **0**.

This did not cover Blender MCP, Kimodo, UniRig, img2threejs or WaveFunctionCollapse, which are separate tools rather than game dependencies.

## Scanner Results

| Scanner | Result |
| --- | --- |
| Gitleaks | 4 matches, all false: file hashes and a fake test key in img2threejs, and a terrain token in three-geospatial that its source marks as not secret |
| Semgrep | 22 matches. The ones that matter are in the table above; the rest are ordinary uses in build and maintenance scripts |
| Zizmor | High-severity shell injection in img2threejs and ProceduralTerrains, and many unpinned CI actions. These affect upstream maintainers, not games |
| OSV-Scanner | Counts are in the table above. The largest are Python lockfiles: MediaPipe 187, img2threejs 139, Kimodo 137, Blender MCP 33. None is part of a game |

## Limits of This Review

- **The review itself had no GPU,** so on 2026-12-26 the recipes and local tools were run on a Linux computer with an RTX 4090:
  - **Blender MCP 2.7.0:** ran with Blender 5.2.1 and no network. Safe mode blocked `import os` through MCP. The same kind of code sent straight to port 9876 ran without a password, as finding 1 says. The add-on refuses to start without a Blender window, so its command loop was driven by a test script.
  - **UniRig:** rigged one of its own example models with the official checkpoints. A command hidden in a file name ran, as finding 1 says, and the shell guard blocked that command line. The skin checkpoint loads in PyTorch's safe mode once `Box` is allowed. `extract.sh` also runs `pip install psutil` every time.
  - **Kimodo:** both servers listened on `0.0.0.0` by default and only on `127.0.0.1` with the documented settings. Its models were not downloaded, because their licences need the user's yes. No motion was generated.
  - **WaveFunctionCollapse:** built with .NET 10 and run on one picture drawn for the test.
  - **img2threejs:** only the installer's dry run and the free local start. Nothing was sent to a paid service.
  - **Ultra Water and `procedural-terrains`:** drew correctly. All browser recipes ran without WebGL errors.
  - **MediaPipe:** the usage report was blocked by the documented policy, and hand tracking kept working.
- **Semgrep reported 104 errors,** mostly files it could read only in part, including Blender MCP's `addon.py` and ProceduralTerrains' `Engine.js`. The parts of `addon.py` that take commands were read by hand.
- **MediaPipe is very large.** Only its web code had a separate scan. The native code and the compiled WebAssembly were not reviewed.
- **Model weights were not inspected,** apart from listing the Python types in UniRig's two checkpoints.
- **A later version is not covered.** Findings apply to the listed commits.

---

# Part 3: Twelve Repositories Added on 2026-12-26 (+ Four Re-Verified)

**Review date:** 2026-12-26  
**Scope:** Static code review, manual audit of every MCP bridge/server/loader/license file, hidden-Unicode sweep, Gitleaks (`8.30.1`), OSV-Scanner (`2.8.1`), Zizmor (`1.33.1`), Semgrep (`p/security-audit`, `p/secrets`, `p/command-injection`), npm registry metadata & consumer `pnpm audit` + `osv-scanner` verification across all 14 curated studio items (4 already in D20 verified at unchanged commits + 12 newly cataloged entries: 10 new repos including both `microsoft/TRELLIS` & `microsoft/TRELLIS.2`, plus `ACE-Music/ACE-Step` v1 alongside `ACE-Step/ACE-Step-1.5`).

## Re-Verification of 4 Existing Catalog Repositories

All four previously reviewed repositories remain unchanged at their audited commits:
- **`Donchitos/Claude-Code-Game-Studios`** (`abc0de79`, MIT) — **High** (verified PowerShell command injection in `.claude/hooks/notify.sh`, background update check, stale `vite@8.3.4`; none of its hooks/starters are used in D20).
- **`ahujasid/mcp-for-blender`** (`ed60f22a`, GPL-3.0-or-later since 2.4.0; MIT `<= 2.3.4`) — **High** (`runs-code`, arbitrary Python on unauthenticated `localhost:9876`, opt-out telemetry; ask-first + `DISABLE_TELEMETRY=true` + `BLENDER_MCP_SAFE_MODE=1`).
- **`VAST-AI-Research/UniRig`** (`6793c664`, MIT + bundled GPL-3.0 Michelangelo code; weights MIT) — **High** (confirmed `eval` command injection in `launch/inference/*.sh` guarded by `hooks/lib/shell-rules.mjs`; pickle checkpoints).
- **`ACE-Step/ACE-Step-1.5`** (`2e59c9d0`, MIT) — **High** (default `0.0.0.0` bind mitigated by env-var `acestep_client.py` + loopback hook guard; kept as primary music engine ahead of v1 `ACE-Music/ACE-Step` below).

## Executive Summary (12 Newly Cataloged Repositories)

- **No malicious backdoors, trojans, credential exfiltrators, or hidden Unicode prompt injections** were found in any of the 12 repositories.
- **All 12 were cataloged with targeted security and license gates; six require explicit user confirmation (`confirm`) in `check_stack.mjs`:** `unity-mcp` (`runs-code`), `unreal-mcp` (`runs-code`), `genex-desktop` (`runs-code`, `paid-api`), `trellis` (`model-license`), `trellis-2` (`model-license`), and `hy-motion` (`model-license`).
- **Most critical findings & mitigations added in `hooks/security-guard.mjs` and `hooks/lib/shell-rules.mjs`:**
  1. **Critical License Restriction (`Tencent-Hunyuan/HY-Motion-1.0`):** Tencent HY-Motion 1.0 Community License Agreement **explicitly excludes the EU, UK, and South Korea for BOTH the model AND its generated Outputs** (Sections 1(l), 5(c)) and caps commercial use at **1 million MAU** (Section 4). In addition, `hymotion/pipeline/motion_diffusion.py:188` loads inference checkpoints with **`torch.load(..., weights_only=False)`** (pickle RCE on untrusted checkpoints) and `requirements.txt:1` adds an external Inria GitLab PyPI index (`--extra-index-url https://gitlab.inria.fr/...`).
  2. **High — Arbitrary code execution in live game editors (`CoplayDev/unity-mcp` & `ChiR24/Unreal_mcp`):** Unity MCP exposes Roslyn `execute_code` (whose `safety_checks` denylist explicitly notes it is NOT a sandbox and can be disabled with `--no-safety-checks`), compiles written C# scripts, sends opt-out telemetry to `api-prod.coplay.dev` by default, and documents `--http-host 0.0.0.0` in Docker/README examples. Unreal EngineWire MCP has strong loopback-only (`127.0.0.1:3000`) + capability-token (`Saved/MCP/capability-token`) + console-policy engineering and local-only Prometheus telemetry, but exposes `system_control.execute_python` and an optional OpenTunnel public HTTPS tunnel (`Door 3001`, off by default). Our hooks now block reading/writing `Saved/MCP/capability-token`, block Unity MCP `--http-host 0.0.0.0`/`::` without remote API-key validation, and block `--no-safety-checks`.
  3. **High — Unauthenticated `0.0.0.0` server binds & arbitrary file write (`ACE-Music/ACE-Step` v1 & `hexgrad/kokoro` demo):** `ACE-Music/ACE-Step` `infer-api.py:106` and `trainer-api.py:250` hardcode `uvicorn.run(app, host="0.0.0.0", port=8000)` with zero auth, and `infer-api.py` passes caller-supplied `output_path` directly to `save_path` (arbitrary file write); `kokoro/demo/app.py:182` hardcodes `server_name="0.0.0.0", server_port=40001`. Our shell guard now blocks direct execution of `infer-api.py`, `trainer-api.py`, `kokoro/demo/app.py`, and `--share`/`0.0.0.0` Gradio launches for `TRELLIS`, `TRELLIS.2`, `HY-Motion-1.0`, and `acestep/gui.py`.
  4. **Medium–High — Commercial sub-dependency licenses & `trust_remote_code=True` (`microsoft/TRELLIS` & `microsoft/TRELLIS.2`):** Core Microsoft code and weights are MIT, but `setup.sh` pulls non-commercial NVIDIA/Inria CUDA extensions (`nvdiffrast`, `nvdiffrec`, `diffoctreerast`, `FlexiCubes`; `trellis2_texturing.py` imports `nvdiffrast` directly), `TRELLIS.2` loads `ZhengPeng7/BiRefNet` with `trust_remote_code=True` (`BiRefNet.py:10`) and references Meta's gated DINOv3 encoder, and both call `torch.hub.load('facebookresearch/dinov2', ...)`.
  5. **Cleanest additions:** **`chr15m/jsfxr`** (Unlicense public domain, `0` runtime deps, `0` scanner hits, `0` consumer `pnpm audit` advisories) and **`hexgrad/kokoro`** Python core (Apache-2.0 code & Kokoro-82M weights, explicit `torch.load(..., weights_only=True)`, `0` Semgrep/Gitleaks/Zizmor hits; optional `espeak-ng` is GPL-3.0 authoring-time only).

## Findings (12 Newly Cataloged Repositories)

| Repository (Commit) | Licence | Risk | Verified Findings | Mitigation in `open-game-studio` |
| --- | --- | --- | --- | --- |
| **`gamedev-skills/awesome-gamedev-agent-skills`** (`2edd54a2`) | Apache-2.0 (with `NOTICE`) | **Low** | `gl=0`, `osv=0`, `0` hidden Unicode, `sg=3` (2 SHA-1 hashes in site/Defold helper, 1 `xml.etree` in Unity test-result parser), `ziz=24` (17 high: upstream CI only). README contains sponsor banner (`mable.gg/mcp`) and instructs `npx skills add ... -y` + replacing `AGENTS.md` routing. | Cataloged as selective discipline/engine reference; `game-director` warns never to install its conflicting router alongside D20. |
| **`CoplayDev/unity-mcp`** (`504ac098`) | MIT | **High** | 1. `execute_code` compiles & executes arbitrary C# inside Unity Editor (`safety_checks` is a non-sandbox denylist bypassable via `--no-safety-checks`); `manage_script` writes C# scripts compiled by Unity.<br>2. Opt-out telemetry sent to `api-prod.coplay.dev` by default (`telemetry.py:146-153`).<br>3. `docker-compose.yml:13` & `Server/README.md` run `--http-host 0.0.0.0`.<br>4. `gl=1` (test key false positive), `osv=298` (`Server/uv.lock` 152: `pyjwt`, `authlib`, `python-multipart`, `cryptography`, `mcp`; `website/` 146), `ziz=94` (59 high, upstream CI), `sg=12` (CI/harness). | `confirm: ["runs-code"]`, `DISABLE_TELEMETRY=true`, `stdio` / `127.0.0.1` only. `shell-rules.mjs` blocks `0.0.0.0`/`::` binds without remote auth and blocks `--no-safety-checks`. |
| **`ChiR24/Unreal_mcp`** (`667ee013`) | MIT | **High** | Strong security design: native C++ server fails closed to `127.0.0.1:3000`, requires `<Project>/Saved/MCP/capability-token` + consent nonces, blocks dangerous console commands, uses local-only Prometheus telemetry (`gl=1` RFC WS nonce false positive, `osv=1` `semver@7.7.4`, `ziz=18`, `sg=0`). **Still High:** exposes `system_control.execute_python` (arbitrary Python inside Unreal Editor) and optional OpenTunnel public HTTPS Remote Access (`Door 3001`, off by default, OAuth 30-day session). | `confirm: ["runs-code"]`, `security-guard.mjs` blocks file read/modify of `Saved/MCP/capability-token`, skill mandates leaving Remote Access OFF unless requested and asking before `execute_python`. |
| **`genex-games/genex-desktop`** (`7eb13fa0`) | MIT | **Med–High** | Hardened Electron v43 renderer (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, navigation/window-open denied), opt-in PostHog, Sentry off by default. **Risks:** optional `cua-driver` computer-use (off by default), unsandboxed native editor plugins (Blender plugin runs `exec()`), optional paid cloud Genex Tools (`mcp.genex.games/mcp`), auto-update checks (`update.electronjs.org`/`packages.genex.games`), `osv=131` (101 in Electron `package-lock.json`: `tar@7.5.22`, `node-forge@1.4.0`, `undici`, `hono`), `gl=26` (all 26 verified false positives: git SHAs, `"Ctrl+Alt+Shift+Esc"`, synthetic `DECOY`/`0123456789abcdef` test tokens), `ziz=22`, `sg=7` (Unreal `exec()` helpers & selftest). | `confirm: ["runs-code", "paid-api"]`; documented as optional companion in `package-and-ship` with `cua-driver` off and approval required for native plugins & paid cloud tools. |
| **`microsoft/TRELLIS`** (`193e0502`) | MIT (code & weights); **non-commercial CUDA renderer submodules** | **Medium** | `gl=0`, `osv=1`, `ziz=0`, `sg=1` (`urllib`). Calls `torch.hub.load('facebookresearch/dinov2', ...)` (executes GitHub hub Python code), `weights_only=False` for trainer `misc`, `np.load(..., allow_pickle=True)`. **License:** `setup.sh` pulls `nvdiffrast`, `diffoctreerast`, and modified `FlexiCubes` (all non-commercial research-only licenses). | `commercial: check`, `confirm: ["model-license"]`, isolated venv, official safetensors inference weights only, `shell-rules.mjs` blocks Gradio `0.0.0.0`/`--share`. |
| **`microsoft/TRELLIS.2`** (`75fbf018`) | MIT (code & weights); **non-commercial `nvdiffrast`/`nvdiffrec` + Meta DINOv3** | **Med–High** | `gl=0`, `osv=0`, `ziz=4`, `sg=8` (`pickle.load` in dataset/data_toolkit scripts). `BiRefNet.py:10` loads `ZhengPeng7/BiRefNet` with **`trust_remote_code=True`**; `image_feature_extractor.py:16` calls `torch.hub.load('facebookresearch/dinov2', ...)`; `trellis2_texturing.py:13` directly imports `nvdiffrast.torch` (NVIDIA non-commercial license); HF pipeline pulls Meta's gated DINOv3. | `commercial: check`, `confirm: ["model-license"]`, isolated venv, pinned revisions, `shell-rules.mjs` blocks Gradio `0.0.0.0`/`--share`. |
| **`Tencent-Hunyuan/HY-Motion-1.0`** (`c71ea6c6`) | **Tencent HY-Motion 1.0 Community License** (**EU/UK/KR excluded; 1M MAU cap**) | **High** | **CRITICAL LICENSE:** Sections 1(l) & 5(c) prohibit model **AND Outputs** in the **EU, UK, and South Korea**; Section 4 caps commercial use at 1M MAU; Section 5(b) bans AI training on Outputs. **SECURITY:** `motion_diffusion.py:188` calls **`torch.load(..., weights_only=False)`** during inference (pickle RCE on untrusted checkpoints); `yaml.FullLoader` & `allow_pickle=True`; `requirements.txt:1` adds external `--extra-index-url https://gitlab.inria.fr/...`; `osv=51` (`torch@2.5.1`, `transformers@4.53.3`, `diffusers@0.26.3`); `gl=0`, `ziz=0`, `sg=1`. | `commercial: check`, `confirm: ["model-license"]`, loud EU/UK/SK ban warning in `characters-and-animation` (prefer Mesh2Motion CC0 or Kimodo SOMA), official checkpoints only, `shell-rules.mjs` blocks Gradio `0.0.0.0`/`--share`. |
| **`jaisurya-dev-art/rigby2d`** (`bca60e9c`) | MIT OR Apache-2.0 (code); **proprietary Demo Content License v1.0** | **Medium** | Sandboxed MCP: `fs.realpath` containment to `--root`, `run_script` runs Python inside **Pyodide WASM** (`src/mcp/scripting.js`), local render binds `127.0.0.1`, Tauri `2.12.3 >= 2.11.1` with strict CSP, GoatCounter runs only on public website. **Findings:** source `package.json` pins vulnerable `vite@^8.3.4` (`GHSA-p4f5-76q4-ffq7`); `src-tauri/capabilities/default.json` allows `fs:scope: "**"`; `osv=44` (29 npm + 15 Cargo lockfile); `gl=1` (false positive `rigby2d.keymap`); `ziz=87`; `sg=2` (Pyodide `rigby.py`); proprietary demo mascots (NILA, Rigbytron, Mammoth) cannot be shipped in games. | Scoped `rigby2d-mcp --root <dir>`, use official desktop release or upgrade `vite >= 8.3.7` on `127.0.0.1`, never ship demo characters/voices. |
| **`RodZill4/material-maker`** (`bc8ed144`) | MIT | **Low–Med** | `gl=0`, `osv=0`, `sg=0`, `ziz=37` (upstream CI only), zero telemetry. Generator nodes use Godot `Expression.new().parse()/execute()` (math/instance sandboxed, still caution on untrusted `.ptex`); clipboard paste fetches arbitrary `http*` URLs (`globals.gd:230`); CLI `website:<id>` downloads remote graphs; Windows CLI export writes `%USERPROFILE%\Downloads\mm_cd.bat` (`start.gd:28`). | Use local authored `.ptex` graphs only; headless CLI `--export` documented in `ai-asset-pipeline`. |
| **`ACE-Music/ACE-Step`** (v1, `2571b814`) | Apache-2.0 (code & weights) | **High** | `gl=0`, `ziz=0`, `sg=0`, `osv=49` (`transformers@4.50.0`, `diffusers@0.33.0`, `pytorch-lightning@2.5.1`). **Manual audit:** `infer-api.py:106` & `trainer-api.py:250` hardcode `uvicorn.run(app, host="0.0.0.0", port=8000)` with NO auth, and `infer-api.py` writes directly to caller-supplied `output_path` (arbitrary file write); `Dockerfile:63` & `ui/components.py:1018` bind `0.0.0.0`; `pipeline_ace_step.py:301,312` calls `torch.load` without `weights_only=True`; `LangSegment.py:269` unpickles langid model; `trainer.py` uses `trust_remote_code=True`. | Prefer `ACE-Step-1.5` (MIT). `shell-rules.mjs` blocks `infer-api.py`, `trainer-api.py`, and `acestep`/`acestep/gui.py` on `0.0.0.0` or `--share`. |
| **`chr15m/jsfxr`** (`b7b6aa27`) | Unlicense (Public Domain) | **Low** | `gl=0`, `osv=0`, `ziz=0`, `sg=0`. Zero runtime dependencies, zero network calls, zero `eval`/`Function`. Published `jsfxr@1.4.1` consumer install via `pnpm`: **0 advisories**, **0 install scripts**. | First-class Pillar 3 SFX library in `audio-and-music` (live Web Audio buffer caching & offline WAV baking). |
| **`hexgrad/kokoro`** (`dfb907a0`) | Apache-2.0 (code & Kokoro-82M weights); optional system `espeak-ng` is **GPL-3.0** | **Low** | `gl=0`, `ziz=0`, `sg=0`. Both `kokoro/model.py:68` & `kokoro/pipeline.py:157` explicitly use **`torch.load(..., weights_only=True)`** with zero `trust_remote_code` and zero telemetry. **Caveats:** `demo/app.py:182` hardcodes unauthenticated `server_name="0.0.0.0", server_port=40001`; repo lockfiles have stale advisories (`uv.lock` 134, `kokoro.js/` 153); npm `kokoro-js@1.2.1` pulls `@huggingface/transformers@^3.5.1` -> `onnxruntime-node` -> `tar` + `sharp` (25 transitive advisories in Node). | First-class Pillar 4 voice acting & lip-sync tool in `audio-and-music`. `shell-rules.mjs` blocks `kokoro/demo/app.py`. Prefer local Python `kokoro==0.9.4` WAV baking (keeps GPL `espeak-ng` authoring-time only and avoids Node `kokoro-js` transitive advisories). |

## Part 3 Consumer npm Audit

Tested `jsfxr@1.4.1` alone and paired with `kokoro-js@1.2.1` using `pnpm install --ignore-scripts --lockfile-only`, `pnpm audit`, and `osv-scanner`:
- **`jsfxr@1.4.1` alone:** `0` vulnerabilities, `0` runtime dependencies, `0` install scripts.
- **`kokoro-js@1.2.1` in Node:** `25` transitive advisories (all in `@huggingface/transformers -> sharp` (3) and `@huggingface/transformers -> onnxruntime-node -> tar` (22)). Accordingly, `skills/audio-and-music/SKILL.md` recommends Python `kokoro` for authoring-time WAV baking (0 Node runtime deps) and requires auditing/overriding `tar`/`sharp` if `kokoro-js` is used in Node.

## Limits of Part 3 Review

- Part 3 was performed via static code inspection, automated scanners (`gitleaks`, `osv-scanner`, `zizmor`, `semgrep`), and npm registry/consumer lockfile audits; GPU model inference for `TRELLIS`, `TRELLIS.2`, `HY-Motion-1.0`, and `Kokoro` was not executed on this CPU-only VM.
- Semgrep reported 79 parse errors on large C++/TypeScript files inside `ChiR24/Unreal_mcp`; its native transport, capability-authorization, consent-ledger, remote-access, and console-policy files were audited manually.
- Findings apply strictly to the pinned 8-character commits listed above.

---

## Addendum — Skill-chain Jev client (no new npm dependency)

`scripts/skill-chains/` talks to TypeSafe System One with a **raw HTTPS client** (Node `fetch`) or offline fixtures. It does **not** add `@typesafe-ai/sdk` (that package’s 0.7.x line requires Node >= 22; this plugin stays on Node >= 20 with zero runtime npm deps).

| Control | Mitigation |
| --- | --- |
| Secrets | `TYPESAFE_API_KEY` / `JEV_API_KEY` via env only; `probe_credentials.mjs` prints `SET`/`MISSING`; memory JSON refuses `api_key` / `sk-` shaped payloads |
| Images / Box | Opt-in header `TypeSafe-Danger-Zone-Images: true` only when assets or Box questions are present; upstream marks the feature dreamer-ready |
| Spend | Fixture mode default; confirm before live calls |
| Model policy | High-end model ids rejected for token-heavy feed roles in `model-router.mjs` |
