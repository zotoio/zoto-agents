# `three.quarks` Procedural Textures, Presets & Budgets

Use when: you need a procedural soft particle texture, a visual-editor JSON preset, or particle budgets. For fire, sparks, explosions and trails, see `batched-renderer.md` and `impact-layering.md`.

Verified against `three.quarks@0.18.0`.

## Procedural Soft Particle Texture (Zero External Asset Needed)

Create reusable radial glow / smoke textures once at startup:

```ts
import * as THREE from "three";

export function makeSoftDiscTexture(size = 128): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.75)");
  grad.addColorStop(0.75, "rgba(255,255,255,0.18)");
  grad.addColorStop(1.0, "rgba(255,255,255,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
```

## Loading Visual-Editor Presets (`quarks.art/create`)

Effects authored in the `three.quarks` visual editor export as JSON and load via `QuarksLoader`:

```ts
import { BatchedRenderer, QuarksLoader } from "three.quarks";

const loader = new QuarksLoader();
loader.load("assets/vfx/fireball.json", (obj) => {
  obj.traverse((child: unknown) => {
    const emitter = child as { type?: string; system?: Parameters<BatchedRenderer["addSystem"]>[0] };
    if (emitter.type === "ParticleEmitter" && emitter.system) {
      batchRenderer.addSystem(emitter.system);
    }
  });
  scene.add(obj);
});
```

## Budget Targets

| Target | Active Particles | Particle Draw Calls (via `BatchedRenderer`) | Pooled Dynamic Lights |
| --- | --- | --- | --- |
| Desktop browser | `<= 2,000` | `<= 8` | `<= 4` |
| Mobile browser | `<= 500` | `<= 4` | `<= 1` |

Always verify multi-phase VFX with an unpaused motion capture sequence (anticipation → impact → aftermath) rather than a single still screenshot.
