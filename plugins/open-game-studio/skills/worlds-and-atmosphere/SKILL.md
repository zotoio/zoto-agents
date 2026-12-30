---
name: worlds-and-atmosphere
description: "Light a finished grey-box Three.js game and turn it into a place with sky and haze (three-geospatial), bloom and tone mapping (postprocessing), real reflections, oceans (Ultra Water), grass (WeedsJS) and large terrain (ProceduralTerrains). Use when a user asks for lighting, sunset or time of day, sky, fog, clouds, water, sea or pond, grass, plants, terrain, islands, biomes, wet or metal surfaces or post-processing in a 3D browser game, or when colours look washed out or two of these libraries clash."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.1"
  repos: IanCadle/Ultra-Water, maxliebscher/WeedsJS, ZyFou/ProceduralTerrains, takram-design-engineering/three-geospatial, pmndrs/postprocessing
---

# Worlds & Atmosphere

Light first, then build the world: stages 5 and 6 of the eight stages in `game-director`. Done means the mood is approved by the user, the player, danger and way forward still read at a glance, and the frame budget holds on the target hardware.

## Always-on rules

- **Start only on a finished grey-box game:** the user has said the grey version is fun and feels right.
- Light the grey boxes first, with textures off. **Stop and show the user before building the world.**
- Keep the collision sizes from the rules when real shapes replace boxes.
- Add **one** of water, grass or terrain, whichever the game is about; a second only if frame time allows.
- Check version and renderer compatibility before installing: the newest three.js is too new for some of these libraries, and some cannot be combined.
- Danger and reward stay the strongest contrast; grass, fog and effects never hide what the player must see.
- Never install `weedsjs` by name: it is not on npm. Use the reviewed commit in the grass reference.
- Measure on real GPU hardware; frame times from a software renderer mean nothing.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Light a grey-box level, set the mood or colour plan | One low sun, sky-coloured horizon fog, squint test, bloom only on glowing things. | `references/lighting.md` |
| Pick libraries, three.js version or renderer (`postprocessing`, three-geospatial, WeedsJS, ProceduralTerrains, Ultra Water) | Check the matrix and do-not-combine list, run the stack check, scaffold with the version it prints. | `references/compatibility-and-budgets.md`; run `node ../game-director/scripts/check_stack.mjs weedsjs postprocessing` |
| Bloom, anti-aliasing, vignette or tone mapping | Use `postprocessing` (WebGL) with tone mapping once, in the last effect. | `references/sky-and-post.md` |
| Realistic sky, haze, clouds or time of day | Use `@takram/three-atmosphere`; self-host its files. Skip it for stylised looks. | `references/sky-and-post.md` |
| Metal, wet ground or mirrors look flat or black | Bake the scene into an environment map once per level; true mirrors on one flat surface only. | `references/sky-and-post.md` |
| Dense grass, crops or plants | Use WeedsJS from the reviewed commit; keep paths bare. | `references/water-grass-terrain.md` |
| Huge or endless land, islands, small planets | Use ProceduralTerrains (`three@0.185` only). Skip it for flat arenas. | `references/water-grass-terrain.md` |
| A sea the game is about, or just a pond | Sea: Ultra Water, alone, with its own image step. Pond: one flat plane with baked reflections. | `references/water-grass-terrain.md` |
| Too slow, or setting desktop and phone targets | Apply the frame budgets; let adaptive quality lower the fps target before visuals. | `references/compatibility-and-budgets.md`; `../game-director/references/adaptive-quality.md` |

## Start here

```bash
node <game-director-dir>/scripts/check_stack.mjs weedsjs postprocessing   # use the ids you picked
node <engine-3d-threejs-dir>/scripts/scaffold_game.mjs ./my-game --greybox --three 0.187   # the version it printed
```

## Hand-offs

- The grey box and fun check come from `greybox-and-feel`.
- Trees, PBR materials and the three.js scaffold are in `engine-3d-threejs`.
- Particles and impact effects are in `vfx-and-particles`.
- Frame-rate measurement and release checks are in `package-and-ship`.

## Done when

- The user saw and approved the lighting before the world was built.
- A 160-pixel-wide screenshot still shows the player, the danger and the way forward.
- Frame budgets hold on desktop and phone, measured on real hardware with `../package-and-ship/scripts/playtest_rounds.mjs`.
- Exactly one final image step runs, so tone mapping is applied once.
- Required licence and notice files for copied code are in the game.
