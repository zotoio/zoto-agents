---
name: vfx-and-particles
description: Build real-time fire, smoke, explosions, muzzle flashes, magic trails, and impact VFX for Three.js games using three.quarks (v0.18+ WebGL and WebGPU BatchedRenderer), ready-made pixel-art effects from pixelfx, and layered anticipation-impact-aftermath VFX architecture. Covers BatchedRenderer lifecycle, WebGPU QuarksCompositor, soft particles, mobile budgets, hitstop and camera trauma synchronization, and HDR bloom NaN guards. Use for combat, explosion, ability, weather, or impact VFX.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.1.0"
  repos: Alchemist0823/three.quarks, patch-gg/pixelfx, majidmanzarpour/threejs-game-skills
---

# VFX & Particles: `three.quarks` + Layered Impact Architecture

Use **`three.quarks`** (`@^0.18.0`, MIT) for batched real-time particle systems (fire, smoke, sparks, explosions, ribbons, mesh debris) on both **WebGLRenderer** (`three.quarks`) and **WebGPURenderer** (`three.quarks/webgpu`).

```bash
pnpm add three.quarks
```

## 1. Core `three.quarks` Pattern

Create **one** `BatchedRenderer` per scene, attach every `ParticleSystem` to it, and call `batchRenderer.update(delta)` once per frame before rendering:

```ts
import * as THREE from "three";
import {
  BatchedRenderer,
  ParticleSystem,
  ConstantValue,
  IntervalValue,
  ConstantColor,
  ColorOverLife,
  ColorRange,
  SizeOverLife,
  PiecewiseBezier,
  Bezier,
  SphereEmitter,
  RenderMode,
} from "three.quarks";

const batchRenderer = new BatchedRenderer();
scene.add(batchRenderer);

// One-shot explosion burst
export function spawnExplosion(origin: THREE.Vector3, spriteTex: THREE.Texture) {
  const burst = new ParticleSystem({
    duration: 1.2,
    looping: false,
    autoDestroy: true,
    startLife: new IntervalValue(0.35, 0.9),
    startSpeed: new IntervalValue(3, 11),
    startSize: new IntervalValue(0.4, 1.3),
    startColor: new ConstantColor(new THREE.Vector4(1, 0.72, 0.25, 1)),
    maxParticle: 80,
    emissionOverTime: new ConstantValue(0),
    emissionBursts: [{ time: 0, count: new ConstantValue(45), cycle: 1, interval: 0.01, probability: 1 }],
    shape: new SphereEmitter({ radius: 0.35, thickness: 1 }),
    material: new THREE.MeshBasicMaterial({
      map: spriteTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    renderMode: RenderMode.BillBoard,
    behaviors: [
      new ColorOverLife(new ColorRange(new THREE.Vector4(1, 0.85, 0.35, 1), new THREE.Vector4(0.8, 0.15, 0.05, 0))),
      new SizeOverLife(new PiecewiseBezier([[new Bezier(1, 1.4, 0.6, 0.05), 0]])),
    ],
  });
  burst.emitter.position.copy(origin);
  scene.add(burst.emitter);
  batchRenderer.addSystem(burst);
  return burst;
}
```

## 2. WebGPU (`three.quarks/webgpu`)

When using `WebGPURenderer` (`three/webgpu`), swap the import to `three.quarks/webgpu`:
- `new BatchedRenderer({ target: "auto" })` selects desktop or mobile tile-GPU optimizations automatically.
- Soft particles read framebuffer depth automatically on desktop (`softParticles: false` by default on mobile to avoid depth resolves).
- Use `QuarksCompositor(renderer, batchRenderer)` if you need display-space blending identical to WebGL.

## 3. Layered VFX Craft (Not Single-Sprite Puffs)

A convincing impact or explosion combines **three beats** driven by typed gameplay events (`cast`, `impact`, `destroy`):

1. **Anticipation (80–250 ms):** Telegraph ring, charging core shrink, pitch rise, bright rim outline so the player can react.
2. **Impact (1–4 frames):**
   - Bright additive core flash + shockwave ring mesh
   - Fast directional sparks (`RenderMode.StretchedBillBoard`)
   - Brief **hitstop** (30–60 ms freeze or time-dilation) + damped camera trauma shake
   - Transient `PointLight` flash (pooled, never `new PointLight()` per hit!)
3. **Aftermath (0.4–2.5 s):** Rising alpha-blended dark smoke (`NormalBlending`, `depthWrite: false`), glowing embers, scorch decal that fades cleanly.

## 4. Performance, Readability & Disposal Traps

- **Never allocate textures per burst:** Generate 1–3 reusable soft radial/smoke/spark procedural canvas textures at startup (`colorSpace = THREE.SRGBColorSpace`).
- **Keep player VFX calmer than enemy threats:** Player attacks should never blind the player to incoming enemy telegraphs.
- **Guard HDR bloom against `NaN`:** Never pass zero-length vectors into `normalize()` or negative bases into `pow()` in custom particle shaders.
- **Dispose on scene reset:** Call `batchRenderer.deleteSystem(sys)` and dispose pooled textures/geometries when tearing down a level.

## 5. Pixel-Art Effects: pixelfx

[patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) (MIT) has 244 finished pixel-art effects: slashes, explosions, magic, weather. Use it for pixel or retro games. Skip it for realistic ones, where `three.quarks` fits better. Read `references/pixelfx.md` for a three.js recipe, spritesheet export for Phaser and Godot, and why it must be installed by commit rather than by name.

Read `references/three-quarks-recipes.md` for fire + smoke + trail recipes, JSON effect loading, and procedural particle texture generation.
