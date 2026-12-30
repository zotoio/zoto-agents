# Hero-Quality First-Person Viewmodels (Mandatory Gate)

Use when: the game shows first-person hands, arms, tools, weapons, or held objects.

> **All hands or objects held by users must be super high quality.**

Prioritize hero asset fidelity. Never ship placeholder boxes, capsules, or low-craft flat-shaded mitts.

- **Sculpted hands:** articulated palms, wrists, knuckles, and individual fingers built via the high-craft Blender/TRELLIS.2 hero pipeline, staying clean under LOD/triangle budgets with crisp silhouette bevels.
- **Hero PBR maps:** full albedo (`SRGBColorSpace`), normal, roughness, metallic, and AO maps (`NoColorSpace`) authored in Material Maker, Blender or TRELLIS.2, with close-up texel density sized for first-person inspection.
- **Asset QA gate:** pass the turntable contact-sheet check through `visual_qa_jev.py --mode asset` (`d20-visual-qa`), specifically inspecting fingers, grips, seams, surface response, and held-object contact points, before wiring into the viewmodel layer (`engine-3d-threejs`, `characters-and-animation`).

Full production gate (viewmodel layer, near plane, FOV, animation, mobile placement, LOD0): `../../game-director/references/production-gates.md`.

## Script

```bash
python3 <this-skill-dir>/scripts/visual_qa_jev.py --help
```
