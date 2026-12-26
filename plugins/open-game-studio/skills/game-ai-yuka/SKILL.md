---
name: game-ai-yuka
description: "Build autonomous game enemies, NPCs, guards, and companions with Yuka (yuka@0.7.8): steering behaviors (Seek, Arrive, Pursuit, Evade, ObstacleAvoidance, Separation, FollowPath, Wander), line-of-sight Vision, short-term MemorySystem, NavMesh pathfinding, and finite StateMachines/GoalEvaluators synced to Three.js or Phaser entities. Includes TypeScript typing shim and maintenance-status guidance. Use for enemy AI, chasing, stealth sightlines, flocking, or navigation."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.1.0"
  repos: Mugen87/yuka, Donchitos/Claude-Code-Game-Studios
---

# Autonomous Game AI: Yuka

Use **`yuka`** (`@^0.7.8`, MIT, zero runtime dependencies) to give enemies real spatial intelligence — seeing the player, remembering last-known positions, navigating around cover, flanking, and switching cleanly between patrol, investigate, chase, and attack states.

```bash
pnpm add yuka
```

> **Maintenance & TypeScript note (from security review):** `yuka@0.7.8` has zero runtime dependencies and zero known CVEs, and its pure-ESM math/AI algorithms remain solid — however upstream has had no release since September 2022 (last commit January 2023) and ships **no bundled `.d.ts` declarations**. In TypeScript projects add a local `src/types/yuka.d.ts` declaration file (or `@types/yuka` if compatible) rather than disabling `strict` mode.

## 1. Core Loop Integration (`EntityManager` + Three.js Sync)

Keep AI in `src/systems/AiSystem.ts` updated inside your fixed-timestep loop (`entityManager.update(fixedDt)`), never inside a separate `requestAnimationFrame`:

```ts
import * as THREE from "three";
import * as YUKA from "yuka";

const entityManager = new YUKA.EntityManager();

function syncThree(entity: YUKA.GameEntity, renderComponent: THREE.Object3D) {
  renderComponent.matrix.copy(entity.worldMatrix as unknown as THREE.Matrix4);
}

export function createChaser(mesh: THREE.Object3D, start: THREE.Vector3) {
  mesh.matrixAutoUpdate = false; // Yuka drives worldMatrix directly
  const vehicle = new YUKA.Vehicle();
  vehicle.position.set(start.x, start.y, start.z);
  vehicle.maxSpeed = 5.5;
  vehicle.maxForce = 12;
  vehicle.boundingRadius = 0.6;
  vehicle.setRenderComponent(mesh, syncThree);

  entityManager.add(vehicle);
  return vehicle;
}
```

## 2. Enemies That See, Remember & Chase

Combine `YUKA.Vision` + `YUKA.MemorySystem` + `YUKA.StateMachine` so enemies feel fair and readable instead of omniscient:

1. **Vision:** Configure `vision.fieldOfView = Math.PI * 0.55` and `vision.range = 18`, plus obstacles via `vision.addObstacle(wallEntity)` so walls genuinely block line of sight.
2. **Memory (`MemorySystem`):** Set `memorySpan = 6` seconds. When the player breaks line of sight behind cover, the guard moves to `memoryRecord.lastSensedPosition` (`InvestigateState`) before returning to patrol — creating tense stealth and kite gameplay.
3. **Steering stack with weights:**
   - `FollowPathBehavior` (weight `1.0`) for patrol / NavMesh route
   - `PursuitBehavior` or `SeekBehavior` (weight `1.2`) during chase
   - `ObstacleAvoidanceBehavior` (weight `2.5`) so enemies do not snag on pillars
   - `SeparationBehavior` (weight `1.5`, with `vehicle.updateNeighborhood = true`) so crowds do not collapse into one overlapping blob!
4. **Telegraphed attacks:** Never deal damage on frame 1 of entering attack range. Transition `Chase → Windup (0.35–0.6s visual+audio tell) → Strike → Recovery`.

## 3. NavMesh Pathfinding

Export a low-poly walkable floor mesh as GLB from Blender (or build `YUKA.Polygon` regions directly in code), load it with `new YUKA.NavMeshLoader().load("assets/nav/arena-navmesh.glb")`, and query `navMesh.findPath(from, to)` at most 2–4 times per second per agent (staggered across frames) rather than every tick.

Read `references/yuka-patterns.md` for a complete Patrol → Alert → Chase → Attack FSM and minimal TypeScript `yuka.d.ts` declarations.
