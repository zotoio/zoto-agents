# Phaser 4 Project Setup & Adaptive Quality Wiring

Use when: starting a new 2D web or mobile game, or wiring adaptive quality into a Phaser game.

## Stack

Use **Phaser 4** (`phaser@^4.3.0`) with **Vite** (`vite@^8.4.5`) and **TypeScript** for 2D browser and mobile games, **Tiled** for level maps, and **Pixelorama** for animated pixel-art spritesheets.

## Quick Setup (pnpm)

```bash
pnpm create vite my-2d-game --template vanilla-ts
cd my-2d-game
pnpm add phaser
pnpm add -D vite@^8.4.5
```

Bind Vite dev servers to `127.0.0.1` (`vite --host 127.0.0.1`) rather than `0.0.0.0`.

`phaser` v4.3+ also ships version-pinned skills directly in `node_modules/phaser/skills/` (`phaser4-core`, tilemaps, tweens, physics, World3D). Check `node_modules/phaser/skills/` or `node_modules/phaser/types/phaser.d.ts` whenever an API signature is uncertain.

## Adaptive Quality (Mandatory Default)

Every web game, including Phaser 4, ships adaptive quality by default. The full contract is `../game-director/references/adaptive-quality.md`.

1. Copy `engine-3d-threejs/assets/threejs-vite-starter/src/quality/` into `src/quality/` (or import `@demos/quality` in a D20-games workspace) and keep that API, including `targetFps` and `fpsPolicy` (`quality-first` default on mobile).
2. On mobile and low-power devices, lower the fps target first (60 → 40 → 30 on refresh divisors, steady pacing) and degrade visual quality only as a last resort. Desktop keeps Ultra 60.
3. Drive `game.scale` / resolution, filters, particles, and camera bounds from `DEFAULT_BUDGETS` + `QualityGovernor`.
4. Offer **Auto / Mobile / Low / Medium / High / Ultra**; the manual override always wins.
