# Animation State Machine, `SkeletonUtils` & VRM Expressions

Verified against `three@0.188.0` and `@pixiv/three-vrm@3.7.0`.

## Reusable Character Animator (`AnimationMixer` + Crossfade)

```ts
import * as THREE from "three";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";

export class CharacterAnimator {
  readonly root: THREE.Object3D;
  readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private current: string | null = null;

  constructor(sourceScene: THREE.Object3D, clips: THREE.AnimationClip[]) {
    this.root = SkeletonUtils.clone(sourceScene);
    this.mixer = new THREE.AnimationMixer(this.root);
    for (const clip of clips) {
      this.actions.set(clip.name.toLowerCase(), this.mixer.clipAction(clip));
    }
  }

  play(name: string, fadeSeconds = 0.16, loopOnce = false): void {
    const key = name.toLowerCase();
    if (this.current === key) return;
    const next = this.actions.get(key);
    if (!next) return;

    next.reset();
    next.setLoop(loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, loopOnce ? 1 : Infinity);
    next.clampWhenFinished = loopOnce;
    next.fadeIn(fadeSeconds).play();

    if (this.current) {
      this.actions.get(this.current)?.fadeOut(fadeSeconds);
    }
    this.current = key;
  }

  update(dt: number): void {
    this.mixer.update(dt);
  }
}
```

## VRM Runtime Features (`@pixiv/three-vrm`)

```ts
// Inside frame loop:
vrm.update(dt); // updates spring bones (hair/clothes), constraints, lookAt, expressions

// Blink / facial reaction
vrm.expressionManager?.setValue("happy", 0.8);
vrm.expressionManager?.setValue("blink", blinkWeight);

// Attach a weapon to right hand normalized bone
const hand = vrm.humanoid.getNormalizedBoneNode("rightHand");
if (hand) {
  swordMesh.position.set(0, -0.05, 0.04);
  hand.add(swordMesh);
}
```

## Licensing & Safety Notes
- **Mesh2Motion assets** (models, rigs, 170+ animations) are **CC0-1.0** (free for commercial games without attribution requirement); the editor code is **MIT**.
- **VRM avatars** carry per-model VRM license metadata (`vrm.meta`) — inspect and honor each avatar's commercial/redistribution rights before shipping third-party `.vrm` files.
- Always validate loaded `.glb`/`.vrm` scale and origin (`Box3().setFromObject(root)`) so feet rest cleanly on `y = 0`.
