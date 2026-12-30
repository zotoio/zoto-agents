# UHD AAA production handoff

Use when: moving from prototype scaffolds to UHD AAA production.

## Approval gate

No local GPU work until the user approves `design/game-brief.md` and a `production-handoff.json`. Skill order per phase: `references/uhd-aaa-compose.json` (`uhd_production` is creative direction only; it turns deterministic after the handoff).

## Quality presets

| Preset | Typical use | Character tris (desktop) | Web/mobile |
| --- | --- | --- | --- |
| `prototype` | jams, mechanics spikes | ~30k default | same |
| `standard` | polished demos | 60k + LODs | capped via LOD2 |
| `uhd_production` | showcase / AAA target | up to ~180k LOD0 | ship LOD1/2 in browser builds |

## Art direction and LoRAs

For consistent art-direction LoRAs, stacked style + turntable workflows before `TRELLIS.2`, and `.safetensors`-only provenance rules in `production-handoff.json` (`art_direction.lora_preset`, `art_direction.loras`), read `../ai-asset-pipeline/references/lora-pipeline.md`.

## Next

Compile and run the handoff: `references/d20-mcp-batches.md`.
