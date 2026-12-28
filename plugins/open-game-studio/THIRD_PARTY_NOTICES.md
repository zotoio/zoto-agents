# Third-Party Notices & Upstream Licensing

`open-game-studio` is a vendor-neutral Agent Plugin that integrates workflows, recipes, and hardened helper tooling for 44 upstream open-source repositories reviewed at pinned commits on 2026-12-23 (20), 2026-12-25 (12), and 2026-12-26 (12). No third-party runtime binaries or compiled libraries are vendored inside this plugin; games you build install upstream packages directly from their official registries or releases under their respective licenses.

## Reviewed Repositories & Licenses

| Repository | Pinned Commit | License | Notes |
| --- | --- | --- | --- |
| `Donchitos/Claude-Code-Game-Studios` | `abc0de79` | MIT | Workflow concepts, genre defaults, and stage gates adapted without Claude-only hooks or phone-home checks. |
| `htdt/godogen` | `07eaa1d1` | MIT | Multi-engine silent-failure notes, capture patterns, and asset utility designs adapted with hardened input checks. |
| `majidmanzarpour/threejs-game-skills` | `def2d5b2` | MIT | Director routing, visual scorecard, evidence manifest, and canvas inspection concepts adapted for cross-agent use. |
| `mrdoob/three.js` | `c305cdfb` | MIT | 3D browser renderer (`three`). |
| `phaserjs/phaser` | `f23171b8` | MIT | 2D HTML5 game framework (`phaser` v4.x). |
| `mapeditor/tiled` | `16425af0` | GPL-2.0-or-later (`tiled` editor & plugins); BSD-2-Clause (`libtiled`, `tmxrasterizer`, `tmxviewer`); BSD-3-Clause (`qtpropertybrowser`) | Map data you author in Tiled is yours; do not link GPL editor code into proprietary binaries (`libtiled` is BSD-2-Clause). |
| `dgreenheck/ez-tree` | `dcf309bd` | MIT | Procedural 3D trees (`@dgreenheck/ez-tree`). |
| `dimforge/rapier` | `475caa3f` | Apache-2.0 | 2D/3D Rust/WASM physics (`@dimforge/rapier3d-compat`, `@dimforge/rapier2d-compat`). |
| `jrouwe/JoltPhysics` | `f1b2b0a1` | MIT | High-performance 3D physics (C++ / Godot 4 built-in / `jolt-physics` WASM). |
| `Alchemist0823/three.quarks` | `9d0445c5` | MIT | Batched WebGL/WebGPU VFX particle system (`three.quarks`). |
| `Mesh2Motion/mesh2motion-app` | `342da149` | MIT (code) / CC0-1.0 (3D models, rigs, animations) | Browser rigging and animation tool with 170+ CC0 animations. |
| `pixiv/three-vrm` | `d381848d` | MIT | VRM 0.x/1.0 avatar loader for Three.js (`@pixiv/three-vrm`). |
| `Mugen87/yuka` | `10591304` | MIT | Game AI library (`yuka`; unmaintained upstream since Jan 2023, zero runtime dependencies). |
| `Orama-Interactive/Pixelorama` | `9d7d2427` | MIT | Open-source pixel art and sprite animation editor. |
| `ACE-Step/ACE-Step-1.5` (alias `ACE-Music/ACE-Step-1.5`) | `2e59c9d0` | MIT | Open-source AI music generation model and FastAPI server. |
| `Tonejs/Tone.js` | `d5295693` | MIT | Web Audio synthesis and scheduling framework (`tone`). |
| `colyseus/colyseus` | `f165c5ef` | MIT | Authoritative Node.js multiplayer server (`colyseus`, `@colyseus/sdk`, `@colyseus/schema`). |
| `tauri-apps/tauri` | `3da58562` | Apache-2.0 OR MIT | Desktop (and mobile) WebView app bundler (`@tauri-apps/cli`, `@tauri-apps/api`). |
| `ionic-team/capacitor` | `3172354a` | MIT | Native iOS/Android bridge for web games (`@capacitor/core`, `@capacitor/cli`, `@capacitor/ios`, `@capacitor/android`). |
| `itchio/butler` | `92d7dd6b` | MIT | Incremental patch uploader for itch.io. |
| `ahujasid/mcp-for-blender` | `ed60f22a` | GPL-3.0-or-later since 2.4.0 (2.3.4 and earlier: MIT) | Separate tool that lets an agent control Blender. No code is copied here. The licence does not cover models you make with it. |
| `IanCadle/Ultra-Water` | `30ea65ec` | MIT, with parts from three.js, Dave Hoskins and Epic Games / Sébastien Hillaire (all MIT) | Copy both `LICENSE` and `THIRD_PARTY_NOTICES.md` into any game that uses its source. |
| `maxliebscher/WeedsJS` | `228c3809` | MIT | Grass and plants. Not on npm; install from the pinned commit. |
| `nv-tlabs/kimodo` | `e1c219c9` | Code: Apache-2.0. Weights: NVIDIA Open Model License. `Kimodo-SMPLX-RP-v1` weights: non-commercial research only. Text model: Meta Llama 3 licence | Motion from text. Read all the terms before downloading. |
| `VAST-AI-Research/UniRig` | `6793c664` | Code: MIT, but includes GPL-3.0 Michelangelo code. Weights: MIT. Training data: CC-BY-4.0 | Automatic rigging. Use as a separate tool; do not copy its code into a game. |
| `img2threejs/img2threejs` | `d4a67955` | Apache-2.0 | Agent skill that rebuilds a picture as Three.js shapes. |
| `ZyFou/ProceduralTerrains` | `c3c3920f` | MIT (npm package); GPL-3.0-or-later (separate Blender plugin) | Terrain (`procedural-terrains`). |
| `patch-gg/pixelfx` | `5294518c` | MIT, with a notice file. The Patch Pixel font is not open source | Pixel-art effects. Not on npm; install from the pinned commit. Do not ship the font. |
| `google-ai-edge/mediapipe` | `e41c6b62` | Apache-2.0 | Hand, face and body tracking (`@mediapipe/tasks-vision`). |
| `mxgmn/WaveFunctionCollapse` | `de7d22e7` | MIT (code). Many sample pictures belong to others | Layouts from an example picture. Draw your own samples. The bundled tile solver is original code. |
| `takram-design-engineering/three-geospatial` | `b012ad06` | MIT | Sky, haze and clouds (`@takram/three-atmosphere`, `@takram/three-clouds`, `@takram/three-geospatial`). |
| `pmndrs/postprocessing` | `a1f10355` | Zlib. Demo textures: CC-BY-4.0. Demo colour lookup files: no licence | Bloom, anti-aliasing and tone mapping (`postprocessing`). Do not copy the demo files. |
| `gamedev-skills/awesome-gamedev-agent-skills` | `2edd54a2` | Apache-2.0 (with `NOTICE`) | 82 reference skills across 12 game engines, disciplines and genres. Keep `NOTICE` if adapting files; do not install its conflicting router alongside `game-director`. |
| `CoplayDev/unity-mcp` | `504ac098` | MIT | Unity Editor MCP bridge (`mcpforunityserver`). Separate authoring tool; disable opt-out telemetry (`DISABLE_TELEMETRY=true`) and keep loopback/`stdio`. |
| `ChiR24/Unreal_mcp` | `667ee013` | MIT | Unreal Engine 5 EngineWire MCP bridge (`unreal-engine-mcp-server`). Separate authoring tool; protect `Saved/MCP/capability-token` and keep Remote Access off by default. |
| `genex-games/genex-desktop` | `7eb13fa0` | MIT | Electron AI-native multi-engine game studio and playtest loop (`genex-desktop`). Separate desktop tool. |
| `microsoft/TRELLIS` | `193e0502` | MIT (code & weights). Submodules `NVlabs/nvdiffrast`, `JeffreyXiang/diffoctreerast` and modified `nv-tlabs/FlexiCubes` carry non-commercial research-only licences | Local 3D generation model. Check sub-dependency licence terms before commercial use. |
| `microsoft/TRELLIS.2` | `75fbf018` | MIT (code & weights). `NVlabs/nvdiffrast` and `nvdiffrec` carry NVIDIA non-commercial licences; DINOv3 carries Meta's gated DINOv3 licence | Local 4B O-Voxel PBR 3D generation model. Check sub-dependency and DINOv3 terms before commercial use. |
| `Tencent-Hunyuan/HY-Motion-1.0` | `c71ea6c6` | Tencent HY-Motion 1.0 Community License Agreement (**EU, UK and South Korea excluded for BOTH model and Outputs**; 1M MAU commercial cap; no AI training on Outputs; mandatory Notice) | Text-to-3D humanoid motion model. Do not ship Outputs in the EU, UK or South Korea without a written Tencent licence. |
| `jaisurya-dev-art/rigby2d` | `bca60e9c` | MIT OR Apache-2.0 (code & 9 runtimes). Demo assets (NILA, Rigbytron, Mammoth, scene demo): proprietary non-commercial Rigby2D Demo Content License v1.0 | 2D skeletal animation editor, runtimes, Kokoro lip-sync and sandboxed MCP. Never ship demo characters or voices. |
| `RodZill4/material-maker` | `bc8ed144` | MIT | Procedural PBR texture authoring and 3D painting desktop tool with headless CLI export. |
| `ACE-Music/ACE-Step` | `2571b814` | Apache-2.0 (code & weights) | Legacy v1 local AI music generation model; prefer `ACE-Step/ACE-Step-1.5` (MIT) for new projects. |
| `chr15m/jsfxr` | `b7b6aa27` | Unlicense (Public Domain) | Zero-dependency procedural arcade/retro SFX synthesizer and WAV exporter (`jsfxr`). |
| `hexgrad/kokoro` | `dfb907a0` | Apache-2.0 (code & Kokoro-82M weights). Optional system `espeak-ng` fallback is GPL-3.0 | Local 82M-parameter TTS voice acting and lip-sync audio source (`kokoro`, `kokoro-js`). Use `espeak-ng` at authoring time only; never statically link it into proprietary binaries. |


## Local-GPU Pipeline Upstreams (Optional Install, 2026-12-26)

Not vendored in the plugin. Install via `skills/ai-asset-pipeline/scripts/setup_local_gpu.py` at pins in `skills/ai-asset-pipeline/references/upstream-pins.json`.

| Repository | Pinned Commit | License | Role |
| --- | --- | --- | --- |
| `Comfy-Org/ComfyUI` | `42fcf290e59d` | GPL-3.0 | ComfyUI host (loopback) |
| `Tongyi-MAI/Z-Image` | `26f23eda626f` | Apache-2.0 | Z-Image-Turbo |
| `black-forest-labs/flux2` | `50fe51627778` | Apache-2.0 | FLUX.2 klein 4B |
| `microsoft/TRELLIS.2` | `75fbf0183001` | MIT (+ NVIDIA deps) | Image→3D default |
| `Tencent-Hunyuan/Hunyuan3D-2.1` | `cb8965df64dd` | Tencent Hunyuan Community | Opt-in image→3D |
| `VAST-AI-Research/SkinTokens` | `273b691d3598` | Apache-2.0 | Rigging |
| `nv-tlabs/kimodo` | `e1c219c99b4b` | NVIDIA Source Code | Motion |
| `QwenLM/Qwen3-TTS` | `022e286b98fb` | Apache-2.0 | Voice |
| `Stability-AI/stable-audio-3` | `4007b6f2987b` | Stability Community | SFX |
| `donmccurdy/glTF-Transform` | npm `@gltf-transform/cli` | MIT | GLB compression/LOD |
| `ostris/ai-toolkit` | `0ac1c820c2c5` | MIT | Optional bespoke LoRA trainer (FLUX.2 / FLUX.1 / SDXL / Z-Image; `.safetensors` only) |
| `kohya-ss/sd-scripts` | `88ff6b5391e8` | Apache-2.0 | Optional headless LoRA trainer (v0.13.1; SDXL / FLUX / `--run_control` / Post-Hoc EMA; `.safetensors` only) |

### NVIDIA dependencies (default TRELLIS.2 install on studio hosts)

| Repository | Pinned Commit | License | Role |
| --- | --- | --- | --- |
| `NVlabs/nvdiffrast` | `253ac4fcea7d` | NVIDIA Source Code License | TRELLIS.2 rendering / export |
| `JeffreyXiang/nvdiffrec` | `b296927cc7fd` | NVIDIA Source Code License (renderutils fork; package `nvdiffrec_render`) | TRELLIS.2 PBR environment light / split-sum |

## Adapted Workflow Ideas

The eight-stage workflow, the grey-box rules, the starting numbers for game feel, and the rule of picking two to four libraries are adapted and rewritten from [`seeconever/game-studio`](https://github.com/seeconever/game-studio) at commit `05f0294`. It is a source of ideas and a curated list, not one of the 44 repositories above. Its licence:

```text
MIT License

Copyright (c) 2026 seeconever

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
