# Rapier & Jolt Physics Copy-Ready Recipes

Use when: you need copy-ready Rapier 3D, sensor/event queue, character controller or Jolt WASM code.

Verified against `@dimforge/rapier3d-compat@0.21.0` and `jolt-physics@1.1.2`.

## Rapier 3D (`@dimforge/rapier3d-compat`)

```ts
import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";

export async function createRapierWorld() {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const eventQueue = new RAPIER.EventQueue(true);

  // Static floor
  world.createCollider(RAPIER.ColliderDesc.cuboid(25, 0.5, 25).setTranslation(0, -0.5, 0));

  // Dynamic rigid body with CCD
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 4, 0)
      .setLinearDamping(0.2)
      .setAngularDamping(0.4)
      .setCcdEnabled(true)
  );
  const collider = world.createCollider(
    RAPIER.ColliderDesc.ball(0.5)
      .setRestitution(0.55)
      .setFriction(0.45)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    body
  );

  // Sensor trigger zone (MUST enable ActiveEvents.COLLISION_EVENTS!)
  const goalSensor = world.createCollider(
    RAPIER.ColliderDesc.cylinder(1.0, 1.5)
      .setTranslation(8, 1, 0)
      .setSensor(true)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
  );

  const FIXED_DT = 1 / 60;
  let acc = 0;

  function update(deltaSeconds: number, onCollision: (h1: number, h2: number, started: boolean) => void) {
    acc += Math.min(deltaSeconds, 0.1);
    while (acc >= FIXED_DT) {
      world.timestep = FIXED_DT;
      world.step(eventQueue);
      eventQueue.drainCollisionEvents((h1, h2, started) => onCollision(h1, h2, started));
      acc -= FIXED_DT;
    }
  }

  function syncMesh(rb: RAPIER.RigidBody, mesh: THREE.Object3D) {
    const t = rb.translation();
    const r = rb.rotation();
    mesh.position.set(t.x, t.y, t.z);
    mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }

  return { world, eventQueue, body, collider, goalSensor, update, syncMesh };
}
```

### Rapier Character Controller Pattern
- Use a **kinematic position-based** rigid body (`RigidBodyDesc.kinematicPositionBased()`) with a capsule collider and `world.createCharacterController(0.02)` (snap to ground + autostep + slide on slopes) rather than rolling a dynamic capsule that tips over.

## Jolt Physics WASM (`jolt-physics`)

Use `jolt-physics/wasm-compat` for zero-config Vite bundling, or `jolt-physics/wasm` with `?url` to keep the WASM binary separate:

```ts
import initJolt from "jolt-physics/wasm-compat";

export async function createJoltWorld() {
  const Jolt = await initJolt();

  const LAYER_NON_MOVING = 0;
  const LAYER_MOVING = 1;
  const NUM_LAYERS = 2;

  const objectFilter = new Jolt.ObjectLayerPairFilterTable(NUM_LAYERS);
  objectFilter.EnableCollision(LAYER_NON_MOVING, LAYER_MOVING);
  objectFilter.EnableCollision(LAYER_MOVING, LAYER_MOVING);

  const bpInterface = new Jolt.BroadPhaseLayerInterfaceTable(NUM_LAYERS, NUM_LAYERS);
  bpInterface.MapObjectToBroadPhaseLayer(LAYER_NON_MOVING, new Jolt.BroadPhaseLayer(0));
  bpInterface.MapObjectToBroadPhaseLayer(LAYER_MOVING, new Jolt.BroadPhaseLayer(1));

  const settings = new Jolt.JoltSettings();
  settings.mObjectLayerPairFilter = objectFilter;
  settings.mBroadPhaseLayerInterface = bpInterface;
  settings.mObjectVsBroadPhaseLayerFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(
    bpInterface,
    NUM_LAYERS,
    objectFilter,
    NUM_LAYERS
  );

  const jolt = new Jolt.JoltInterface(settings);
  Jolt.destroy(settings);

  const physicsSystem = jolt.GetPhysicsSystem();
  const bodyInterface = physicsSystem.GetBodyInterface();

  const FIXED_DT = 1 / 60;
  let acc = 0;

  function step(deltaSeconds: number) {
    acc += Math.min(deltaSeconds, 0.1);
    while (acc >= FIXED_DT) {
      jolt.Step(FIXED_DT, 1);
      acc -= FIXED_DT;
    }
  }

  return { Jolt, jolt, physicsSystem, bodyInterface, LAYER_NON_MOVING, LAYER_MOVING, step };
}
```

### Jolt WASM Memory & Threading Rules
- **Destroy every temporary C++ wrapper** (`Vec3`, `RVec3`, `Quat`, `BodyCreationSettings`, `ShapeSettings`) via `Jolt.destroy(ptr)` — Emscripten bindings do NOT garbage-collect C++ heap allocations!
- **Multithreaded flavor (`jolt-physics/wasm-compat-multithread`)** requires `SharedArrayBuffer`, which only works when your server sends `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`.
