# pixelfx: Ready-Made Pixel-Art Effects

Use when: a pixel-art or retro game needs finished effects in Three.js, or spritesheets for Phaser, Godot or Bevy.

[patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) (MIT) has 244 finished pixel-art effects: slashes, explosions, magic, weather. Use it for pixel or retro games. Skip it for realistic ones, where `three.quarks` fits better.

Tested with pixelfx 0.3.1 at commit `5294518c` and `three@0.187.0`.

**Do not install `pixelfx` by name.** It is not on the npm registry, so that name could be claimed by anyone. Install the reviewed commit:

```bash
pnpm add "https://codeload.github.com/patch-gg/pixelfx/tar.gz/5294518ce7c72e48b6100a744596e0acf57f2826"
```

- Keep its `LICENSE` and `NOTICE` with the game's credits.
- **Do not ship the Patch Pixel font** that comes with it; it is not open source. The effects do not need it.
- Its README suggests publishing with `pch publish`. Ignore that. Publishing needs the user's approval and uses `package-and-ship`.

## In Three.js

`src/pixelfx.d.ts`:

```ts
declare module "pixelfx" {
  export interface Frame { w: number; h: number }
  export interface Fx { update(dt: number): void; draw(frame: Frame, layer?: "back" | "front"): void; done(): boolean }
  export function createFrame(w: number, h: number): Frame;
  export function clearFrame(frame: Frame): Frame;
  export function createFx(effect: unknown, options?: { x?: number; y?: number; flip?: boolean; angle?: number; seed?: number; palette?: string[] }): Fx;
  export function composite(frame: Frame, out: Uint8ClampedArray, background?: number | null): void;
}
declare module "pixelfx/fx/*";
```

`src/pixel-burst.ts`:

```ts
import * as THREE from "three";
import { clearFrame, composite, createFrame, createFx } from "pixelfx";

/** Plays one pixelfx effect on a camera-facing sprite. `effect` is a module such as "pixelfx/fx/spawn/poof". */
export function createPixelBurst(effect: unknown, size = { w: 136, h: 104 }, metresPerPixel = 0.03) {
  const frame = createFrame(size.w, size.h);
  const image = new ImageData(size.w, size.h);
  const canvas = document.createElement("canvas");
  canvas.width = size.w;
  canvas.height = size.h;
  const context = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;

  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(size.w * metresPerPixel, size.h * metresPerPixel, 1);
  sprite.center.set(0.5, 0.1);
  const fx = createFx(effect, { x: size.w / 2, y: size.h * 0.9, seed: 1 });

  return {
    sprite,
    /** Returns false once the effect has finished, so the caller can remove and dispose it. */
    update(dt: number): boolean {
      fx.update(dt);
      clearFrame(frame);
      fx.draw(frame, "back");
      fx.draw(frame, "front");
      composite(frame, image.data);
      context.putImageData(image, 0, 0);
      texture.needsUpdate = true;
      return !fx.done();
    },
    dispose() {
      texture.dispose();
      sprite.material.dispose();
    },
  };
}
```

- `done()` is a function. `if (effect.done)` is always true and removes the effect at once.
- Keep nearest-neighbour filtering, or the pixels blur.
- Reuse a few sprites for frequent effects instead of making new ones for every hit.

## As Spritesheets for Phaser, Godot or Bevy

From a checkout of the reviewed commit, outside the game folder:

```bash
node tools/render.mjs <effect-id> --sheet --out /path/to/my-game/public/assets/fx
```

Load the sheet as a normal animation. This needs no pixelfx code in the finished game.
