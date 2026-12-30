# Jev Automated Visual-QA Gate (Mandatory)

Use when: a GLB and turntable have been exported, or gameplay frames need checking.

Run the gate (`scripts/visual_qa_jev.py`, `d20-visual-qa`, MCP `d20_visual_qa`) automatically after **every** GLB + turntable export, **before** spending frontier tokens or waiting on manual review.

It compares the turntable contact sheet against the locked style reference (e.g. `org1.jpg`) and verifies `<25k` tris, returning structured JSON (`pass`, `score`, `findings`, `fix_instructions`) that flags decimation holes/pinches, texture speckles, floating or unparented props, silhouette drift, or off-palette materials.

If `pass` is `false`, apply `fix_instructions` and re-run until green before escalating to a frontier model or human review.

It reads `JEV_API_KEY` from the environment only. Use `--dry-run` or `--mock` in CI.

Modes, rubric ids, exit codes and the gameplay gate: `visual-qa-and-workflows.md`. Evidence manifest and Jev checkpoints across the studio: `../../game-director/references/evidence-and-qa.md`.

## Script

```bash
python3 <this-skill-dir>/scripts/visual_qa_jev.py \
  --mode asset --style-ref design/org1.jpg \
  --candidate turntable=artifacts/hero-assets/hero_unit/hero_unit_turntable_sheet.png \
  --glb artifacts/hero-assets/hero_unit/hero_unit_final.glb --max-tris 24999
```

Run with `--help` for all options.
