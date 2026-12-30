# Grey-Box Rules: The Quick-Win Vertical Slice

Use when: starting a new game, or shipping the smallest playable loop from the user's own idea (`Rung 1: Quick-Win Vertical Slice` / legacy stage 2 in `game-director`).

## Strip the Idea to One Loop

From the **user's own idea**, strip down to the smallest playable core loop first:
- **One verb** (the single action the player performs repeatedly)
- **One goal** (what winning or scoring looks like in the first 30 seconds)
- **One feedback moment** (the immediate visual/motion/sound reaction when the verb lands)

## Scaffold the Harness

For a 3D browser game, you may scaffold the **structural** project harness:

```bash
node <engine-3d-threejs-dir>/scripts/scaffold_game.mjs ./my-game --greybox
```

> **Reference case study / technical fixture only:** the bundled `--greybox` overlay contains placeholder runner rules (`src/game/sim.ts`) solely to demonstrate fixed-step simulation, `?grey`, bot hooks, and test hooks. **Never treat or pitch that placeholder runner as the user's game concept.** Immediately replace `src/game/sim.ts` (and `settings.ts` / `look.ts`) with the user's own one-verb, one-goal, one-feedback-moment core loop while keeping the decoupled structure. For Phaser, Godot, or Bevy, keep the same split with the engine's own shapes.

## What to Build for the "Try It Now" Moment

- Boxes, capsules and planes in flat colours that carry meaning: one for floor, one for walls, one for danger, one for reward. Use the danger and reward colours for nothing else.
- Real sizes in metres: person 1.8 tall, door 1 x 2.1, step 0.3 high, car 4.5 x 1.8, running lane 2 to 3.5 wide. Wrong scale ruins speed and jumps later.
- A first reward, then the first danger at about 5 seconds. Every run must include a real decision.
- A way to lose, a way to win or a score to beat, and restart on one key in under a second.
- Deliver a live local URL, the controls, and a one-line objective right away so the user can **try it now**.

## How to Build It

- **Rules and pictures stay apart.** The rules file never imports the renderer, reads a clock or calls `Math.random()`. It exposes `step(dt, input)` and a list of events; the picture and sound code reads them.
- **Fixed step:** 1/60 s, with at most 0.1 s of catch-up after a stall.
- **Seeded:** the same seed gives the same level.
- **One settings file** holds every number you might tune, with units.
- **Keep the grey look.** When finished art arrives, leave the grey version behind `?grey`. It shows at once whether a bug is in the rules or in the art.

## Playtest Checkpoint & Done Definition

Share the playable browser link and controls, ask **multi-select refinement questions** (+ optional free-text `other`) derived from what the user notices in their first try.

**Done when:** playable end-to-end in the browser with one-key restart `< 1 s`, zero console errors, and the user has seen the "try it now" moment.
