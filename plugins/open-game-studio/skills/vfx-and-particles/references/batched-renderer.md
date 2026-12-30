# `three.quarks` BatchedRenderer Lifecycle

Use when: adding batched particle systems (fire, smoke, sparks, explosions, ribbons, mesh debris) to a Three.js scene.

Use **`three.quarks`** (`@^0.18.0`, MIT) on both **WebGLRenderer** (`three.quarks`) and **WebGPURenderer** (`three.quarks/webgpu`, see the `webgpu.md` reference).

```bash
pnpm add three.quarks
```

## Core Pattern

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

## Disposal

- **Never allocate textures per burst:** Generate 1–3 reusable soft radial/smoke/spark procedural canvas textures at startup (`colorSpace = THREE.SRGBColorSpace`).
- **Dispose on scene reset:** Call `batchRenderer.deleteSystem(sys)` and dispose pooled textures/geometries when tearing down a level.
