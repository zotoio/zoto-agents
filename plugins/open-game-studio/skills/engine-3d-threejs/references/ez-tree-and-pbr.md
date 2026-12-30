# EZ-Tree Foliage, PBR Lighting & Shader Recipes

Use when: adding procedural trees or forests, or setting up PBR lighting and HDR post-processing.

Verified against `three@0.188.0` and `@dgreenheck/ez-tree@1.1.0`.

## `@dgreenheck/ez-tree` Recipes

### Quick Start

```ts
import { Tree } from "@dgreenheck/ez-tree";

const tree = new Tree();
tree.loadPreset("Ash Medium");
tree.options.seed = 42;
tree.generateLODs(); // automatic THREE.LOD switching at 100 and 250 units
scene.add(tree);

// In animation loop:
tree.update(elapsedSeconds); // wind sway shared across all LOD levels
```

For large forests (50+ trees), call `tree.createGeometry(detail)` once per tree archetype to get raw `{ branches, leaves }` `BufferGeometry` pairs and render them with `THREE.InstancedMesh` to keep draw calls low.

EZ-Tree changes built-in materials with `onBeforeCompile`, so use it with `WebGLRenderer`. For sky, water, grass, terrain, reflections and post-processing, load `worlds-and-atmosphere`.

### Single Hero Tree with LODs and Wind

```ts
import * as THREE from "three";
import { Tree } from "@dgreenheck/ez-tree";

export function createHeroTree(seed: number, preset = "Oak Medium"): Tree {
  const tree = new Tree();
  tree.loadPreset(preset);
  tree.options.seed = seed;
  tree.generateLODs([
    { distance: 0, detail: {} },
    {
      distance: 60,
      hysteresis: 0.05,
      detail: {
        sectionStride: 2,
        segmentFactor: 0.75,
        leafStride: 2,
        leafScale: 1.35,
        billboard: "single",
      },
    },
    {
      distance: 150,
      hysteresis: 0.05,
      detail: {
        sectionStride: 4,
        segmentFactor: 0.5,
        leafStride: 4,
        leafScale: 1.8,
        billboard: "single",
      },
    },
  ]);
  tree.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return tree;
}
```

### Forest Instancing (Keep Draw Calls Under Budget)

Use `tree.createGeometry(detail)` to extract `{ branches, leaves }` geometries from 2–3 seeded variants, then scatter with `THREE.InstancedMesh` (one pair per variant) instead of adding 100 separate `Tree` objects:

- Add a simple cylinder physics collider (`Rapier` or `Jolt`) matching only the trunk radius/height — never collide against branch/leaf geometry!
- Remember: calling `tree.generate()` after `tree.generateLODs()` tears down the LOD group and restores a single full-detail mesh pair.

## PBR Lighting & Environment Setup

A reliable 3-part lighting rig that avoids flat grey or pitch-black metals:

```ts
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

export function setupLighting(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.65;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x3b332b, 0.75);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
  sun.position.set(22, 34, 18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 110;
  const span = 28;
  sun.shadow.camera.left = -span;
  sun.shadow.camera.right = span;
  sun.shadow.camera.top = span;
  sun.shadow.camera.bottom = -span;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);

  return { sun, hemi, envTex };
}
```

## HDR & Post-Processing Safety

- Guard custom fragment shaders against `NaN`/`Inf` (`max(x, 0.0)`, avoid `normalize(vec3(0.0))`, clamp specular powers) — a single `NaN` pixel propagates across an HDR bloom pyramid and turns the whole screen black.
- Use selective bloom with a luminance threshold `> 1.0` and emissive intensities (`emissiveIntensity: 1.8–3.0`) on glowing accents only, keeping base surfaces under `1.0` so UI and terrain stay crisp.
- Aim for `< 120` draw calls on desktop (`< 60` mobile), `< 300k` visible triangles desktop (`< 100k` mobile), and `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))`. The upper limits for scenes with grass or water are in the `worlds-and-atmosphere` skill.
