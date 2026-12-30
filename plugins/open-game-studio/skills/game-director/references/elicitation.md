# User-First Elicitation & Quick-Win Contract

Use when: the user has not yet stated a game idea, the idea is vague, or you need to turn a pitch into the smallest playable core loop.

## Non-negotiable rule

Never propose, invent, or default to a canned example game concept, starter template concept, or fixed genre or idea option list.

## Steps

1. **Always elicit the user's own idea first.** Ask what they want to make, feel, explore, or avoid, in their own words. Skip only the questions their prompt already answered.
2. **If the user has no idea yet**, help them discover one from their own interests, feelings, references, or constraints:
   - First ask an open prompt (a mood, activity, world, memory, constraint, or media feeling they care about).
   - Once they share *anything*, ask **multiple-choice questions with multi-select allowed**, plus an optional free-text **other**. Every option is generated from what the user already said, never from a fixed genre list or pre-baked concept menu.
   - Iterate briefly until the user states their own idea in one sentence.
3. **Only after the user has stated their own idea**, consult `references/genre-catalog.md` (internal vocabulary and reference case studies only, never shown as a starting-idea menu) and `references/novelty-and-tropes.md` to sharpen mechanics and steer away from stock clones or pop-culture reskins. User **Avoid** lists and explicit homage requests override. Otherwise novelty wins.
4. **Never use bundled example games as starting ideas.** Structural references (for example the `--greybox` overlay or `procedural-levels/assets/example-tiles.json`) are labelled **reference case studies / technical fixtures only**. Replace any placeholder rule with the user's own core loop immediately.
5. **Quick-win contract before building.** Distil the idea into the smallest playable core loop:
   - **One verb**: the single primary player action.
   - **One goal**: what success or a higher score looks like in the first 30 seconds.
   - **One feedback moment**: the immediate visual, audio, or motion payoff when the verb lands.

   The default surface for the fastest **"try it now"** moment is a playable browser vertical slice, unless the user chose another engine or surface.
6. **Record the result concisely** in `design/game-brief.md`:
   - **User's pitch** (1 sentence in the user's own words)
   - **Quick-win core loop**: `Verb: [...] | Goal: [...] | Feedback moment: [...]`
   - **Novelty path:** variant | break | hostile homage, plus trope debts kept on purpose and staples inverted or removed
   - **Core loop contract:** `Player does [verb] to achieve [objective] while [pressure] creates risk; success gives [reward], failure causes [cost/retry].`
   - **Build mode, reason & switch history** (`build_mode`: `fast-track` | `staged` | `full-studio`, `mode_reason`, `mode_switch_history`; see `build-modes.md`)
   - **Current refinement rung & non-goals / Avoid list** (explicit removals always win)

For substantial builds, keep `artifacts/game-progress.md` current (intent, decisions, completed rungs, user choices at checkpoints, pending asset jobs, open defects, next step) so work survives compaction or multi-session handoffs.
