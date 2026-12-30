---
name: characters-and-animation
description: "Rig, animate and integrate 2D and 3D heroes, enemies and VRM anime avatars with Mesh2Motion, @pixiv/three-vrm, Rigby2D, UniRig, Kimodo and HY-Motion-1.0 (license-gated). Use when a user asks to rig or retarget a GLB, add walk, run or attack animations, load a .vrm avatar, fix sliding feet or clones sharing a skeleton, lip-sync dialogue, auto-rig a creature, generate motion from text, or build first-person hands and weapon viewmodels in Three.js, Phaser or native engines."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.0"
  repos: Mesh2Motion/mesh2motion-app, pixiv/three-vrm, jaisurya-dev-art/rigby2d, VAST-AI-Research/UniRig, nv-tlabs/kimodo, Tencent-Hunyuan/HY-Motion-1.0, htdt/godogen
---

# Characters & Animation

Pick the rigging and motion route for 2D and 3D characters, then wire it into gameplay without silent bugs. Done means the character moves, turns and acts correctly in a running capture, and every model and asset licence has been checked.

## Always-on rules

- Try Mesh2Motion (3D) or Rigby2D (2D) first; neither needs an NVIDIA GPU. UniRig, Kimodo and HY-Motion are for what those cannot do.
- Before downloading any model, run `node ../game-director/scripts/check_stack.mjs unirig kimodo hy-motion --commercial`, show the user the licence terms, and wait for a yes.
- HY-Motion-1.0 prohibits the model **and its Outputs** in the EU, UK and South Korea and has a 1M MAU cap. Use it only with explicit written approval.
- Never call `gltf.scene.clone()` on a skinned mesh. Use `SkeletonUtils.clone` and one `AnimationMixer` per instance.
- When a physics controller drives movement, play in place: strip `Hips` X/Z root translation and keep Y.
- Open only trusted model and rig files, use only official model checkpoints, and bind local tools to `127.0.0.1`.
- Never ship Rigby2D demo characters (NILA, Rigbytron, Mammoth): their licence is proprietary and non-commercial.
- **Hero-Quality First-Person Viewmodel (mandatory gate):** all hands or objects held by users must be super high quality.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| 2D hero, enemy or skeletal animation (Phaser 4, PixiJS 8, Godot 4, Unity and others) | Use Rigby2D. Scope its MCP server with `--root` to the game's rig folder. | `references/rigby2d-and-hymotion.md` |
| 3D anime or stylized VRM avatar | Use `@pixiv/three-vrm` (`^3.7.0`). Call `vrm.update(delta)` every frame; check `vrm.meta` rights. | `references/vrm-and-mesh2motion.md` |
| Rig or retarget a 3D hero or creature GLB, or pick CC0 clips | Use Mesh2Motion: fit a skeleton preset, pick clips, export one GLB, record its height. | `references/vrm-and-mesh2motion.md` |
| Play animations in gameplay: clones, crossfades, root motion, held props | One mixer per instance, crossfade states, attach props to the right-hand bone. | `references/animation-runtime.md` |
| A body no Mesh2Motion preset fits | Auto-rig with UniRig (NVIDIA GPU, Linux). Trusted files with plain names only. | `references/unirig-and-kimodo.md` |
| A movement not in the clip library | Text-to-motion with Kimodo (global release). Show NVIDIA's model licence first. | `references/unirig-and-kimodo.md` |
| High-detail humanoid text-to-motion | HY-Motion-1.0, only after the licence gate above; never for EU, UK or South Korea players. | `references/rigby2d-and-hymotion.md` |
| Lip-sync for spoken dialogue (2D or VRM) | Generate Kokoro-82M WAVs, then drive Rigby2D visemes or VRM mouth expressions. | `references/lip-sync.md` |
| First-person hands, weapons, tools or other held objects | Build articulated rigs, hero PBR, idle/move/action clips and exact grip sockets. | `references/viewmodel-rigging.md`; shared gate `../game-director/references/production-gates.md` |
| Licence, credential, loopback or editor-tool question | Apply the shared security and cost rules plus the per-tool guardrails in the rows above. | `../game-director/references/security-and-cost.md` |

## Start here

```bash
pnpm add @pixiv/three-vrm   # VRM avatars only
node <game-director-dir>/scripts/check_stack.mjs unirig kimodo hy-motion --commercial   # before any model download
```

## Hand-offs

- Clean T-pose or A-pose source GLBs come from `ai-asset-pipeline` or Blender.
- Lighting and the separate viewmodel layer are in `engine-3d-threejs`; 2D scenes are in `engine-2d-phaser`.
- Capsule colliders and character controllers are in `physics-and-destruction`.
- Dialogue audio comes from `audio-and-music`; enemy behaviour from `game-ai-yuka`.

## Done when

- A short unpaused capture covers idle → run → turn → action with no foot sliding, inverted facing or collapsed limbs.
- Loaded `.glb`/`.vrm` scale and origin are checked so feet rest on `y = 0`.
- Licences for every shipped avatar, rig, clip and generated motion are recorded and were shown to the user where gated.
- If hands or held objects exist, the viewmodel gate passes on desktop and narrow mobile aspect ratios.
