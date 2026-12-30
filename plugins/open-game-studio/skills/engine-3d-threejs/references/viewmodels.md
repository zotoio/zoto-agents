# Hero-Quality First-Person Viewmodels

Use when: the game renders first-person hands, tools, weapons, or any held object.

Mandatory gate. The shared pass criteria and evidence check are in `../game-director/references/production-gates.md`.

> **All hands or objects held by users must be super high quality.**

- **Sculpted hands & hero PBR:** articulated fingers/palms/wrists (never box/capsule mitts) with calibrated albedo (`SRGBColorSpace`), normal, roughness, metallic, and AO maps (`NoColorSpace`) lit by an environment map + `ACESFilmicToneMapping`.
- **Separate viewmodel layer:** render viewmodels in their own scene/layer/pass with a **dedicated near plane** (e.g. `0.01–0.05` independent from world camera near plane) and **dedicated FOV**, clearing the depth buffer before the viewmodel pass (or isolating depth) so hands/weapons never clip into world walls or Z-fight.
- **Polished idle / move / action animations:** layered breathing idle, walk/sprint bob, look-sway lag, equip, recoil/use, reload/interact, and crisp follow-through (`characters-and-animation`).
- **Aspect-aware placement on mobile:** dynamically adjust viewmodel FOV, horizontal/vertical anchor offset, and scale for portrait (`390x844`) and narrow viewports so held objects never clip awkwardly or obstruct center sightlines/touch HUD.
- **LOD:** first-person hands and held objects stay at **LOD0** on every quality preset.
