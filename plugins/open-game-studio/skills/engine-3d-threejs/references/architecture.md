# Game Architecture & Update Order

Use when: structuring a Three.js game loop, adding a system, or making captures and replays reproducible.

Keep clear ownership boundaries (`src/core/`, `src/game/`, `src/entities/`, `src/systems/`, `src/utils/`):

1. Poll input intents (keyboard, pointer, touch).
2. Advance fixed-timestep simulation (`fixedDt = 1 / 60`, clamped frame delta `Math.min(dt, 0.1)`).
3. Step physics (`physics-and-destruction`), AI (`game-ai-yuka`), and gameplay rules.
4. Sync render meshes, update animations (`characters-and-animation`), `EZ-Tree` wind, and `three.quarks` (`vfx-and-particles`).
5. Update camera rig, HUD, and audio events (`audio-and-music`), then render.
6. Route all gameplay randomness through the seeded PRNG (`src/utils/random.ts`) so captures and replays stay reproducible.
