# Mesh2Motion & `three-vrm` Pipelines

Use when: rigging or retargeting a 3D GLB with Mesh2Motion, or loading a VRM anime/stylized avatar.

Verified against `three@0.188.0` and `@pixiv/three-vrm@3.7.0`.

**Mesh2Motion** (MIT platform + **CC0** skeletons & 170+ animations for human, quadruped, bird, dragon, shark, spider, etc.) rigs and retargets GLBs. **`@pixiv/three-vrm`** (`@^3.7.0`, MIT) runs VRM avatars with spring-bone hair/clothing physics, facial expressions, and eye `lookAt`.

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

## VRM Runtime Features (`@pixiv/three-vrm`)

```ts
// Inside frame loop:
vrm.update(dt); // updates spring bones (hair/clothes), constraints, lookAt, expressions

// Blink / facial reaction
vrm.expressionManager?.setValue("happy", 0.8);
vrm.expressionManager?.setValue("blink", blinkWeight);

// Attach a weapon to right hand normalized bone
const hand = vrm.humanoid.getNormalizedBoneNode("rightHand");
if (hand) {
  swordMesh.position.set(0, -0.05, 0.04);
  hand.add(swordMesh);
}
```

## Licensing & Safety Notes
- **Mesh2Motion assets** (models, rigs, 170+ animations) are **CC0-1.0** (free for commercial games without attribution requirement); the editor code is **MIT**.
- **VRM avatars** carry per-model VRM license metadata (`vrm.meta`) — inspect and honor each avatar's commercial/redistribution rights before shipping third-party `.vrm` files.
- Always validate loaded `.glb`/`.vrm` scale and origin (`Box3().setFromObject(root)`) so feet rest cleanly on `y = 0`.
