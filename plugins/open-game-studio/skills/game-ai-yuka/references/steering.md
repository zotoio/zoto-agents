# Steering Behaviours

Use when: enemies or companions must chase, flee, wander, patrol, avoid walls, flock or follow.

Add behaviours with `vehicle.steering.add(behavior)` and set `behavior.weight`. Toggle `behavior.active` from the state machine instead of rebuilding the stack.

## Weights for a guard or chaser

| Behaviour | Weight | Purpose |
| --- | --- | --- |
| `FollowPathBehavior` | `1.0` | Patrol or NavMesh route |
| `PursuitBehavior` or `SeekBehavior` | `1.2` | Chase |
| `ObstacleAvoidanceBehavior` | `2.5` | Do not snag on pillars |
| `SeparationBehavior` (with `vehicle.updateNeighborhood = true`) | `1.5` | Crowds do not collapse into one overlapping blob |

## Choosing behaviours

| Need | Behaviour |
| --- | --- |
| Go to a point and stop | `ArriveBehavior(target, deceleration, tolerance)` |
| Run straight at a point | `SeekBehavior(target)` |
| Intercept a moving target | `PursuitBehavior(evader, predictionFactor)` |
| Run away | `FleeBehavior(target, panicDistance)` or `EvadeBehavior(pursuer, panicDistance, predictionFactor)` |
| Idle movement | `WanderBehavior(radius, distance, jitter)` |
| Waypoints | `FollowPathBehavior(path, nextWaypointDistance)`; set `path.loop = true` for a patrol |
| Companion that holds a slot beside the player | `OffsetPursuitBehavior(leader, offset)` |
| Flocking or boids | `AlignmentBehavior` + `CohesionBehavior` + `SeparationBehavior`, each vehicle with `updateNeighborhood = true` and a `neighborhoodRadius` (default `1`) |

## Companion and flock example

```ts
import * as YUKA from "yuka";

export function followPlayer(companion: YUKA.Vehicle, player: YUKA.Vehicle) {
  const slot = new YUKA.Vector3(-1.5, 0, -1.5);
  companion.steering.add(new YUKA.OffsetPursuitBehavior(player, slot));
}

export function joinFlock(boid: YUKA.Vehicle) {
  boid.updateNeighborhood = true;
  boid.neighborhoodRadius = 4;
  const cohesion = new YUKA.CohesionBehavior();
  cohesion.weight = 0.8;
  const separation = new YUKA.SeparationBehavior();
  separation.weight = 1.5;
  boid.steering.add(new YUKA.AlignmentBehavior());
  boid.steering.add(cohesion);
  boid.steering.add(separation);
  boid.steering.add(new YUKA.WanderBehavior());
}
```

`ObstacleAvoidanceBehavior(obstacles)` tests each obstacle's `boundingRadius`, so give pillars and walls a radius that covers them.
