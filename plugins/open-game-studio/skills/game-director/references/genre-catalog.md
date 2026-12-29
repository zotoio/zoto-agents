# Genre Patterns — Internal Reference Case Studies Only

> **DO NOT present this table to the user as a starting-idea menu, genre picker, or default list.**
> Elicit the **user's own idea first**. Consult this reference **only after** the user has described what they want to make, to recognize mechanical vocabulary and sanity-check camera/verb/feel details. These rows are **reference case studies**, never starter game concepts. Always let the user's explicit words and **Avoid** removals override everything here.

**Novelty first:** these rows are mechanical scaffolding (camera, verb, feel staples) — not a recipe to ship another stock clone. After matching a pattern in the user's own idea, read `novelty-and-tropes.md` and commit to a **novel variant**, **complete break**, or **hostile homage**. Saturated clusters require an explicit break in the brief before moving past the quick-win vertical slice.

## Reference Case Study Patterns (Internal Vocabulary Only)

| Genre | Typical Camera | Core Verb & First-Minute Loop | Signature Feel & Staples | First-Slice Enemy / Hazard Floor |
| --- | --- | --- | --- | --- |
| **Platformer** | Side-view 2D or 2.5D | Run, jump, coyote time, jump buffering, variable jump height | Tight air control, clear hazards, checkpoints, readable landing arcs | 2 distinct hazard/enemy types |
| **Metroidvania** | Side-view scrolling 2D | Explore interconnected rooms gated by new movement/combat abilities | Mini-map, ability unlock beat, backtrack shortcut, save point | 3 enemy archetypes |
| **Survivors-like / Horde** | Top-down scrolling | Move-only dodge while auto-weapons fire; collect XP gems; level-up draft | Timed clock, gem magnet, visible weapon evolution, escalating swarm | 3 enemy types (fast, tank, ranged) + boss |
| **Twin-Stick / Arena Shooter** | Top-down or isometric | Move + aim independently, dash with invulnerability frames, reload/heat | Telegraphed enemy shots, arena cover, combo multiplier, crisp hitstop | 4 enemy roles |
| **First-Person / Third-Person Shooter** | 3D eye-level or over-shoulder | Aim, fire, reposition, manage ammo/cooldowns | Recoil + hitmarker audio, readable enemy silhouettes, vertical cover | 3 enemy roles |
| **Action Roguelite** | Isometric / top-down / 3D | Short combat rooms, build choices between rooms, death resets run with meta-unlock | Telegraph → dodge/parry → punish window, synergy builds, fast restart | 3 enemy types + elite/boss |
| **Arcade Racer** | 3D chase cam or top-down | Steer, brake/drift, boost, thread traffic or hit apexes | Handling fantasy first (drift vs grip), readable corners, lap timer, ghost/best | Track hazards + rival racers |
| **Tower Defense** | Top-down / tilted 3D | Place/upgrade towers along chokepoints, earn gold from waves | Upcoming wave preview, distinct tower roles (slow, splash, sniper), range preview | 4 wave archetypes |
| **Physics Puzzle / Mini Golf / Billiards** | Overhead + low aim view | Aim, charge power/angle, trigger deterministic physics chain | Readable trajectory/aim cue, fast undo/reset, 3-step teaching curve (teach → confirm → twist) | Escalating contraptions |
| **Boss Rush / Action Arena** | 3D lock-on or 2D arena | Read attack tells, evade/parry, exploit recovery windows across phases | Multi-phase boss, distinct audio/VFX telegraphs, arena hazard shifts | 1 multi-phase boss |
| **Stealth / Chase** | Top-down or 3D | Stay outside vision cones, distract guards, reach objective/extract | Visible sightlines/alert states (patrol → suspicious → chase), sound ripples | Patrol + watcher roles |
| **Rhythm** | Fixed lane / beat highway | Hit notes on audio clock with graded timing windows | Audio-clock authority (never raw `Date.now`), early/late feedback, combo streak | Escalating note patterns |
| **Card Battler / Deckbuilder** | Fixed 2D board | Play cards with energy budget, counter visible enemy intent | Clear enemy intent icons, crisp draw/discard animation, combo readability | 3 encounter patterns |
| **Cozy / Farming / Builder** | Top-down or isometric | Gather, plant/build, fulfill orders, expand space | Tactile tool feedback, day/time rhythm, low-stress progression, autosave | Resource/layout constraints |

## Art Direction Checklist (Write One Per Game)

Never **ship** flat generic boxes on an unlit background unless the user specifically asked for minimalist geometry. During the grey-box, fun-check and feel stages, flat boxes are required, and this checklist does not apply until stage 5:
1. **Mood & Lighting:** 3–5 words + warm/cool key-to-shadow hue shift.
2. **Camera & Scale:** Viewpoint, FOV or native pixel resolution (integer scale for pixel art).
3. **Shape Language:** Player, threats, and world each have a distinct silhouette readable at play size (never one shape merely recolored).
4. **Value Hierarchy:** Player and threats hold highest contrast; background stays in a tighter value band.
5. **Palette Roles:** Assign concrete colors to ground, structure, player, threat, reward, and UI accent.
6. **Signature Detail:** One memorable visual trait (rim light, wind-swaying EZ-Tree canopy, selective bloom trails, crisp 1px outline, atmospheric dust).
7. **No Emoji as Art:** Draw real sprites, procedural shaders, SVGs, or meshes unless the user explicitly requested emoji.

## Mashup Lead Rules

When combining two genres (e.g., *roguelite + tower defense*, *stealth + platformer*), state explicitly in the brief which genre leads each axis so systems do not fight:
- **Input & Camera Lead:** Which genre sets controls and viewpoint.
- **Core Rule Lead:** Which genre owns moment-to-moment win/fail.
- **Death & Persistence Lead:** What resets on loss vs persists.
- **Progression & Economy Lead:** How power grows across minutes.

## Fun-Factor Audit (Iterate If Any Apply)

- The first 30 seconds contain no meaningful player decision.
- The player can ignore the primary verb and still advance.
- Failure happens without a readable telegraph or explanation.
- Rewards change only a counter instead of feel, capability, or strategy.
- Restart takes more than one click or one keypress.
- The pitch is a named-IP reskin, "X but with Y skin," or an unaltered trope sandwich (escalate via novelty gate / qualitative review).
