# 10-Category 3D Visual Scorecard

Score each category `0`–`3` from actual desktop and mobile active-play captures plus canvas-inspector metrics (`drawCalls`, `triangles`, luminance/variance, zero console/page errors):

- `0` = broken / missing / blank
- `1` = prototype placeholder (bare untextured primitives, flat ambient, stat-card HUD)
- `2` = solid authored quality (readable silhouettes, coherent lighting, intentional materials, responsive UI)
- `3` = showcase polish (layered detail, atmospheric depth, crisp motion/VFX timing, cohesive UI)

**Premium / release-ready bar:** no category below `2`, overall average `>= 2.3`.

| # | Category | What to Inspect in Captures |
| --- | --- | --- |
| 1 | **Silhouette & Readability** | Hero, enemies, interactables, and hazards separate cleanly from the ground at gameplay camera distance. |
| 2 | **World & Environment Depth** | Grounded arena/level geometry, landmarks, foliage/props, sky/horizon depth — no floating empty plane. |
| 3 | **Lighting & Shadows** | Clear key-light direction, warm/cool value contrast, properly sized shadow frustum with no clipping seams. |
| 4 | **Materials & Surface Response** | Varied roughness/metalness, valid sRGB albedo vs linear data maps, env-map reflections without blown-out whites. |
| 5 | **Color & Composition** | Cohesive palette with assigned roles (ground/structure/player/threat/reward); eye naturally finds next decision. |
| 6 | **Animation & Motion** | Smooth locomotion/turn lean, anticipation/follow-through, no foot sliding or T-pose pops (verified via motion sequence); for first-person viewmodels, polished idle/move/action animations. |
| 7 | **VFX & Impact Feedback** | Layered anticipation → impact → aftermath bursts, trails, hitstop, subtle camera trauma without obscuring threats. |
| 8 | **UI & HUD Cohesion** | Authored meters/clusters matched to game theme, no generic stat cards, zero overlap or clipped text on mobile/desktop; persistent Help Codex reachable & clean. |
| 9 | **Camera & Framing** | Clear sightline ahead of movement, smooth damping, responsive aspect ratio on wide desktop and narrow portrait mobile; separate viewmodel layer (dedicated near plane & FOV, aspect-aware mobile placement, zero wall clipping) when hands/held objects exist. |
| 10 | **Technical & Perf Health** | Zero console/page/network errors, non-blank varied pixels, draw calls & triangles within target budget. |
