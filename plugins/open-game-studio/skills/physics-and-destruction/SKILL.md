---
name: physics-and-destruction
description: Implement real 2D and 3D game physics, crashes, vehicles, character controllers, sensors, and destruction with Rapier (@dimforge/rapier3d-compat, @dimforge/rapier2d-compat) and Jolt Physics (jolt-physics WASM, C++, or Godot 4 built-in). Covers engine selection, clamped fixed-timestep accumulators, continuous collision detection (CCD), sensor ActiveEvents, proxy colliders, fracture/debris swaps, and multithreaded WASM COOP/COEP headers. Use whenever a game needs rigid-body simulation, realistic collisions, or destruction.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.1.0"
  repos: dimforge/rapier, jrouwe/JoltPhysics, majidmanzarpour/threejs-game-skills
---

# Physics & Destruction: Rapier + Jolt Physics

Three.js is a renderer, not a physics engine. Run physics in its own fixed-timestep system (`src/systems/PhysicsWorld.ts`) and synchronize render meshes from rigid-body transforms in one place after stepping.

## 1. Engine Selection Ladder

1. **Custom arcade math** — lane dodgers, deterministic rails, simple pickup overlaps where authored feel matters more than simulation.
2. **Rapier (default for browser 2D & 3D)** — `@dimforge/rapier3d-compat` (`@^0.21.0`, Apache-2.0) or `@dimforge/rapier2d-compat` (`@^0.21.0`). Zero Vite WASM-plugin friction because `-compat` inlines its WASM binary. Best for platformers, character controllers, puzzles, mini golf, rigid-body stacks, sensors, CCD projectiles, and destructible props.
3. **Jolt Physics (large worlds, vehicles, ragdolls, Godot 4)** — `jolt-physics` (`@^1.1.2`, MIT) in browser WASM (`jolt-physics/wasm-compat` for zero-config bundling, `jolt-physics/wasm` with `?url` `locateFile` for smaller initial JS, or `jolt-physics/wasm-compat-multithread` when serving COOP/COEP headers), C++ native, or built directly into Godot 4 (`physics/3d/physics_engine="Jolt Physics"`).

Install via `pnpm`:

```bash
pnpm add @dimforge/rapier3d-compat
# or 2D:
pnpm add @dimforge/rapier2d-compat
# or Jolt WASM:
pnpm add jolt-physics
```

## 2. Core Simulation Rules

- **Clamped fixed timestep:** Always accumulate `Math.min(deltaSeconds, 0.1)` and step at `fixedDt = 1 / 60`. Without clamping, tab switches cause a spiral of death.
- **Single transform authority:** Dynamic bodies write `mesh.position` and `mesh.quaternion` in one sync pass. Never mutate a dynamic mesh directly in gameplay code.
- **Proxy colliders only:** Never generate triangle-mesh colliders from high-poly imported GLBs or `EZ-Tree` canopies. Use boxes, spheres, capsules, compound shapes, or convex hulls; reserve trimesh colliders strictly for simplified static terrain/levels.
- **Sensors require active events (Rapier):** A sensor collider fires **zero** events until `.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)` is set.
- **Fast projectiles need CCD:** Enable `.setCcdEnabled(true)` (Rapier) or `EMotionQuality_LinearCast` (Jolt) selectively on bullets, pinballs, and high-speed vehicles to stop tunneling without paying CCD cost on every crate.
- **Clean restart disposal:** Free or remove every body, collider, and WASM pointer (especially Jolt's `Jolt.destroy(obj)`!) on level reset to prevent native WASM memory leaks.

## 3. Destructible Props & Crash Pattern

For satisfying crashes and explosions without frame drops:
1. Represent the intact prop as a single rigid body with a simple box/convex collider and a damage threshold (or impact impulse threshold `impulse > breakImpulse`).
2. On break: remove the intact body/mesh, spawn 4–12 pre-authored chunk meshes with lightweight box/convex dynamic bodies inheriting the parent's velocity plus radial outward impulse + angular spin, and emit a typed `impact` event for `vfx-and-particles` (`three.quarks` dust/fire/sparks) and `audio-and-music` (`Tone.js` crash synth).
3. Cap active debris bodies (ring buffer / pool of 30–60 max) and fade/remove sleeping chunks after 3–6 seconds so physics cost stays flat.

Read `references/rapier-and-jolt-recipes.md` for complete copy-ready Rapier 3D, Rapier EventQueue, and Jolt WASM initialization code.
