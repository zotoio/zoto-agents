---
name: z-botz-optimize-skills
description: "Run the botz-optimize-skills skill. Measure skill/MCP token and wall-time cost, then (after confirmation) consider an eval-proven cheaper skill at equal or higher quality."
---

# z-botz-optimize-skills

Convention wrapper for the `botz-optimize-skills` skill in this plugin. The
signed-off shortcut remains `/z-botz-optimize`. Analysis never starts generate
on its own.

## Usage

```
/z-botz-optimize-skills
/z-botz-optimize-skills botz-mcp
/z-botz-optimize-skills --since 7d
```

## Instructions

Load and follow the `botz-optimize-skills` skill (`skills/botz-optimize-skills/SKILL.md` in this plugin). Treat any text after the command as the user's request to that skill. Prefer `/z-botz-optimize` when the user already uses that signed-off name. Steps 1–6 stay read-only. Call `skill_evolve`, `skill_fork`, or `skill_request` only after the user confirms. Do not add behaviour the skill does not describe.
