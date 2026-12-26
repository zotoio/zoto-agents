---
name: greybox-and-feel
description: Prove a game is fun with flat boxes before spending effort on art, then tune how it feels. Covers grey-box rules and scale, separating rules from pictures, seeded fixed-step simulation, bots that check difficulty over many seeds, the user's fun check, and concrete numbers for jumps, dashes, hits, camera and screen shake. Use when starting a new game, when a game is boring or unfair, when controls feel stiff or floaty, or when hits feel weak.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.1.0"
  repos: seeconever/game-studio (workflow ideas), Donchitos/Claude-Code-Game-Studios
---

# Grey Box First, Then Feel

This skill covers stages 2 to 4 of the eight stages in `game-director`. No art, no models, no downloads until the user says the grey version is fun. Art hides a dull game for about two minutes.

## 1. Grey Box (Stage 2)

For a 3D browser game, scaffold a playable one:

```bash
node <engine-3d-threejs-dir>/scripts/scaffold_game.mjs ./my-game --greybox
```

It starts as a dodge-the-rows runner. Replace the rules in `src/game/sim.ts` with the user's game and keep the structure. For Phaser, Godot or Bevy, keep the same split with the engine's own shapes.

**What to build**
- Boxes, capsules and planes in flat colours that carry meaning: one for floor, one for walls, one for danger, one for reward. Use the danger and reward colours for nothing else.
- Real sizes in metres: person 1.8 tall, door 1 x 2.1, step 0.3 high, car 4.5 x 1.8, running lane 2 to 3.5 wide. Wrong scale ruins speed and jumps later.
- A first reward, then the first danger at about 5 seconds. Every run must include a real decision.
- A way to lose, a way to win or a score to beat, and restart on one key in under a second.

**How to build it**
- **Rules and pictures stay apart.** The rules file never imports the renderer, reads a clock or calls `Math.random()`. It exposes `step(dt, input)` and a list of events; the picture and sound code reads them.
- **Fixed step:** 1/60 s, with at most 0.1 s of catch-up after a stall.
- **Seeded:** the same seed gives the same level.
- **One settings file** holds every number you might tune, with units.
- **Keep the grey look.** When finished art arrives, leave the grey version behind `?grey`. It shows at once whether a bug is in the rules or in the art.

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

## 3. Fun Check (Stage 3): The User Decides

Stop here. Give the user the link and the controls, and ask them to play three rounds. Then ask one question: **did you want a fourth?**

- **Yes:** move on to feel.
- **Not sure or no:** ask which moment was dull, change one rule, and let them play again. Good first changes: a sooner first danger, a reward that needs a risk, a faster start, a clearer reason for each loss.
- **"It looks plain":** expected. Do not fix a dull game with textures.
- After three rounds of changes without a yes, suggest a different core action. That costs little at this point and a lot later.

If nobody is there to play, say so, report the bot results, and mark the fun check as **not done** in `artifacts/game-progress.md`. Do not mark it as passed yourself.

## 4. Feel (Stage 4)

Still grey. Read `references/feel-numbers.md` for starting values, and change one thing at a time.

Add feedback to the most frequent action first, in this order, and stop when it feels good:
1. a pose or squash before and after
2. a short pause on contact
3. a flash on what was hit
4. a sound
5. sparks
6. knock-back
7. a number, only if the player needs it

Five sounds cover most games: action, hit, hurt, reward, end. Use `jsfxr` (`audio-and-music`) for instant zero-asset arcade presets during Stage 4, and vary pitch by about 5% so repeats do not grate. For deeper genre-specific feel, camera, or input tuning patterns, you can also consult individual discipline guides in `gamedev-skills/awesome-gamedev-agent-skills` (without installing its router).

**Always include** a switch for screen shake, and respect the system's reduced-motion setting. Never flash the full screen more than three times a second.

Then stop and show the user again before any lighting work.
