# Physics Engine Selection

Use when: choosing between custom arcade math, Rapier and Jolt, or installing one.

## Engine Selection Ladder

1. **Custom arcade math** — lane dodgers, deterministic rails, simple pickup overlaps where authored feel matters more than simulation.
2. **Rapier (default for browser 2D & 3D)** — `@dimforge/rapier3d-compat` (`@^0.21.0`, Apache-2.0) or `@dimforge/rapier2d-compat` (`@^0.21.0`). Zero Vite WASM-plugin friction because `-compat` inlines its WASM binary. Best for platformers, character controllers, puzzles, mini golf, rigid-body stacks, sensors, CCD projectiles, and destructible props.
3. **Jolt Physics (large worlds, vehicles, ragdolls, Godot 4)** — `jolt-physics` (`@^1.1.2`, MIT) in browser WASM (`jolt-physics/wasm-compat` for zero-config bundling, `jolt-physics/wasm` with `?url` `locateFile` for smaller initial JS, or `jolt-physics/wasm-compat-multithread` when serving COOP/COEP headers), C++ native, or built directly into Godot 4 (`physics/3d/physics_engine="Jolt Physics"`).

Install with `pnpm`; the package commands are in the skill's `SKILL.md`.
