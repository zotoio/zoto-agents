---
name: vfx-and-particles
description: "Build real-time fire, smoke, explosions, muzzle flashes, magic trails and impact VFX for browser games with three.quarks (WebGL and WebGPU) and ready-made pixelfx pixel-art effects, layered as anticipation, impact and aftermath. Use when a user asks for particles, sparks, debris, hit effects, hitstop, screen shake, sword slashes, weather, retro effects or effect spritesheets, or when combat feels weak, particles cost too many draw calls, or HDR bloom flickers or turns black."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.1"
  repos: Alchemist0823/three.quarks, patch-gg/pixelfx, majidmanzarpour/threejs-game-skills
---

# VFX & Particles

Add readable, cheap particle and impact effects driven by typed gameplay events (`cast`, `impact`, `destroy`). Done means each effect reads in motion, stays inside the particle budget and is disposed with its level. `three.quarks` (`^0.18.0`, MIT) covers realistic batched particles; pixelfx covers pixel and retro games.

## Always-on rules

- **Never install `pixelfx` by name.** It is not on npm, so anyone could claim the name. Install only the reviewed commit in `references/pixelfx.md`.
- One `BatchedRenderer` per scene; update it once per frame before rendering.
- Never allocate textures or a `new PointLight()` per burst or hit. Reuse and pool them.
- Player VFX stay calmer than enemy threats and never hide an incoming telegraph.
- In custom particle shaders, never `normalize()` a zero-length vector or `pow()` a negative base: the `NaN` spreads through HDR bloom.
- On level teardown, delete particle systems and dispose pooled textures and geometries.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Fire, smoke, sparks, explosions, ribbons or mesh debris in Three.js | `pnpm add three.quarks`; attach every `ParticleSystem` to the scene's one `BatchedRenderer`. | `references/batched-renderer.md` |
| The game uses `WebGPURenderer` | Import from `three.quarks/webgpu`; use `QuarksCompositor` if blending must match WebGL. | `references/webgpu.md` |
| A combat hit, ability or destruction needs to feel strong | Layer anticipation, impact (flash, sparks, hitstop, camera trauma) and aftermath. | `references/impact-layering.md` |
| Need a soft sprite texture, or load an effect from the visual editor | Generate a few canvas textures at startup; load editor JSON with `QuarksLoader`. | `references/three-quarks-recipes.md` |
| Too many particles, draw calls or lights, or a mobile target | Check the desktop and mobile budgets and trim to fit. | `references/three-quarks-recipes.md`; `../game-director/references/adaptive-quality.md` |
| Pixel-art or retro game effects (slashes, explosions, magic, weather) | Use pixelfx on a sprite in Three.js, installed by commit. Skip it for realistic looks. | `references/pixelfx.md` |
| Effects as spritesheets for Phaser, Godot or Bevy | Render sheets from a checkout of the reviewed commit, outside the game folder. | `references/pixelfx.md` |

## Start here

```bash
pnpm add three.quarks
# pixel-art games only: the reviewed commit, never the bare name
pnpm add "https://codeload.github.com/patch-gg/pixelfx/tar.gz/5294518ce7c72e48b6100a744596e0acf57f2826"
```

Ignore the pixelfx README's `pch publish`; any publishing needs the user's approval and goes through `package-and-ship`.

## Hand-offs

- Impact and break events come from gameplay and `physics-and-destruction`.
- Matching sound for each beat is in `audio-and-music`.
- Overall hit feel and controls tuning are in `greybox-and-feel`.
- Bloom and tone mapping setup is in `worlds-and-atmosphere`.

## Done when

- An unpaused motion capture shows anticipation → impact → aftermath; a single still is not proof.
- Active particles, particle draw calls and pooled lights are within the desktop and mobile budgets.
- A level restart leaves no particle systems, textures or lights behind.
- If pixelfx ships, it was installed by commit, its `LICENSE` and `NOTICE` are in the credits, and the Patch Pixel font is not shipped.
