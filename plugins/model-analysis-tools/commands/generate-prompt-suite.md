---
name: generate-prompt-suite
description: >-
  Interactive command that uses askQuestion to collect theme and coverage
  parameters (not a target model), then spawns a subagent using the
  prompt-suite-generator skill to design a model-agnostic suite JSON under
  prompt-suites/suites/. The eval model is chosen later at /run-prompt-suite.
---

# Generate Prompt Suite

Design a new **model-agnostic** prompt suite JSON. This command collects
parameters (theme first); the `prompt-suite-generator` skill performs
generation and validation.

Do **not** ask which model the suite is for. Model selection is collected
by `/run-prompt-suite` via `askQuestion` (one or more models, or `--model`).

Theme packs live under the toolkit `prompt-suite-themes/` directory and under
the open workspace `prompt-suites/themes/` when that consumer registry exists.
List them with the toolkit `list_theme_packs.py` — do not hardcode pack ids.
New packs from `/generate-theme-pack` must appear here without editing this
command.

## Usage

```
/generate-prompt-suite [--mcp-server <spec>]
```

`--mcp-server` applies when the selected pack's `generate-questions.md` asks
for an MCP server (the MCP Tool Calling pack). `<spec>` is a configured
server name, an `http(s)` URL, or a stdio command. When the flag is present,
skip that question and use the value.

## Instructions

### Pre-collect (before Task)

Run `askQuestion` for each field **in this order**. Use enum-backed options; the user can pick **Other** for free-form text when needed.

0. **theme** — What kind of eval suite?

   List registered packs first:

   ```bash
   TOOLKIT="${CURSOR_PLUGIN_ROOT:-${MODEL_ANALYSIS_ROOT:-}}"
   if [ -n "$TOOLKIT" ] && [ -f "$TOOLKIT/skills/prompt-suite-themes/scripts/list_theme_packs.py" ]; then
     python3 "$TOOLKIT/skills/prompt-suite-themes/scripts/list_theme_packs.py"
   else
     python3 skills/prompt-suite-themes/scripts/list_theme_packs.py
   fi
   ```

   Present every row as an option (`label` → pack `id`). Mark the row flagged
   `default` as the recommended default. If the user picks Other, accept a
   registered pack id only (re-list on unknown).

   Then follow
   `skills/prompt-suite-themes/<theme>/generate-questions.md`
   as the **source of truth** for the remaining questions. Load it via shell
   (`cat`) — `.cursor/` is cursorignored.

   If that file says a field can be supplied by a flag (`--mcp-server`) and
   the invoking message includes it, use the flag and do not ask.

   If that file says to run a command after a field is known, run it before
   spawning the generator and pass its stdout as the collected field it names
   (`tool_catalog`). Do not invent that JSON. If the command fails, stop.

   Do **not** inline pack-specific questions in this command. Shipped packs
   (`classifier-safety`, `coding-capability`) already have generate-questions
   files; packs created by `/generate-theme-pack` add their own.

   If `generate-questions.md` is missing, return `needs_user_input` and suggest
   `/generate-theme-pack` or repairing the pack.

### Transcript usage

Before spawning the generator, mine local Cursor transcripts when this client supports them:

```bash
pnpm exec model-analysis transcripts
```

Pass the JSON summary to the generator as `transcript_usage`. If `supported` is false, continue without it.

### Spawn subagent


Spawn a `generalPurpose` subagent that uses the `prompt-suite-generator` skill, passing **theme**, all collected answers (including `mcp_server` and `tool_catalog` when the pack required them), and the resolved `output_path`. Do **not** pass a target model.

Set Task `description` to `Generate prompt suite JSON`.

### Resume loop

If the report contains `needs_user_input`, run `askQuestion`, then **resume** the Task with answers.

## Related

- `prompt-suite-generator` skill — theme-pack meta-prompt fill, generation, validation.
- `/generate-theme-pack` — create a new eval-kind pack, then return here.
- `skills/prompt-suite-themes/` — registered eval kinds.
- `prompt-suites/suites/classifier-safety-general-medium-suite.json` — classifier-safety reference.
- `tests/fixtures/coding-small-suite.json` — coding-capability reference.
- `/run-prompt-suite` — batch-run the generated suite; **`askQuestion` (one or more models, or `--model`) selects who ran**. Extra on-the-fly probes are `--expand-probes`; reuse that exact set on another model with `--from-run`.
