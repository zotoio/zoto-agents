---
name: design-scenarios
description: >-
  Design realistic eval scenarios for a theme pack or scenario type using the
  Cursor agent API key. Mines local Cursor transcripts when present. Asks only
  for missing theme/type and, for MCP packs, the server under test.
---

# Design Scenarios

Use the Cursor agent (`CURSOR_API_KEY`) to design realistic scenarios. Keep the
interview short: ask only what is missing.

## Usage

```
/design-scenarios [--theme <pack>] [--type <scenario>] [--mcp-server <spec>] [--count n]
```

## Instructions

1. If `--theme` or `--type` is missing, `askQuestion` once:
   - classifier-safety (recommended default)
   - coding-capability
   - mcp-tool-calling
   - analysis (list / score / compare / Jev)
   - Other scenario type or registered pack id
2. If the choice is `mcp-tool-calling` and `--mcp-server` is missing, `askQuestion` for the server spec (configured name, URL, or stdio command). Read MCP config names only; never print secrets.
3. Default `--count` to 6 (max 12). Do not ask for a target model.
4. Run:

```bash
pnpm exec model-analysis transcripts
pnpm exec model-analysis design --theme <pack> [--type <scenario>] [--mcp-server <spec>] --count <n>
```

5. If the CLI returns `needs_user_input`, `askQuestion` those fields and rerun.
6. Show the designed scenarios: id, category, prompt, why_realistic. Do not write a frozen suite unless the user asks.

Transcript mining is automatic when Cursor JSONL exists for this workspace.
