# Silent-Failure Three.js Traps

Use when: writing or debugging Three.js code — washed-out or black materials, missing shadows, broken clones, WebGPU features that do nothing, leaks on restart, or stuttering captures.

Check `node_modules/three/src` and `node_modules/three/examples/jsm` when unsure of an API on the installed release. Avoid these silent bugs:

- **Color space:** Manually created or loaded color textures default to `THREE.NoColorSpace`; set `texture.colorSpace = THREE.SRGBColorSpace` on albedo/UI/sky maps (never on normal/roughness/metalness/AO maps). `GLTFLoader` tags its own albedo maps.
- **Physical light decay:** Point and spot lights use inverse-square falloff (`decay = 2`). Calibrate intensities and enable `renderer.toneMapping = THREE.ACESFilmicToneMapping` + an environment map (`PMREMGenerator` + `RoomEnvironment` or HDRI) so PBR metals do not render black.
- **Shadow camera frustum:** `DirectionalLight` shadow cameras default to `±5` world units. Fit `left/right/top/bottom/near/far` to the active play area (or track the player), and tune `shadow.bias` / `shadow.normalBias` to avoid peter-panning or shadow acne.
- **Cloning rigged GLBs:** `mesh.clone()` breaks skeleton bindings; always use `SkeletonUtils.clone(gltf.scene)` from `three/addons/utils/SkeletonUtils.js`.
- **WebGPU fallback:** `WebGPURenderer` (`three/webgpu`) silently falls back to WebGL2 when no WebGPU adapter is available. Check `renderer.backend.isWebGPUBackend` before assuming WebGPU-only TSL features are active.
- **Memory leaks on restart:** Traverse removed objects and call `.geometry.dispose()`, `.material.dispose()`, and texture `.dispose()` via a shared disposal helper.
- **Capture determinism:** When adding a capture mode (`?capture=1`), stop `setAnimationLoop` and expose a fixed `1/30` or `1/60` step hook so headless screenshot sequences never stutter.
