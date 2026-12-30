---
name: game-ai-yuka
description: "Build enemy AI, NPC behaviour and companion AI with Yuka in Three.js or Phaser games. Use when the user asks for enemies that chase or patrol, guards, stealth, line of sight, memory of the player, flocking or boids, steering behaviours, pathfinding or NavMesh, a finite state machine, goal-driven bots, or a follower that stays with the player."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.0"
  repos: Mugen87/yuka, Donchitos/Claude-Code-Game-Studios
---

# Autonomous Game AI: Yuka

Use **`yuka`** (`@^0.7.8`, MIT, zero runtime dependencies) to give enemies, guards and companions spatial intelligence: seeing the player, remembering last-known positions, navigating around cover, flanking, and switching cleanly between patrol, investigate, chase and attack. Done means the player can read what an enemy knows and escape it fairly.

```bash
pnpm add yuka
```

## Always-on rules

- Update AI with `entityManager.update(fixedDt)` inside the game's fixed-timestep loop, never in a separate `requestAnimationFrame`.
- Enemies sense before they act (vision plus memory). Never make them omniscient.
- Never deal damage on frame 1 of entering attack range: `Chase → Windup (0.35–0.6s visual+audio tell) → Strike → Recovery`.
- Query `navMesh.findPath` at most 2–4 times per second per agent, staggered across frames, never every tick.
- A wall blocks sight only if its entity implements `lineOfSightTest()`; `addObstacle` alone does nothing.
- In TypeScript add a local `src/types/yuka.d.ts` shim; never turn off `strict`.
- Never pass untrusted network data to Yuka `fromJSON()`.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Add AI to a Three.js or Phaser game | Keep it in `src/systems/AiSystem.ts`; sync meshes or sprites with a render component callback | `references/entity-sync.md` |
| Chase, flee, wander, patrol, avoid walls, flocking, boids, companion follow | Stack weighted steering behaviours; turn on neighbourhood updates for group behaviours | `references/steering.md` |
| Stealth, line of sight, guards that see and remember | `Vision` with blocking obstacles plus `MemorySystem`; investigate the last sensed position | `references/perception.md` |
| Pathfinding around level geometry | Load a low-poly walkable GLB or build polygons; follow the returned path | `references/navmesh.md` |
| State machine or goal-driven decisions | `StateMachine` for patrol, investigate, chase, attack; `Think` with goal evaluators when choices compete | `references/yuka-patterns.md` |
| TypeScript errors, missing types | Copy the declaration shim | `references/typescript.md` |
| Is Yuka maintained, safe or worth adding? | State the status plainly before adding it | `references/maintenance.md` |

## Done when

- A hidden player is not detected through walls, and a lost player is searched for where last seen.
- Attacks show a wind-up the player can see and hear.
- Agents do not overlap into one blob or snag on pillars.
- The TypeScript build passes in `strict` mode and the game has no console errors.
