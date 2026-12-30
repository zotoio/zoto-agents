# Asset Sourcing and Tracking

Use when: choosing where an asset comes from, taking the zero-cost route, or recording what was added.

## Pick the source

Pick the asset source from the user's constraints (**"free / local only"**, a **budget**, or **"best quality"**):

1. **Check available keys first** (without exposing values): run `../game-director/scripts/probe_credentials.mjs`.
2. **Confirm before any paid call** (see `paid-asset-apis.md`). If the user asked for free/local or keys are missing, use local tools, Blender `bpy`, or procedural Canvas/Three.js kits.
3. **Track every asset** in the project's `README.md` (below).

## Local and zero-cost paths

- **Blender headless (`blender -b -P make_prop.py`):** best for mechanical/articulated 3D assets (turrets, vehicles, snap-together level kits, clean collision proxies, decimating or re-pivoting generated GLBs), exported with `bpy.ops.export_scene.gltf(filepath=..., export_format='GLB')`. Template and Blender 5.2.1 quirks: `providers-and-blender.md`.
- **Live Blender (Blender MCP) and picture-to-code (img2threejs):** `blender-mcp-and-img2threejs.md`. Use a headless script when one will do; it can be repeated and gives the agent less control over the computer.
- **Procedural kits:** repeated props, decals, skyboxes, foliage (`engine-3d-threejs` + `@dgreenheck/ez-tree`), particle textures (`vfx-and-particles`), and `Tone.js` SFX (`audio-and-music`).
- **Local GPU generators** (`microsoft/TRELLIS`, `microsoft/TRELLIS.2`, `godogen_assets`): `trellis-and-glb-budgets.md`.

## Track every asset

Record every asset in the project's `README.md` with real-world scene scale. The `Size` column matters because generated 3D GLBs default to `1.0` tall with no real scale.

| Name | Description | Scene Size | Path | Source / Cost |
| --- | --- | --- | --- | --- |
| `hero` | stylized scout T-pose GLB | `1.8m tall` | `public/assets/models/hero.glb` | local / Blender |
| `icons` | 2x2 HUD item kit sliced | `128x128 px` | `public/assets/ui/sword.png` | GPT-Image / 2.2¢ |
