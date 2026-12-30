# Sky, Haze, Reflections and Post-Processing

Use when: adding bloom, tone mapping, a physical sky, haze or scene reflections.

Tested with `three@0.187.0`, `postprocessing@6.39.6`, `@takram/three-atmosphere@0.19.1`, `@takram/three-geospatial@0.9.1`.

```bash
pnpm add postprocessing @takram/three-atmosphere @takram/three-geospatial
```

## Bloom, Anti-Aliasing and Tone Mapping

`src/post.ts`:

```ts
import * as THREE from "three";
import { BloomEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect } from "postprocessing";

export function createPipeline(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  // Tone mapping happens once, in the last effect. Leaving it on the renderer too would apply it twice.
  renderer.toneMapping = THREE.NoToneMapping;

  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(
    new EffectPass(
      camera,
      new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1, luminanceSmoothing: 0.1, intensity: 0.8 }),
      new SMAAEffect(),
      new VignetteEffect({ darkness: 0.35 }),
      new ToneMappingEffect({ mode: ToneMappingMode.AGX })
    )
  );
  return {
    render: (dt: number) => composer.render(dt),
    setSize: (width: number, height: number) => composer.setSize(width, height),
    dispose: () => composer.dispose(),
  };
}
```

- Call `render(dt)` instead of `renderer.render`, and `setSize` on resize.
- Tone mapping goes last. If the picture looks washed out or too dark, look for a second tone mapping first.
- Give glowing materials colours above 1, such as `new THREE.Color(6, 4, 1)`. Everything else stays at or below 1.
- On phones, drop bloom before lowering resolution.
- Do not copy the colour lookup files from the library's demo; they have no licence.

## Realistic Sky and Haze

`src/sky.ts`:

```ts
import * as THREE from "three";
import { EffectComposer, EffectPass, RenderPass, SMAAEffect, ToneMappingEffect, ToneMappingMode } from "postprocessing";
import { AerialPerspectiveEffect, PrecomputedTexturesGenerator, SkyLightProbe, SkyMaterial, SunDirectionalLight } from "@takram/three-atmosphere";
import { Ellipsoid, Geodetic, radians } from "@takram/three-geospatial";

/** Physical sky for a small game world that stays at the origin: +Y up, 1 unit = 1 metre. */
export async function createSky(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 10;

  const worldToECEF = new THREE.Matrix4();
  // Not longitude 0: the clouds from the same library show a seam there, straight ahead of the camera.
  Ellipsoid.WGS84.getNorthUpEastFrame(new Geodetic(radians(20), radians(45), 100).toECEF(), worldToECEF);

  const skyMaterial = new SkyMaterial();
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMaterial);
  sky.frustumCulled = false;
  const sun = new SunDirectionalLight({ distance: 60 });
  const ambient = new SkyLightProbe();
  const haze = new AerialPerspectiveEffect(camera);
  scene.add(sky, sun, sun.target, ambient);
  for (const part of [skyMaterial, sun, ambient, haze]) part.worldToECEFMatrix.copy(worldToECEF);

  // Computed on the GPU at start-up, so nothing is fetched from the library's default asset host.
  const generator = new PrecomputedTexturesGenerator(renderer);
  await generator.update();
  const { textures } = generator;
  Object.assign(skyMaterial, textures);
  Object.assign(haze, textures);
  sun.transmittanceTexture = textures.transmittanceTexture;
  ambient.irradianceTexture = textures.irradianceTexture;

  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new EffectPass(camera, haze));
  composer.addPass(new EffectPass(camera, new SMAAEffect(), new ToneMappingEffect({ mode: ToneMappingMode.AGX })));

  /** Elevation 10 to 25 degrees gives the long, readable shadows most games want. */
  function setSun(elevationDeg: number, azimuthDeg: number) {
    const direction = new THREE.Vector3()
      .setFromSphericalCoords(1, radians(90 - elevationDeg), radians(azimuthDeg))
      .transformDirection(worldToECEF);
    for (const part of [skyMaterial, sun, ambient, haze]) part.sunDirection.copy(direction);
    sun.update();
    ambient.update();
  }
  setSun(18, 40);
  return { sun, setSun, render: (dt: number) => composer.render(dt), setSize: (w: number, h: number) => composer.setSize(w, h) };
}
```

- It replaces your own sun, ambient light, fog and background. Do not add others.
- `setSun(18, 40)` puts the sun 18 degrees above the horizon. Change it slowly for a time of day, not every frame on phones.
- The sky is very bright on purpose, so exposure is 10. Self-lit materials need higher values to match.
- Below the ground you see the planet's surface. Make the ground reach the haze, or surround the play area with hills.
- **Self-host files.** The library's default file addresses point at GitHub. The code above computes the sky textures on the GPU and downloads nothing. Stars and clouds need files; copy them into `public/`. The cloud textures are in the `assets/` folder of `@takram/three-clouds`. `stbn.bin` is only in the repository.
- **Clouds** (`@takram/three-clouds`) need a strong desktop GPU. A software renderer draws them blank. Leave them out for phones and laptops without one.
- The library also has React parts. Plain three.js does not need React, though the package manager may warn about it.

## Reflections From Your Own Scene

`src/reflections.ts`:

```ts
import * as THREE from "three";

/** Photographs the scene once from `at` and uses it as what metal and wet surfaces reflect. Call after a level is built. */
export function bakeReflections(renderer: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3, hide: THREE.Object3D[] = []): () => void {
  const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
  const eye = new THREE.CubeCamera(0.1, 500, target);
  eye.position.copy(at);

  const visible = hide.map((object) => object.visible);
  hide.forEach((object) => (object.visible = false));
  eye.update(renderer, scene);
  hide.forEach((object, i) => (object.visible = visible[i]!));

  const pmrem = new THREE.PMREMGenerator(renderer);
  const baked = pmrem.fromCubemap(target.texture);
  pmrem.dispose();
  target.dispose();
  scene.environment = baked.texture;
  return () => {
    if (scene.environment === baked.texture) scene.environment = null;
    baked.dispose();
  };
}
```

- Pass moving things, such as the player and enemies, in `hide`.
- Keep the returned function and call it before baking again, or memory grows with every level.
- With the sky module above, bake once and lower `scene.environmentIntensity` until metal matches its surroundings.
- **Wet ground:** roughness 0.05 to 0.2 in puddles and 0.6 or more elsewhere. The contrast is what reads as wet.
- **Metal:** `metalness: 1`, with roughness between 0.15 and 0.5. Few real things are half metal.
- **Flat mirror or calm pool:** `Reflector` from `three/addons/objects/Reflector.js`. It draws the scene again, so use one, at half resolution.
