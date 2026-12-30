# Vision and Memory

Use when: enemies must see, lose and remember the player (stealth, guards, kiting).

Combine `YUKA.Vision`, `YUKA.MemorySystem` and `YUKA.StateMachine` so enemies feel fair and readable.

- **Vision:** set `vision.fieldOfView = Math.PI * 0.55` and `vision.range = 18`, and add obstacles with `vision.addObstacle(wallEntity)` so walls block line of sight.
- **Memory:** set `memorySpan = 6` seconds. When the player breaks line of sight behind cover, the guard moves to `memoryRecord.lastSensedPosition` (an investigate state) before returning to patrol. This creates tense stealth and kite play.
- The player should be able to tell what the guard knows: show the sight cone, a suspicion marker or a bark.

## Obstacles must implement `lineOfSightTest`

In `yuka@0.7.8`, `GameEntity.lineOfSightTest()` returns `null`, so a plain entity passed to `addObstacle` never blocks sight. Implement it on the wall:

```ts
import * as YUKA from "yuka";

export class Wall extends YUKA.GameEntity {
  constructor(readonly geometry: YUKA.MeshGeometry) {
    super();
  }

  lineOfSightTest(ray: YUKA.Ray, intersectionPoint: YUKA.Vector3): YUKA.Vector3 | null {
    return this.geometry.intersectRay(ray, this.worldMatrix, true, intersectionPoint);
  }
}

export function boxWall(x: number, z: number, halfWidth: number, halfDepth: number) {
  const vertices: number[] = [];
  for (const y of [0, 3]) {
    vertices.push(-halfWidth, y, -halfDepth, halfWidth, y, -halfDepth, halfWidth, y, halfDepth, -halfWidth, y, halfDepth);
  }
  const indices = [0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  const wall = new Wall(new YUKA.MeshGeometry(new Float32Array(vertices), new Uint16Array(indices)));
  wall.position.set(x, 0, z);
  wall.boundingRadius = Math.hypot(halfWidth, halfDepth);
  return wall;
}
```

Add the wall to the `EntityManager` so its world matrix is current before the first sight test. Vision points along the entity's forward axis (`+Z`).
