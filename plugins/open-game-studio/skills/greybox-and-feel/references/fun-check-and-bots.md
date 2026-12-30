# Fairness Bots and the Fun Check

Use when: a level may be unfair, too easy or too hard, or the game is boring and the user must decide whether the loop is fun (`Rung 3: Objectives & Clarity` / legacy stage 3).

## Bots Check That It Is Fair

Three simple players, 40 seeds each:

| Bot | Plays by | Healthy result |
| --- | --- | --- |
| `idle` | doing nothing | loses almost every run |
| `careful` | taking the free way | wins almost every run with few hits |
| `greedy` | chasing every reward | sometimes wins with a higher score, sometimes does worse |

A failed gate prints what to change. Bots show that a level is fair and has a real risk. **They cannot show that it is fun.** For a game with no ending, treat surviving a set time as a win.

## Script

```bash
node <this-skill-dir>/scripts/run_bots.mjs <rules-module> [--seeds 40] [--max-seconds 240] [--json]
node <this-skill-dir>/scripts/run_bots.mjs src/game/sim.ts
```

Run `node <this-skill-dir>/scripts/run_bots.mjs --help` for options. Exit codes: `0` balanced, `1` a gate failed, `2` bad usage or module.

The rules module must export:
- `createSim(seed)` returning `{ over: "" | "win" | "lose", score, hits, step(dt, input) }`
- `bots` with `idle(sim)`, `careful(sim)` and `greedy(sim)`, each returning the input for `step()`

TypeScript rules need Node 22.18 or later and `.ts` import extensions.

## Fun Check & Clarity: The User Decides

Stop here. Give the user the link and the controls, and ask them to play three quick rounds. Then ask one question: **did you want a fourth?** — plus **multi-select** refinement options (+ optional free-text `other`) generated from what happened in their rounds (clarity, stakes, pacing, controls).

- **Yes:** move on to the next refinement rung.
- **Not sure or no:** ask which moment was dull, change one rule, keep the game playable, and let them play again. Common clarity/risk levers: a sooner first danger, a reward that needs a risk, a faster start, a clearer reason for each loss.
- **"It looks plain":** expected. Do not fix a dull game with textures.
- After three rounds of changes without a yes, ask the user — using multi-select options derived from what worked or fell flat in their playtests, plus free-text `other` — which part of **their** core verb or goal they want to reshape. Never substitute a canned example game concept.

If nobody is there to play, say so, report the bot results, and mark the fun check as **not done** in `artifacts/game-progress.md`. Do not mark it as passed yourself.
