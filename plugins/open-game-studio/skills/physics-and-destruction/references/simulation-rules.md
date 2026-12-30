# Core Simulation Rules

Use when: wiring the physics loop, fixing tunneling or jitter, adding sensors, or cleaning up on restart.

Run physics in its own fixed-timestep system (`src/systems/PhysicsWorld.ts`) and synchronize render meshes from rigid-body transforms in one place after stepping.

- **Clamped fixed timestep:** Always accumulate `Math.min(deltaSeconds, 0.1)` and step at `fixedDt = 1 / 60`. Without clamping, tab switches cause a spiral of death.
- **Single transform authority:** Dynamic bodies write `mesh.position` and `mesh.quaternion` in one sync pass. Never mutate a dynamic mesh directly in gameplay code.
- **Proxy colliders only:** Never generate triangle-mesh colliders from high-poly imported GLBs or `EZ-Tree` canopies. Use boxes, spheres, capsules, compound shapes, or convex hulls; reserve trimesh colliders strictly for simplified static terrain/levels.
- **Sensors require active events (Rapier):** A sensor collider fires **zero** events until `.setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)` is set.
- **Fast projectiles need CCD:** Enable `.setCcdEnabled(true)` (Rapier) or `EMotionQuality_LinearCast` (Jolt) selectively on bullets, pinballs, and high-speed vehicles to stop tunneling without paying CCD cost on every crate.
- **Clean restart disposal:** Free or remove every body, collider, and WASM pointer (especially Jolt's `Jolt.destroy(obj)`!) on level reset to prevent native WASM memory leaks.
