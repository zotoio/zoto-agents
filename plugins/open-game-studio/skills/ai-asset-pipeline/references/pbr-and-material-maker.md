# PBR Textures and Material Maker

Use when: authoring seamless PBR textures, batch-exporting `.ptex` graphs, or painting 3D models.

`RodZill4/material-maker` (`bc8ed144`, MIT) authors seamless `.ptex` procedural PBR materials (albedo, normal, roughness, metallic, AO, height) and batch-exports headlessly:

```bash
material_maker --export -t "Godot 4" -o public/assets/textures/stone/ assets/materials/stone.ptex
```

- **Open trusted `.ptex` graphs only.** Stick to local authored files in automated runs.
- Colour spaces: albedo is `SRGBColorSpace`; normal, roughness, metallic and AO are `NoColorSpace`.

Export targets and the security audit (expression nodes, URL fetches, Windows CLI quirk): section 2 of `trellis-and-material-maker.md`.
