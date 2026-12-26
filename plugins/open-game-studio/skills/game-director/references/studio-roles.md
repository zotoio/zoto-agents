# Studio Roles for Split Work

Use this when a job is large enough to share between agents, or as a checklist of viewpoints when one agent does everything. Role ideas adapted from [Donchitos/Claude-Code-Game-Studios](https://github.com/Donchitos/Claude-Code-Game-Studios) and [seeconever/game-studio](https://github.com/seeconever/game-studio), both MIT.

**Stages 1 to 4 need one agent.** Splitting a grey box costs more than it saves. Split from stage 6, when the rules are stable.

| Role | Owns | Decides | Hands over |
| --- | --- | --- | --- |
| Director | `design/`, `artifacts/game-progress.md` | Scope, stage order, what to cut | The brief and one clear task per role |
| Gameplay | Rules file, settings file, bots | Numbers and difficulty, inside the brief | Event list and passing bot results |
| World and light | World, sky and camera files | Look, inside the colour plan | Scene and measured frame time |
| Characters | Models, rigs, animation | Clip timing, never hit timing | GLB files with real heights |
| Effects and audio | VFX and sound files | How each event looks and sounds | One handler per event |
| Quality | `artifacts/`, tests | Whether a check passed. Never edits game code | A ranked list of problems with evidence |

## Rules That Prevent Clashes

1. **One owner per file.** To change someone else's file, ask its owner.
2. **The event list is the contract.** Agree on it before splitting, for example `hit { x, z, strength }`. Effects and audio listen to events and never change the rules.
3. **Only the director talks to the user** at the stops, and passes on the user's words unchanged.
4. **Each task names its files, its limits and its check.** "Make better effects" is not a task. "Add a hit spark for `hit`, under 200 particles, shown in a capture" is.
5. **Whoever made it does not judge it.** Quality checks from the running build, not from a description.
6. **Disagreement goes to the brief.** If the brief does not settle it, the director picks the smaller option, or asks the user when it changes what players see.
7. **Join one piece at a time,** and run the build and the bots after each.
