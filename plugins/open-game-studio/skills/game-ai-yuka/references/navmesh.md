# NavMesh Pathfinding

Use when: agents must find a route around level geometry.

1. Export a low-poly walkable floor mesh as GLB from Blender, or build `YUKA.Polygon` regions directly in code.
2. Load it once with `new YUKA.NavMeshLoader().load("assets/nav/arena-navmesh.glb")`.
3. Query `navMesh.findPath(from, to)` at most 2–4 times per second per agent, staggered across frames, rather than every tick.
4. Feed the result into a `FollowPathBehavior`.

```ts
import * as YUKA from "yuka";

export async function loadArena() {
  return new YUKA.NavMeshLoader().load("assets/nav/arena-navmesh.glb");
}

export function repath(navMesh: YUKA.NavMesh, agent: YUKA.Vehicle, follow: YUKA.FollowPathBehavior, goal: YUKA.Vector3) {
  const route = navMesh.findPath(agent.position, goal);
  if (route.length === 0) return;
  follow.path.clear();
  for (const point of route) follow.path.add(point);
}
```

Stagger queries with a per-agent timer, for example `nextPathAt = now + 0.3 + (agentIndex % 10) * 0.02`.
