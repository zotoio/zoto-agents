# Wiring into Game Director

Use when: running a chain inside a `game-director` build, including its visual checkpoints.

1. After **user-first elicitation** (the user's own idea + quick-win core loop captured in `design/game-brief.md`, novelty path recorded, never a canned starter concept), orient on the graph (`cli.mjs graph` / `walk`) using intent, innovation, and focus. Novelty edge bias is on by default.
2. Run the `game-production` chain (fixture or live). `S02b_novelty_gate` forces clone-risk / novelty-path / break-strength decisions before the branch Choice.
3. When reuse signals set `escalateQualitativeReview` (including high clone-risk), call a **high-end** model for human-facing design review only. Do not dump token-heavy generation onto Opus/Astra, and do not spend art until novelty is cleared.
4. Persist optimizer memory under `artifacts/chain-memory.json` so token use improves organically across sessions.
5. At every visual checkpoint (post-Blender `<25k`-tri hero GLB turntable or post-Playwright 60 fps WebGL capture), run the cheap **Jev automated visual-QA gate** (`../ai-asset-pipeline/scripts/visual_qa_jev.py` / `d20-visual-qa` / MCP `d20_visual_qa`) before escalating to frontier qualitative review.
6. Continue phase skills from `game-director` / `d20-orchestrator` as usual.

## Script

```bash
node <plugin-root>/scripts/skill-chains/cli.mjs run --chain game-production --memory ./artifacts/chain-memory.json
```

Run `node <plugin-root>/scripts/skill-chains/cli.mjs --help` for flags.
