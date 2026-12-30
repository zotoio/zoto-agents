# WebGPU (`three.quarks/webgpu`)

Use when: the game renders with `WebGPURenderer` (`three/webgpu`).

Swap the import to `three.quarks/webgpu`:

- `new BatchedRenderer({ target: "auto" })` selects desktop or mobile tile-GPU optimizations automatically.
- Soft particles read framebuffer depth automatically on desktop (`softParticles: false` by default on mobile to avoid depth resolves).
- Use `QuarksCompositor(renderer, batchRenderer)` if you need display-space blending identical to WebGL.
