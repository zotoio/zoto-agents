---
name: characters-and-animation
description: Rig, animate, and integrate 2D and 3D heroes, enemies, and VRM anime avatars in Three.js, Phaser, and native engines using Mesh2Motion (170+ CC0 3D animations), @pixiv/three-vrm (v3.7+ VRM avatars with spring bones & expressions), Rigby2D (2D skeletal animation across 9 runtimes with Kokoro audio lip-sync & sandboxed MCP), UniRig (auto-rigging unusual 3D creatures), Kimodo (text-to-motion), and HY-Motion-1.0 (strictly license-gated text-to-motion). Covers SkeletonUtils.clone, AnimationMixer crossfades, root-motion vs in-place locomotion, held prop sockets, and license/security guardrails. Use for 2D or 3D character pipelines, lip-sync, and skeletal animation.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.4.0"
  repos: Mesh2Motion/mesh2motion-app, pixiv/three-vrm, jaisurya-dev-art/rigby2d, VAST-AI-Research/UniRig, nv-tlabs/kimodo, Tencent-Hunyuan/HY-Motion-1.0, htdt/godogen
---

# 3D Characters & Animation: Mesh2Motion + `three-vrm`

Combine **Mesh2Motion** (MIT platform + **CC0** skeletons & 170+ animations for human, quadruped, bird, dragon, shark, spider, etc.) for rigging/retargeting GLBs with **`@pixiv/three-vrm`** (`@^3.7.0`, MIT) for VRM anime/stylized avatars featuring spring-bone hair/clothing physics, facial expressions, and eye `lookAt`.

## 1. Mesh2Motion Pipeline (3D Heroes & Creatures)

1. Start from a clean T-pose or A-pose GLB (Blender, procedural, or `ai-asset-pipeline`).
2. Load the GLB in Mesh2Motion (`app.mesh2motion.org` or self-hosted `pnpm install && pnpm run dev` from `Mesh2Motion/mesh2motion-app`).
3. Fit the matching skeleton preset (`human`, `fox`, `horse`, `bird`, `dragon`, `shark`, `snake`, `spider`, `kaiju`), preview weight skinning, select clips from the 170+ CC0 library (idle, walk, run, jump, attack, hit, die), and export a single combined **GLB**.
4. Place the exported `.glb` in `public/assets/models/` and record its real-world height in meters in the project's asset manifest (e.g., `1.8m tall`).
5. **Security note when self-hosting Mesh2Motion:** `src/lib/UI.ts` assigns raw bone names to `.innerHTML` (`show_selected_bone_overlay`), which creates DOM XSS if you open untrusted third-party GLB/FBX models on a shared origin. Run Mesh2Motion locally on `127.0.0.1` (or patch `.innerHTML` → `.textContent`) and only open trusted models.

## 2. `@pixiv/three-vrm` Pipeline (3D Anime & Stylized Avatars)

```bash
pnpm add @pixiv/three-vrm
```

Register `VRMLoaderPlugin` on Three.js `GLTFLoader`, optimize joint matrices, and call `vrm.update(delta)` every frame so spring bones (hair/skirts), expressions, and lookAt animate smoothly:

```ts
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";

export async function loadVrmAvatar(url: string, scene: THREE.Scene): Promise<VRM> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.loadAsync(url);
  const vrm = gltf.userData.vrm as VRM;

  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  vrm.scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) obj.frustumCulled = false;
  });
  // VRM 0.x faces -Z; rotate to match +Z forward if needed:
  VRMUtils.rotateVRM0(vrm);

  scene.add(vrm.scene);
  return vrm;
}
```

## 3. Gameplay Animation Discipline (Avoid Silent Bugs)

Read `references/vrm-and-mesh2motion.md` for `AnimationMixer` state machines, VRM expression/humanoid retargeting, and held-prop sockets.

- **Cloning enemies:** Never call `gltf.scene.clone()` on a skinned mesh — every clone binds to the original skeleton! Always use `SkeletonUtils.clone(gltf.scene)` from `three/addons/utils/SkeletonUtils.js` and create one `THREE.AnimationMixer` per instance.
- **In-place vs root motion:** Strip horizontal root translation (`Hips` X/Z) when your physics controller drives movement so the character doesn't drift away from its capsule collider; keep Y for vertical hops.
- **Smooth state transitions:** Crossfade (`next.reset().fadeIn(0.15).play(); prev.fadeOut(0.15)`) instead of snapping clips abruptly; use `THREE.LoopOnce` + `clampWhenFinished = true` for attacks, dodges, and death clips.
- **Held weapons / props:** Attach props to the rig's right-hand bone (`vrm.humanoid.getNormalizedBoneNode("rightHand")` or `skeleton.getBoneByName(...)`) rather than manually chasing world coordinates each frame.
- **Inspect motion, not just stills:** Capture an unpaused short sequence covering idle → run → turn → action to catch foot sliding, inverted facing, or collapsed limbs.

### Hero-Quality First-Person Viewmodel Rigging & Animation (Mandatory Gate)

> **All hands or objects held by users must be super high quality.**

When rigging or animating first-person hands and held objects:
- **Sculpted, articulated rigs:** full wrist, palm, thumb, and individual finger bone chains (no rigid mittens or fused slabs); clean skin weighting at knuckle/wrist bends under close-up FOV.
- **Hero PBR alignment:** keep vertex normals, tangents, and UV seams clean through skinning and glTF export so normal/roughness/metallic maps read sharply inches from the camera.
- **Polished animation set:** author and crossfade **idle** (subtle breathing/sway), **move** (walk/sprint bob, inertia/lag, turn sway), and **action** (equip/unequip, primary use/fire recoil, secondary action, reload/interact, follow-through) clips with zero pops or floating grips.
- **Exact contact sockets:** anchor held weapons/tools to dedicated grip/hand bones and validate grip alignment across desktop and narrow mobile aspect ratios (`engine-3d-threejs`).

## 4. 2D Skeletal Animation & Audio Lip-Sync (`jaisurya-dev-art/rigby2d`)

For 2D games (Phaser 4, PixiJS 8, Godot 4, Unity, Defold, Cocos, Ren'Py, JS, Rust), use **Rigby2D** (MIT OR Apache-2.0 code & runtimes) for bone/mesh deformation, IK, physics constraints, and frame-accurate **audio viseme lip-sync** paired with `Kokoro-82M` WAVs from `audio-and-music`:
- Scope its stdio MCP server tightly: `rigby2d-mcp --root /abs/path/to/game/assets/rigs` (`run_script` runs inside Pyodide WASM).
- **Never ship demo characters** (NILA, Rigbytron, Mammoth) — they carry a proprietary non-commercial Demo Content License.
- Read `references/rigby2d-and-hymotion.md` for lip-sync handoff and Vite `>= 8.3.7` source-build notes.

## 5. When the Libraries Above Are Not Enough (NVIDIA GPU Only)

| Need | Tool | Needs | Before use |
| --- | --- | --- | --- |
| A skeleton for a body no preset fits | [VAST-AI-Research/UniRig](https://github.com/VAST-AI-Research/UniRig) | 8 GB of GPU memory, Python 3.11, Linux | Trusted files with plain names only: its scripts run file names as commands |
| A movement that is not in the 170+ clips (global release) | [nv-tlabs/kimodo](https://github.com/nv-tlabs/kimodo) | 17 GB of GPU memory, or 3 GB with the text model on the CPU | Show the user NVIDIA's model licence. `Kimodo-SMPLX-RP-v1` is for research only |
| High-detail humanoid text-to-motion (**non-EU/UK/KR only!**) | [Tencent-Hunyuan/HY-Motion-1.0](https://github.com/Tencent-Hunyuan/HY-Motion-1.0) | 26 GB VRAM (24 GB for `-Lite`, fits `zoto` RTX 4090), Linux | **STRICT LICENSE GATE:** Tencent Community License **prohibits model & Outputs in EU, UK, and South Korea** + 1M MAU cap; inference uses `torch.load(..., weights_only=False)` (official checkpoints only) |

Try Mesh2Motion (3D) or Rigby2D (2D) first; neither needs an NVIDIA GPU. Run `game-director/scripts/check_stack.mjs unirig kimodo hy-motion --commercial` before downloading any model, then read `references/unirig-and-kimodo.md` and `references/rigby2d-and-hymotion.md`.
