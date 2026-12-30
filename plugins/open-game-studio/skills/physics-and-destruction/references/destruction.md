# Destructible Props & Crash Pattern

Use when: props, vehicles or structures must break, fracture or throw debris.

For satisfying crashes and explosions without frame drops:

1. Represent the intact prop as a single rigid body with a simple box/convex collider and a damage threshold (or impact impulse threshold `impulse > breakImpulse`).
2. On break: remove the intact body/mesh, spawn 4–12 pre-authored chunk meshes with lightweight box/convex dynamic bodies inheriting the parent's velocity plus radial outward impulse + angular spin, and emit a typed `impact` event for `vfx-and-particles` (`three.quarks` dust/fire/sparks) and `audio-and-music` (`Tone.js` crash synth).
3. Cap active debris bodies (ring buffer / pool of 30–60 max) and fade/remove sleeping chunks after 3–6 seconds so physics cost stays flat.
