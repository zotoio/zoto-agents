# Skeletal Animation Runtime Rules

Use when: playing clips in gameplay (cloning enemies, crossfades, root motion vs in-place, held prop sockets).

Verified against `three@0.188.0`.

## Gameplay Animation Discipline (Avoid Silent Bugs)

- **Cloning enemies:** Never call `gltf.scene.clone()` on a skinned mesh — every clone binds to the original skeleton! Always use `SkeletonUtils.clone(gltf.scene)` from `three/addons/utils/SkeletonUtils.js` and create one `THREE.AnimationMixer` per instance.
- **In-place vs root motion:** Strip horizontal root translation (`Hips` X/Z) when your physics controller drives movement so the character doesn't drift away from its capsule collider; keep Y for vertical hops.
- **Smooth state transitions:** Crossfade (`next.reset().fadeIn(0.15).play(); prev.fadeOut(0.15)`) instead of snapping clips abruptly; use `THREE.LoopOnce` + `clampWhenFinished = true` for attacks, dodges, and death clips.
- **Held weapons / props:** Attach props to the rig's right-hand bone (`vrm.humanoid.getNormalizedBoneNode("rightHand")` or `skeleton.getBoneByName(...)`) rather than manually chasing world coordinates each frame.
- **Inspect motion, not just stills:** Capture an unpaused short sequence covering idle → run → turn → action to catch foot sliding, inverted facing, or collapsed limbs.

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
