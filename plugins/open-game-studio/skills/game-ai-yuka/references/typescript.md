# Minimal TypeScript Declarations

Use when: a TypeScript project reports missing types for `yuka`.

Drop this into `src/types/yuka.d.ts` when `yuka@0.7.8` is installed without external types. Extend it when you use a class that is not listed.

```ts
declare module "yuka" {
  export class Vector3 {
    x: number;
    y: number;
    z: number;
    constructor(x?: number, y?: number, z?: number);
    set(x: number, y: number, z: number): this;
    copy(v: Vector3): this;
    distanceTo(v: Vector3): number;
    squaredDistanceTo(v: Vector3): number;
  }
  export class Matrix4 {
    elements: number[];
  }
  export class Ray {
    origin: Vector3;
    direction: Vector3;
  }
  export class MeshGeometry {
    constructor(vertices?: Float32Array, indices?: Uint16Array | Uint32Array);
    intersectRay(ray: Ray, worldMatrix: Matrix4, closest: boolean, intersectionPoint: Vector3): Vector3 | null;
  }
  export class GameEntity {
    name: string;
    position: Vector3;
    velocity?: Vector3;
    boundingRadius: number;
    updateNeighborhood: boolean;
    neighborhoodRadius: number;
    worldMatrix: Matrix4;
    setRenderComponent<T>(component: T, callback: (entity: GameEntity, render: T) => void): this;
    lineOfSightTest(ray: Ray, intersectionPoint: Vector3): Vector3 | null;
    update(delta: number): this;
  }
  export class SteeringManager {
    add(behavior: SteeringBehavior): this;
    remove(behavior: SteeringBehavior): this;
    clear(): this;
  }
  export class SteeringBehavior {
    active: boolean;
    weight: number;
  }
  export class SeekBehavior extends SteeringBehavior {
    target: Vector3;
    constructor(target?: Vector3);
  }
  export class FleeBehavior extends SteeringBehavior {
    target: Vector3;
    constructor(target?: Vector3, panicDistance?: number);
  }
  export class ArriveBehavior extends SteeringBehavior {
    target: Vector3;
    deceleration: number;
    constructor(target?: Vector3, deceleration?: number, tolerance?: number);
  }
  export class PursuitBehavior extends SteeringBehavior {
    constructor(evader: Vehicle, predictionFactor?: number);
  }
  export class OffsetPursuitBehavior extends SteeringBehavior {
    constructor(leader: Vehicle, offset?: Vector3);
  }
  export class EvadeBehavior extends SteeringBehavior {
    constructor(pursuer: Vehicle, panicDistance?: number, predictionFactor?: number);
  }
  export class AlignmentBehavior extends SteeringBehavior {}
  export class CohesionBehavior extends SteeringBehavior {}
  export class SeparationBehavior extends SteeringBehavior {}
  export class ObstacleAvoidanceBehavior extends SteeringBehavior {
    constructor(obstacles?: GameEntity[]);
  }
  export class WanderBehavior extends SteeringBehavior {
    constructor(radius?: number, distance?: number, jitter?: number);
  }
  export class Path {
    loop: boolean;
    add(waypoint: Vector3): this;
    clear(): this;
  }
  export class FollowPathBehavior extends SteeringBehavior {
    path: Path;
    constructor(path?: Path, nextWaypointDistance?: number);
  }
  export class Vehicle extends GameEntity {
    maxSpeed: number;
    maxForce: number;
    mass: number;
    steering: SteeringManager;
    velocity: Vector3;
  }
  export class EntityManager {
    entities: GameEntity[];
    add(entity: GameEntity): this;
    remove(entity: GameEntity): this;
    update(delta: number): this;
  }
  export class Vision {
    range: number;
    fieldOfView: number;
    constructor(owner?: GameEntity);
    addObstacle(obstacle: GameEntity): this;
    visible(point: Vector3): boolean;
  }
  export class MemoryRecord {
    visible: boolean;
    timeLastSensed: number;
    lastSensedPosition: Vector3;
  }
  export class MemorySystem {
    memorySpan: number;
    constructor(owner?: GameEntity);
    hasRecord(entity: GameEntity): boolean;
    createRecord(entity: GameEntity): void;
    getRecord(entity: GameEntity): MemoryRecord;
  }
  export class State {
    enter(owner: GameEntity): void;
    execute(owner: GameEntity): void;
    exit(owner: GameEntity): void;
  }
  export class StateMachine {
    currentState: State | null;
    constructor(owner: GameEntity);
    changeTo(stateId: string): this;
    add(stateId: string, state: State): this;
    update(): this;
  }
  export class Goal {
    owner: GameEntity | null;
    constructor(owner?: GameEntity);
    activate(): void;
    execute(): void;
    terminate(): void;
  }
  export class CompositeGoal extends Goal {
    addSubgoal(goal: Goal): this;
    clearSubgoals(): this;
  }
  export class GoalEvaluator {
    characterBias: number;
    constructor(characterBias?: number);
    calculateDesirability(owner: GameEntity): number;
    setGoal(owner: GameEntity): void;
  }
  export class Think extends CompositeGoal {
    addEvaluator(evaluator: GoalEvaluator): this;
    arbitrate(): this;
  }
  export class NavMesh {
    findPath(from: Vector3, to: Vector3): Vector3[];
  }
  export class NavMeshLoader {
    load(url: string): Promise<NavMesh>;
  }
}
```
