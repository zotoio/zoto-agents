# Stack Selection

Use when: the user's idea is settled and you must choose the engine and libraries, or check whether a library can run on this machine.

## Check the computer, then pick two to four libraries

```bash
node <this-skill-dir>/scripts/probe_hardware.mjs          # system, GPU memory, Blender, Node, pnpm
node <this-skill-dir>/scripts/check_stack.mjs --list      # every library, with licence and hardware needs
node <this-skill-dir>/scripts/check_stack.mjs rapier three.quarks weedsjs --commercial
```

- **Pick by the game:** one library for the core action, one for the world, one for hits or light, and at most one unusual extra. The engine does not count. Ask first whether a few lines of your own code would do.
- **Tell the user what you left out** and why, in one line.
- `check_stack` prints **STOP** (cannot run here, or the picks clash), **ASK** (needs the user's yes: paid service, model licence, or running outside code), and **WARN**, plus the `three` version to use. Do not download anything while a STOP or an unanswered ASK remains.
- Pass `--commercial` if the game might ever earn money. Some models have their own licence, separate from the code.
- The probe cannot see the player's device. Set phone budgets from the brief.

## Engine selection rule of thumb

- Remote or shareable browser 2D → `engine-2d-phaser` (Phaser 4 + Tiled + Pixelorama)
- Remote or shareable browser 3D → `engine-3d-threejs` (Three.js + Rapier/Jolt + three.quarks + Tone.js)
- Desktop native, or deterministic video and cutscene rendering → `engine-native-godot-bevy` (Godot 4 with Jolt Physics, or Bevy for Rust ECS)

Find the specialist skill for each need in `skill-routing.md`.

## Discipline references (optional)

`gamedev-skills/awesome-gamedev-agent-skills` has 82 Apache-2.0 engine, discipline and genre reference skills (Godot, Unity, Unreal, Bevy, Phaser, Three.js, Ebitengine, Defold, LÖVE, pygame, Roblox). Reference individual discipline patterns when helpful, but **do not install its router or overwrite `AGENTS.md`** alongside Open Game Studio. `game-director` stays the single studio director.
