---
name: physics-and-destruction
description: "Add 2D and 3D game physics with Rapier or Jolt Physics: rigid bodies, collisions, falling objects, ragdolls, vehicles, character controllers, sensors, triggers and destruction. Use when a user asks to make things fall, bounce, stack or break, drive a car, walk on slopes and stairs, detect a goal or pickup zone, fracture a prop into debris, choose a physics engine, or fix bullets passing through walls, jitter, objects tunneling or WASM physics that fails to load."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.1"
  repos: dimforge/rapier, jrouwe/JoltPhysics, majidmanzarpour/threejs-game-skills
---

# Physics & Destruction

Add rigid-body simulation with Rapier or Jolt. Three.js is a renderer, not a physics engine: run physics in its own system (`src/systems/PhysicsWorld.ts`). Done means the simulation is stable at any frame rate, restarts cleanly and costs stay flat.

## Always-on rules

- **Clamped fixed timestep:** accumulate `Math.min(deltaSeconds, 0.1)` and step at `1 / 60`.
- **One transform authority:** sync render meshes from rigid bodies in one place after stepping. Gameplay code never moves a dynamic mesh directly.
- **Proxy colliders only:** never build triangle-mesh colliders from high-poly GLBs or tree canopies. Trimesh is for simplified static level geometry.
- Rapier sensors fire **zero** events without `.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)`.
- On reset, remove every body and collider and free WASM pointers (`Jolt.destroy(obj)`).
- Cap active debris at 30–60 bodies and fade out sleeping chunks.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Choose a physics engine, or decide whether one is needed | Authored arcade feel: custom math. Browser 2D/3D: Rapier (default). Large worlds, vehicles, ragdolls or Godot 4: Jolt. | `references/engine-selection.md` |
| Rigid bodies, collisions, falling or stacked objects | Step a fixed-timestep world and sync meshes once. | `references/rapier-and-jolt-recipes.md`; `references/simulation-rules.md` |
| Walking character on floors, slopes and steps | Kinematic position-based body, capsule and `createCharacterController`, not a rolling dynamic capsule. | `references/rapier-and-jolt-recipes.md` |
| Vehicles, ragdolls or large worlds | Use Jolt; destroy every temporary WASM wrapper. | `references/engine-selection.md`; `references/rapier-and-jolt-recipes.md` |
| Fast bullets, pinballs or cars pass through walls (CCD) | Enable CCD only on those bodies. | `references/simulation-rules.md` |
| Sensors and triggers: goals, pickups, zones | Make a sensor collider and enable collision events. | `references/rapier-and-jolt-recipes.md` |
| Destruction, fracture, debris or crashes | Swap one intact body for 4–12 pre-authored chunks with proxy colliders and emit `impact` for VFX and audio. | `references/destruction.md` |
| Multithreaded Jolt WASM, or `SharedArrayBuffer` is missing | Serve `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. | `references/rapier-and-jolt-recipes.md` |

## Start here

```bash
pnpm add @dimforge/rapier3d-compat   # default, 3D
pnpm add @dimforge/rapier2d-compat   # default, 2D
pnpm add jolt-physics                # vehicles, ragdolls, large worlds
```

Install only the one the game needs.

## Hand-offs

- Break and impact effects are in `vfx-and-particles`; crash sounds are in `audio-and-music`.
- Ragdoll rigs and character animation are in `characters-and-animation`.
- Enemy steering and navigation are in `game-ai-yuka`.
- Simple 2D arcade overlaps may only need `engine-2d-phaser`.

## Done when

- A backgrounded tab resumes without a spiral of death or objects exploding.
- Fast bodies do not tunnel and every sensor fires its event.
- Restarting a level leaves no bodies, colliders or WASM allocations behind.
- Debris stays capped and frame time stays flat during the largest crash.
