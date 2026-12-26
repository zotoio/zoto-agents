# 2D Skeletal Animation (`Rigby2D`) & Text-to-Motion (`HY-Motion-1.0`)

Verified against `jaisurya-dev-art/rigby2d` (`bca60e9c`, MIT OR Apache-2.0 code; proprietary Demo Content License v1.0) and `Tencent-Hunyuan/HY-Motion-1.0` (`c71ea6c6`, Tencent HY-Motion 1.0 Community License Agreement).

---

## 1. `jaisurya-dev-art/rigby2d` (2D Skeletal Animation, 9 Runtimes & Kokoro Lip-Sync)

**Rigby2D** is an open-source 2D skeletal animation editor and native runtime suite (Phaser 4, PixiJS 8, Godot 4, Unity, Defold, Cocos Creator, Ren'Py, vanilla JS, Rust) with mesh deformation, IK, physics constraints, built-in viseme **audio lip-sync**, and a **sandboxed stdio MCP server**.

### Safe MCP Setup
```json
{
  "mcpServers": {
    "rigby2d": {
      "command": "rigby2d-mcp",
      "args": ["--root", "/abs/path/to/your-game/assets/rigs"]
    }
  }
}
```
- **Path containment:** `Workspace` (`src/mcp/tools.js`) resolves `fs.realpath` and confines every read/write to the explicit `--root` folder(s). Always scope `--root` to the game's rig directory, never `/` or `$HOME`.
- **Sandboxed scripting:** The MCP `run_script` tool executes Python inside **Pyodide (WebAssembly)**, not host Python (`src/mcp/scripting.js`).
- **Kokoro-82M Audio Lip-Sync Handoff:** Generate 24 kHz `.wav` dialogue in `audio-and-music` with Kokoro-82M, save into your `--root` folder, then invoke Rigby2D's `add_audio_track` and `lip_sync` tools (supporting loudness/text alignment, Rhubarb cues, Papagayo/Moho `.dat`, or on-device Whisper) to auto-key mouth visemes before exporting to Phaser 4 / Godot 4 / Unity.

### Licensing & Security Guardrails (From Audit)
- **Code & your own rigs are MIT OR Apache-2.0 — Demo Characters are NOT open source:** `branding/DEMO-LICENSE.md` reserves all product/commercial rights to **NILA**, **Rigbytron**, **Mammoth**, and the scene demo (including banning ML voice training on NILA's voice). Never ship demo characters, rigs, or voices in a game.
- **Upgrade Vite before running `web:dev` from source:** Upstream `package.json` pins `"vite": "^8.3.4"` (vulnerable to `GHSA-p4f5-76q4-ffq7`). Use the official desktop release (Tauri `2.12.3 >= 2.11.1`, strict CSP, signed updates) or upgrade `vite >= 8.3.7` and bind `127.0.0.1` if building from source.
- **Desktop Tauri capability note:** Upstream `src-tauri/capabilities/default.json` allows `fs:scope: "**"` so users can open projects anywhere on disk; open only trusted `.rigby` files. GoatCounter analytics (`src/analytics.js`) runs only on `rigby2d.com`/GitHub Pages, never on localhost or desktop builds.

---

## 2. `Tencent-Hunyuan/HY-Motion-1.0` (Local Text-to-3D Humanoid Motion — Strictly License-Gated)

**HY-Motion-1.0** generates SMPL-H / FBX 3D humanoid motion clips from text prompts on Linux with an NVIDIA GPU (**26 GB VRAM** for standard `HY-Motion-1.0`; **24 GB VRAM** for `HY-Motion-1.0-Lite`, fitting `zoto` RTX 4090).

### CRITICAL LICENSE WARNING — READ BEFORE DOWNLOADING OR GENERATING
**`Tencent-Hunyuan/HY-Motion-1.0` is NOT MIT/Apache.** It uses the **Tencent HY-Motion 1.0 Community License Agreement** (`License.txt`), which imposes strict legal limits that **apply to BOTH the model AND its generated Outputs**:

1. **Geographic Prohibition (EU, UK, South Korea EXCLUDED):** Sections 1(l) and 5(c) explicitly exclude the **European Union, United Kingdom, and South Korea** from the licensed Territory and forbid using, distributing, or displaying **the model OR its Outputs** outside the Territory. **You CANNOT ship a game containing HY-Motion-generated animations to players in the EU, UK, or South Korea** without a separate written Tencent license!
2. **Commercial MAU Cap:** Section 4 requires a separate commercial license from Tencent if products/services exceed **1 million monthly active users (MAU)**.
3. **No AI Training & Mandatory Notice:** Section 5(b) forbids training/improving other AI models with Outputs; Sections 3(d) and 5(a) require shipping the Notice file and passing restrictions downstream.
4. **Always prefer Mesh2Motion (CC0) or Kimodo (`Kimodo-SOMA-RP-v1.2`, NVIDIA Open Model License) first** for any game targeting global/EU/UK/KR players. Only use HY-Motion-1.0 after showing the user these exact terms and receiving explicit written approval (`check_stack.mjs` enforces `model-license` + `commercial: check`).

### Security Guardrails (From Audit)
- **Pickle RCE on inference checkpoints:** `hymotion/pipeline/motion_diffusion.py:188` calls **`torch.load(ckpt_name, map_location="cpu", weights_only=False)`**. `loaders.py`/`t2m_runtime.py` use `yaml.FullLoader` and `smplh2woodfbx.py:556` uses `np.load(..., allow_pickle=True)`. **Load only official Tencent checkpoints** in an isolated Python venv; never load third-party `.ckpt`/`.pt` files.
- **External GitLab PyPI index:** `requirements.txt:1` sets `--extra-index-url https://gitlab.inria.fr/...` for `fbxsdkpy` and pins `torch==2.5.1`/`transformers==4.53.3` (51 OSV advisories). Install inside a dedicated isolated venv and verify `fbxsdkpy` necessity before adding the third-party index.
- **Loopback Gradio only:** Run `GRADIO_SERVER_NAME=127.0.0.1 python3 gradio_app.py` (never `0.0.0.0` or `--share`; enforced by `hooks/security-guard.mjs`).
