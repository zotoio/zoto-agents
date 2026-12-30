# Entity Manager and Renderer Sync

Use when: adding Yuka AI to a Three.js or Phaser game.

Keep AI in `src/systems/AiSystem.ts`, updated inside the fixed-timestep loop (`entityManager.update(fixedDt)`), never inside a separate `requestAnimationFrame`.

## Three.js

```ts
import * as THREE from "three";
import * as YUKA from "yuka";

export const entityManager = new YUKA.EntityManager();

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

## Phaser

Yuka works in 3D. For a top-down 2D game, run the AI on the XZ plane in world units and convert to pixels in the callback. Phaser stays the renderer only; do not also move the sprite with Arcade Physics velocity.

```ts
import * as YUKA from "yuka";

const PIXELS_PER_UNIT = 32;

interface SpriteLike {
  setPosition(x: number, y: number): unknown;
  setRotation(radians: number): unknown;
}

function syncSprite(entity: YUKA.GameEntity, sprite: SpriteLike) {
  sprite.setPosition(entity.position.x * PIXELS_PER_UNIT, entity.position.z * PIXELS_PER_UNIT);
  const velocity = entity.velocity;
  if (velocity && velocity.x * velocity.x + velocity.z * velocity.z > 0.01) {
    sprite.setRotation(Math.atan2(velocity.z, velocity.x));
  }
}

export function createSpriteAgent(manager: YUKA.EntityManager, sprite: SpriteLike, x: number, y: number) {
  const vehicle = new YUKA.Vehicle();
  vehicle.position.set(x / PIXELS_PER_UNIT, 0, y / PIXELS_PER_UNIT);
  vehicle.maxSpeed = 4;
  vehicle.setRenderComponent(sprite, syncSprite);
  manager.add(vehicle);
  return vehicle;
}
```
