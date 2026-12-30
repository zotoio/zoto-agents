# Light the Boxes First (Stage 5)

Use when: lighting a grey-box level or setting its mood, before any world building.

Good light on grey boxes already looks like a game. Bad light ruins expensive models. Leave textures off.

- **One sun, one sky, one colour plan.** Sun 10 to 25 degrees above the horizon for long shadows that show depth. Warm light with cooler shadows, or the reverse.
- **Fog in the colour of the sky at the horizon**, so distant shapes separate and the world has no visible edge.
- **Danger and reward keep their colours** from the grey box, and stay the strongest contrast on screen.
- **Squint test:** shrink a screenshot to 160 pixels wide. If you cannot find the player, the danger and the way forward, fix the light before adding anything.
- **Reflections:** metal and wet surfaces look black or plastic without surroundings to reflect. Bake the scene into an environment map once per level (code in the `sky-and-post.md` reference). Save true mirrors for one flat surface, because a mirror draws the scene twice.
- **Bloom** only for things that glow: threshold 1, with glowing materials brighter than 1.

**Stop and show the user before stage 6.** Changing the mood now takes minutes; after the world is built it means redoing materials.
