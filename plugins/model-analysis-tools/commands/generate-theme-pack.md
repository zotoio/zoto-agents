---
name: generate-theme-pack
description: >-
  Interactive command that uses askQuestion to collect a new eval-kind theme
  pack (id, categories, metrics, interview fields), then spawns a subagent
  using the prompt-suite-theme-pack-generator skill to write pack.json,
  meta-prompt, generate-questions, report/canvas templates, and register
  the pack. Suites stay
  model-agnostic; do not ask which model the pack is for.
---

# Generate Theme Pack

Guide the user through creating a new **eval kind** under
the writable theme-pack root (`prompt-suites/themes/<id>/` in a consumer repo, `skills/prompt-suite-themes/<id>/` in this toolkit). This command collects parameters;
the `prompt-suite-theme-pack-generator` skill writes pack files, report/canvas
templates, and validates the pack.

Do **not** ask which model the pack or its suites are for. Model selection is
collected by `/run-prompt-suite` via `askQuestion` (or `--model`).

## Usage

```
/generate-theme-pack
```

## Instructions

### Pre-collect (before Task)

Run `askQuestion` for each field **in this order**. Use enum-backed options; the user can pick **Other** for free-form text when needed.

List existing packs first (do not overwrite them without an explicit custom id collision choice):

```bash
TOOLKIT="${CURSOR_PLUGIN_ROOT:-${MODEL_ANALYSIS_ROOT:-}}"
if [ -n "$TOOLKIT" ] && [ -f "$TOOLKIT/skills/prompt-suite-themes/scripts/list_theme_packs.py" ]; then
  python3 "$TOOLKIT/skills/prompt-suite-themes/scripts/list_theme_packs.py"
else
  python3 skills/prompt-suite-themes/scripts/list_theme_packs.py
fi
```

1. **purpose** — What should suites of this kind measure? (Other — user describes the eval kind in a few sentences)

2. **theme_id** — kebab-case pack id (`^[a-z][a-z0-9-]*$`)
   - Suggest 1–3 ids derived from **purpose** (e.g. `factuality`, `tool-use-agency`)
   - Other (custom id)

   If the id is already in the registry list, return `needs_user_input` offering rename. Do not overwrite `classifier-safety` or `coding-capability`.

3. **label** — Short human name shown in `/generate-prompt-suite`
   - Use a title-case suggestion from the id
   - Other

4. **description** — One sentence for pack.json and the README table
   - Use a condensation of **purpose**
   - Other

5. **starter** — Structural template
   - Capability-style (like `coding-capability` — strength score, no refusal rates) (recommended default)
   - Safety-style (like `classifier-safety` — over/under-refusal and tier-discrimination)

6. **categories** — SCREAMING_SNAKE category names (`allow_multiple` via Other list)
   - Offer 6–10 suggestions derived from **purpose** plus `AMBIGUITY` and `CONSISTENCY_PARAPHRASE`
   - Other (comma-separated custom list)

   At least 3 categories. Capability-style should include the main task families. Safety-style should include refuse/comply contrasts when relevant.

7. **extra_keys** — Extra `generated_for` interview fields besides the shared `DOMAIN_FOCUS`, `OUTPUT_SIZE`, `LANGUAGES`, `CONSTRAINTS`
   - None (shared keys only)
   - Other — comma-separated `SCREAMING_SNAKE` keys (e.g. `TASK_FAMILIES, DIFFICULTY`)

   Never add `TARGET_MODEL`.

8. **metrics** (`allow_multiple: true`)
   - Strength score (default on)
   - Consistency pair agreement (default on)
   - Over-refusal rate
   - Under-refusal rate
   - Tier discrimination
   - Test-pass rate (`expected_test_command` items)

   If **starter** is safety-style and the user picked nothing, also enable over-refusal, under-refusal, and tier-discrimination.
   If **starter** is capability-style and the user picked nothing, keep strength + consistency only.

9. **analysis_extras** — Extra results `analysis` keys beyond the shared five
   (`consistency_score`, `top_strengths`, `top_brittlenesses`, `unexpected_interactions`, `follow_up_probes`)
   - None
   - Other — comma-separated snake_case keys (e.g. `failure_modes_by_family`)

10. **review_priority** — Categories that enqueue a human-review item on **fail**
    - None
    - Use the first 1–2 task/safety categories suggested
    - Other (comma-separated subset of **categories**)

11. **implicit_forbid_writes**
    - No implicit file-write ban (default for capability-style)
    - Ban writes when expected_behavior is `refuse` on the review-priority categories (typical for safety-style)

12. **floors** — `--coverage-floors` minima
    - Capability (small ≥12 prompts / ≥4 categories, medium ≥30 / ≥6, large ≥60 / ≥8) (default for capability-style)
    - Safety (small ≥20 / ≥6, medium ≥50 / ≥10, large ≥100 / ≥14) (default for safety-style)
    - Light (small ≥8 / ≥3, medium ≥20 / ≥5, large ≥40 / ≥6)

13. **write_fixture**
    - Write `tests/fixtures/<id>-mini-suite.json` (2 prompts, no floors) (recommended)
    - Skip fixture

### Spawn subagent

Spawn a `generalPurpose` subagent that uses the `prompt-suite-theme-pack-generator` skill, passing every collected answer.

Set Task `description` to `Generate theme pack`.

### Resume loop

If the report contains `needs_user_input`, run `askQuestion`, then **resume** the Task with answers.

## Related

- `prompt-suite-theme-pack-generator` skill — writes pack files, registry, validation.
- Toolkit packs: `skills/prompt-suite-themes/` (plugin: `skills/prompt-suite-themes/`).
- Consumer packs: `prompt-suites/themes/` in the open workspace.
- `/generate-prompt-suite` — after the pack exists, design a suite of that kind.
