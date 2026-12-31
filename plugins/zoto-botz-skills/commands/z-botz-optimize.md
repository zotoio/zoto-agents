---
name: z-botz-optimize
description: "Measure skill/MCP token and wall-time cost, then (after confirmation) consider an eval-proven cheaper skill at equal or higher quality."
---

Repeated skill and MCP use burns tokens and wall time. This command measures
that cost and, only after you confirm, considers an eval-proven cheaper skill
at equal or higher quality. Quality is a floor.

# z-botz-optimize

Shortcut for the `botz-optimize-skills` skill in this plugin. Analysis never
starts generate on its own.

## Usage

```
/z-botz-optimize
/z-botz-optimize botz-mcp
/z-botz-optimize --since 7d
```

## Instructions

Load and follow the `botz-optimize-skills` skill (`skills/botz-optimize-skills/SKILL.md` in this plugin). Treat any text after the command as the user's request to that skill.

- No args: analyse local traces for the current session (widen to user-dir logs when needed).
- `[skill-name]`: analyse that skill.
- `--since 7d`: analyse the trailing 7-day local window.

You may delegate the analysis to `skill-optimizer-agent` when that agent is available. Steps 1–6 stay read-only. Call `skill_evolve`, `skill_fork`, or `skill_request` only after the user confirms. Do not add behaviour the skill does not describe.

## Nudges

Cursor `sessionEnd` and `sessionStart` hooks may suggest this command after usage thresholds. Those notices are advisory. Silence them with `BOTZ_OPT_NUDGE_DISABLED=true`, `.botz/policy.json` `"optimise_nudges": false`, or steering `"nudge_enable": false`. Thresholds: `BOTZ_OPT_NUDGE_LOADS` (default 5), `BOTZ_OPT_NUDGE_WEEKLY` (default 15), `BOTZ_OPT_NUDGE_DEBOUNCE_HOURS` (default 48).

## Related

- Skill: `botz-optimize-skills`
- Agent: `skill-optimizer-agent`
- MCP server: `botz` (`https://mcp.botz.ai/mcp`, OAuth)
