---
name: greybox-and-feel
description: Prove a game is fun with flat boxes before spending effort on art, then tune how it feels. Covers grey-box rules and scale, separating rules from pictures, seeded fixed-step simulation, bots that check difficulty over many seeds, the user's fun check, and concrete numbers for jumps, dashes, hits, camera and screen shake. Use when starting a new game, when a game is boring or unfair, when controls feel stiff or floaty, or when hits feel weak.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.3.0"
  repos: seeconever/game-studio (workflow ideas), Donchitos/Claude-Code-Game-Studios
---

# Quick Win First, Then Core Feel & Clarity

This skill covers the **quick-win vertical slice** and the early refinement rungs (`Rung 1: Quick-Win Vertical Slice`, `Rung 2: Core Loop Feel`, and `Rung 3: Objectives & Clarity` — legacy stages 2–4 in `game-director`). No art, no models, no downloads until the user plays the core loop and confirms it is worth refining. Art hides a dull game for about two minutes.

## 1. Quick-Win Vertical Slice (Rung 1 / Legacy Stage 2)

From the **user's own idea**, strip down to the smallest playable core loop first:
- **One verb** (the single action the player performs repeatedly)
- **One goal** (what winning or scoring looks like in the first 30 seconds)
- **One feedback moment** (the immediate visual/motion/sound reaction when the verb lands)

For a 3D browser game, you may scaffold the **structural** project harness:

```bash
node <engine-3d-threejs-dir>/scripts/scaffold_game.mjs ./my-game --greybox
```

> **Reference case study / technical fixture only:** the bundled `--greybox` overlay contains placeholder runner rules (`src/game/sim.ts`) solely to demonstrate fixed-step simulation, `?grey`, bot hooks, and test hooks. **Never treat or pitch that placeholder runner as the user's game concept.** Immediately replace `src/game/sim.ts` (and `settings.ts` / `look.ts`) with the user's own one-verb, one-goal, one-feedback-moment core loop while keeping the decoupled structure. For Phaser, Godot, or Bevy, keep the same split with the engine's own shapes.

**What to build for the "try it now" moment**
- Boxes, capsules and planes in flat colours that carry meaning: one for floor, one for walls, one for danger, one for reward. Use the danger and reward colours for nothing else.
- Real sizes in metres: person 1.8 tall, door 1 x 2.1, step 0.3 high, car 4.5 x 1.8, running lane 2 to 3.5 wide. Wrong scale ruins speed and jumps later.
- A first reward, then the first danger at about 5 seconds. Every run must include a real decision.
- A way to lose, a way to win or a score to beat, and restart on one key in under a second.
- Deliver a live local URL, the controls, and a one-line objective right away so the user can **try it now**.

**How to build it**
- **Rules and pictures stay apart.** The rules file never imports the renderer, reads a clock or calls `Math.random()`. It exposes `step(dt, input)` and a list of events; the picture and sound code reads them.
- **Fixed step:** 1/60 s, with at most 0.1 s of catch-up after a stall.
- **Seeded:** the same seed gives the same level.
- **One settings file** holds every number you might tune, with units.
- **Keep the grey look.** When finished art arrives, leave the grey version behind `?grey`. It shows at once whether a bug is in the rules or in the art.

**Playtest checkpoint & done definition:** Share the playable browser link and controls, ask **multi-select refinement questions** (+ optional free-text `other`) derived from what the user notices in their first try. **Done when:** playable end-to-end in the browser with one-key restart `< 1 s`, zero console errors, and the user has seen the "try it now" moment.

## 2. Bots Check That It Is Fair

Three simple players, 40 seeds each:

```bash
node <this-skill-dir>/scripts/run_bots.mjs src/game/sim.ts
```

| Bot | Plays by | Healthy result |
| --- | --- | --- |
| `idle` | doing nothing | loses almost every run |
| `careful` | taking the free way | wins almost every run with few hits |
| `greedy` | chasing every reward | sometimes wins with a higher score, sometimes does worse |

A failed gate prints what to change. Bots show that a level is fair and has a real risk. **They cannot show that it is fun.** For a game with no ending, treat surviving a set time as a win. The rules module needs `createSim(seed)` and `bots`; the script's header has the exact shape. TypeScript rules need Node 22.18 or later.

## 3. Fun Check & Clarity (Rung 3 / Legacy Stage 3): The User Decides

Stop here. Give the user the link and the controls, and ask them to play three quick rounds. Then ask one question: **did you want a fourth?** — plus **multi-select** refinement options (+ optional free-text `other`) generated from what happened in their rounds (clarity, stakes, pacing, controls).

- **Yes:** move on to the next refinement rung.
- **Not sure or no:** ask which moment was dull, change one rule, keep the game playable, and let them play again. Common clarity/risk levers: a sooner first danger, a reward that needs a risk, a faster start, a clearer reason for each loss.
- **"It looks plain":** expected. Do not fix a dull game with textures.
- After three rounds of changes without a yes, ask the user — using multi-select options derived from what worked or fell flat in their playtests, plus free-text `other` — which part of **their** core verb or goal they want to reshape. Never substitute a canned example game concept.

If nobody is there to play, say so, report the bot results, and mark the fun check as **not done** in `artifacts/game-progress.md`. Do not mark it as passed yourself.

## 4. Core Loop Feel (Rung 2 / Legacy Stage 4)

Still grey. Read `references/feel-numbers.md` for starting values, and change one thing at a time so the game stays playable after every step.

Add feedback to the most frequent action first, in this order, and stop when it feels good:
1. a pose or squash before and after
2. a short pause on contact
3. a flash on what was hit
4. a sound
5. sparks
6. knock-back
7. a number, only if the player needs it

Five sounds cover most games: action, hit, hurt, reward, end. Use `jsfxr` (`audio-and-music`) for instant zero-asset arcade presets during Core Loop Feel, and vary pitch by about 5% so repeats do not grate. For deeper genre-specific feel, camera, or input tuning patterns, you can also consult individual discipline guides in `gamedev-skills/awesome-gamedev-agent-skills` (without installing its router).

**Always include** a switch for screen shake, and respect the system's reduced-motion setting. Never flash the full screen more than three times a second.

**Playtest checkpoint & done definition:** Let the user replay their core verb, offer **multi-select** feel tweaks (+ free-text `other`) based on their feedback, and advance once controls respond cleanly, feedback hits clearly, and shake/reduced-motion toggles work.
