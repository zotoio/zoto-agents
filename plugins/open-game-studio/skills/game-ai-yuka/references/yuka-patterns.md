# Yuka Guard FSM & Minimal TypeScript Declarations

Verified against `yuka@0.7.8`.

## Patrol → Chase → Investigate State Machine Pattern

```ts
import * as YUKA from "yuka";

export class GuardAgent extends YUKA.Vehicle {
  readonly vision: YUKA.Vision;
  readonly memory: YUKA.MemorySystem;
  readonly fsm: YUKA.StateMachine;
  readonly target: YUKA.GameEntity;
  readonly lastSeen = new YUKA.Vector3();

  constructor(target: YUKA.GameEntity, obstacles: YUKA.GameEntity[]) {
    super();
    this.target = target;
    this.vision = new YUKA.Vision(this);
    this.vision.range = 16;
    this.vision.fieldOfView = Math.PI * 0.6;
    for (const obs of obstacles) this.vision.addObstacle(obs);

    this.memory = new YUKA.MemorySystem(this);
    this.memory.memorySpan = 5;

    this.fsm = new YUKA.StateMachine(this);
  }

  update(delta: number): this {
    super.update(delta);
    if (!this.memory.hasRecord(this.target)) {
      this.memory.createRecord(this.target);
    }
    const record = this.memory.getRecord(this.target);
    const visible = this.vision.visible(this.target.position);
    record.visible = visible;
    if (visible) {
      record.timeLastSensed = performance.now() / 1000;
      record.lastSensedPosition.copy(this.target.position);
      this.lastSeen.copy(this.target.position);
    }
    this.fsm.update();
    return this;
  }
}
```

## Minimal `src/types/yuka.d.ts` Shim

Drop this into TypeScript projects when `yuka@0.7.8` is installed without external types:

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
  export class GameEntity {
    name: string;
    position: Vector3;
    velocity?: Vector3;
    boundingRadius: number;
    updateNeighborhood: boolean;
    neighborhoodRadius: number;
    worldMatrix: Matrix4;
    setRenderComponent(component: unknown, callback: (entity: GameEntity, render: unknown) => void): this;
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
  export class ArriveBehavior extends SteeringBehavior {
    target: Vector3;
    deceleration: number;
    constructor(target?: Vector3, deceleration?: number, tolerance?: number);
  }
  export class PursuitBehavior extends SteeringBehavior {
    constructor(evader: Vehicle, predictionFactor?: number);
  }
  export class EvadeBehavior extends SteeringBehavior {
    constructor(pursuer: Vehicle, panicDistance?: number, predictionFactor?: number);
  }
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
  export class NavMesh {
    findPath(from: Vector3, to: Vector3): Vector3[];
  }
  export class NavMeshLoader {
    load(url: string): Promise<NavMesh>;
  }
}
```
