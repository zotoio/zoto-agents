# Decision Logic: State Machine and Goal Evaluators

Use when: enemies switch between patrol, investigate, chase and attack, or pick between competing goals.

Verified against `yuka@0.7.8`. Use a `StateMachine` for a few clear states. Use `Think` with goal evaluators when several goals compete (attack, take cover, heal, help an ally).

## Patrol → Chase → Investigate guard

The guard senses first, then the current state picks behaviours.

```ts
import * as YUKA from "yuka";

export class GuardAgent extends YUKA.Vehicle {
  readonly vision: YUKA.Vision;
  readonly memory: YUKA.MemorySystem;
  readonly fsm: YUKA.StateMachine;
  readonly target: YUKA.GameEntity;
  readonly lastSeen = new YUKA.Vector3();
  readonly patrol: YUKA.FollowPathBehavior;
  readonly arrive = new YUKA.ArriveBehavior();
  time = 0;

  constructor(target: YUKA.GameEntity, obstacles: YUKA.GameEntity[], waypoints: YUKA.Vector3[]) {
    super();
    this.target = target;
    this.vision = new YUKA.Vision(this);
    this.vision.range = 16;
    this.vision.fieldOfView = Math.PI * 0.6;
    for (const obs of obstacles) this.vision.addObstacle(obs);

    this.memory = new YUKA.MemorySystem(this);
    this.memory.memorySpan = 5;

    const route = new YUKA.Path();
    route.loop = true;
    for (const point of waypoints) route.add(point);
    this.patrol = new YUKA.FollowPathBehavior(route);
    this.steering.add(this.patrol);
    this.steering.add(this.arrive);

    this.fsm = new YUKA.StateMachine(this);
    this.fsm.add("patrol", new Patrol());
    this.fsm.add("chase", new Chase());
    this.fsm.add("investigate", new Investigate());
    this.fsm.changeTo("patrol");
  }

  get seesTarget(): boolean {
    return this.memory.getRecord(this.target)?.visible ?? false;
  }

  update(delta: number): this {
    super.update(delta);
    this.time += delta;
    if (!this.memory.hasRecord(this.target)) {
      this.memory.createRecord(this.target);
    }
    const record = this.memory.getRecord(this.target);
    const visible = this.vision.visible(this.target.position);
    record.visible = visible;
    if (visible) {
      record.timeLastSensed = this.time;
      record.lastSensedPosition.copy(this.target.position);
      this.lastSeen.copy(this.target.position);
    }
    this.fsm.update();
    return this;
  }
}

class Patrol extends YUKA.State {
  enter(guard: GuardAgent) {
    guard.patrol.active = true;
    guard.arrive.active = false;
  }
  execute(guard: GuardAgent) {
    if (guard.seesTarget) guard.fsm.changeTo("chase");
  }
  exit(_guard: GuardAgent) {}
}

class Chase extends YUKA.State {
  enter(guard: GuardAgent) {
    guard.patrol.active = false;
    guard.arrive.active = true;
  }
  execute(guard: GuardAgent) {
    guard.arrive.target.copy(guard.lastSeen);
    if (!guard.seesTarget) guard.fsm.changeTo("investigate");
  }
  exit(_guard: GuardAgent) {}
}

class Investigate extends YUKA.State {
  enter(guard: GuardAgent) {
    guard.arrive.target.copy(guard.lastSeen);
  }
  execute(guard: GuardAgent) {
    if (guard.seesTarget) {
      guard.fsm.changeTo("chase");
      return;
    }
    const record = guard.memory.getRecord(guard.target);
    if (guard.time - record.timeLastSensed > guard.memory.memorySpan) guard.fsm.changeTo("patrol");
  }
  exit(_guard: GuardAgent) {}
}
```

## Attack states

Add `windup`, `strike` and `recovery` states after `chase`. Never deal damage on frame 1 of entering attack range: `Chase → Windup (0.35–0.6s visual+audio tell) → Strike → Recovery`.

## Goal evaluators

Each evaluator returns a score from 0 to 1. `characterBias` multiplies it, so one rule set gives cautious and aggressive enemies. Call `brain.execute()` each tick and `brain.arbitrate()` a few times per second.

```ts
import * as YUKA from "yuka";

export interface Fighter extends YUKA.Vehicle {
  health: number;
  playerDistance: number;
  mode: "attack" | "retreat";
}

class ModeGoal extends YUKA.Goal {
  constructor(owner: Fighter, private readonly mode: Fighter["mode"]) {
    super(owner);
  }
  activate() {
    (this.owner as Fighter).mode = this.mode;
  }
}

class AttackEvaluator extends YUKA.GoalEvaluator {
  calculateDesirability(owner: Fighter) {
    return owner.health * Math.max(0, 1 - owner.playerDistance / 20);
  }
  setGoal(owner: Fighter) {
    owner.brain.clearSubgoals();
    owner.brain.addSubgoal(new ModeGoal(owner, "attack"));
  }
}

class RetreatEvaluator extends YUKA.GoalEvaluator {
  calculateDesirability(owner: Fighter) {
    return 1 - owner.health;
  }
  setGoal(owner: Fighter) {
    owner.brain.clearSubgoals();
    owner.brain.addSubgoal(new ModeGoal(owner, "retreat"));
  }
}

declare module "yuka" {
  interface Vehicle {
    brain: Think;
  }
}

export function giveBrain(fighter: Fighter, aggression = 1) {
  fighter.brain = new YUKA.Think(fighter);
  fighter.brain.addEvaluator(new AttackEvaluator(aggression));
  fighter.brain.addEvaluator(new RetreatEvaluator());
}
```
