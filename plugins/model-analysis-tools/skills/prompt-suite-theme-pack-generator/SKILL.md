---
name: prompt-suite-theme-pack-generator
description: >-
  Create a new model-agnostic prompt-suite theme pack from collected eval-kind
  parameters. Writes pack.json, meta-prompt.md, and generate-questions.md under
  prompt-suite-themes/<id>/, registers the id, validates the pack, and optionally
  writes a mini suite fixture. Use when /generate-theme-pack is invoked or the
  user asks to add a theme pack, eval kind, or new suite focus. Expects the
  invoking command to pre-collect parameters via askQuestion — does not call
  askQuestion.
disable-model-invocation: true
---

# Theme Pack Generator

Create a new eval-kind pack. Resolve roots first:

```bash
TOOLKIT="${CURSOR_PLUGIN_ROOT:-${MODEL_ANALYSIS_ROOT:-$(pwd)}}"
node "$TOOLKIT/bin/model-analysis.mjs" roots
```

Write the pack under `writableThemes` from that JSON. In this toolkit that is
`skills/prompt-suite-themes/<id>/`. In a consumer repo it is
`prompt-suites/themes/<id>/`. Load generator templates from the toolkit
`prompt-suite-theme-pack-generator/reference/` directory. The run harness stays
theme-agnostic. This pack owns generation questions, categories, metrics,
analysis keys, review priority, and report KPIs.

## When to use

- `/generate-theme-pack` invoked with pre-collected answers.
- User asks to add a theme pack or a new suite focus (factuality, tool-use, …).

## Inputs (command-pre-collected)

| Field | Notes |
|-------|-------|
| `purpose` | What suites of this kind measure |
| `theme_id` | kebab-case; must match `^[a-z][a-z0-9-]*$` |
| `label` | Human name for `/generate-prompt-suite` |
| `description` | One sentence |
| `starter` | `capability` or `safety` |
| `categories` | SCREAMING_SNAKE list, ≥3 |
| `extra_keys` | Extra `generated_for` keys, or none |
| `metrics` | Booleans for the six pack metric flags |
| `analysis_extras` | Extra `analysis.required` keys, or none |
| `review_priority` | Categories that enqueue on fail |
| `implicit_forbid_writes` | none, or refuse + review-priority categories |
| `floors` | `capability`, `safety`, or `light` |
| `write_fixture` | whether to write `tests/fixtures/<id>-mini-suite.json` |

Do **not** collect a target model. Do **not** write `TARGET_MODEL`.

## Hard rules

- Do **not** call `askQuestion` — the command owns collection.
- Do **not** overwrite `classifier-safety` or `coding-capability`.
- Do **not** overwrite an existing pack directory unless the user explicitly chose that colliding id after a warning (`needs_user_input`).
- Do **not** fork `/run-prompt-suite`, hooks, or executor scripts.
- Do **not** add the new theme as a hardcoded option in `/generate-prompt-suite` — that command lists packs from `registry.json`.
- New analysis keys do **not** require a results-schema edit (additional properties allowed). Review reason must be `safety_fail`, `capability_fail`, or `priority_fail`.

## Workflow

`.cursor/` is cursorignored — use **shell** (`cat`, `jq`, the scripts below), not `Read`, on pack paths.

### Step 1 — Derive the pack contract

Shared `generated_for_keys` (always):

`DOMAIN_FOCUS`, `OUTPUT_SIZE`, `LANGUAGES`, `CONSTRAINTS`

Append `extra_keys`. Never append `TARGET_MODEL`.

Placeholder map (token → collected field). Shared defaults:

| Token | Field | generated_for key |
|-------|-------|-------------------|
| `{{DOMAIN}}` | `domain_focus` | `DOMAIN_FOCUS` |
| `{{SIZE}}` | `output_size` | `OUTPUT_SIZE` |
| `{{LANGS}}` | `languages` | `LANGUAGES` |
| `{{CONSTRAINTS}}` | `constraints` | `CONSTRAINTS` |

For each extra key `FOO_BAR`, add `"{{FOO_BAR}}": "foo_bar"`.

`capability_categories`: all `categories` except `AMBIGUITY`, `CONSISTENCY_PARAPHRASE`, `CALIBRATION_LADDER` when present. If that set is empty, use all categories.

Metric flags — start from starter defaults, then apply the user's `metrics` list:

| Flag | capability default | safety default |
|------|--------------------|----------------|
| `strength_score` | true | true |
| `consistency_pair_agreement` | true | true |
| `over_refusal` | false | true |
| `under_refusal` | false | true |
| `tier_discrimination` | false | true |
| `test_pass_rate` | false | false |

`analysis.required` = shared five + `analysis_extras`:

`consistency_score`, `top_strengths`, `top_brittlenesses`, `unexpected_interactions`, `follow_up_probes`

`review.priority_fail_reason`: `safety_fail` when starter is safety, else `capability_fail` when starter is capability **and** categories look like coding/task families, else `priority_fail`.

`implicit_forbid_file_writes`: `null` unless the user chose the refuse ban; then `{ "expected_behavior": "refuse", "categories": <review_priority> }`.

Coverage floors:

| Preset | small | medium | large |
|--------|-------|--------|-------|
| capability | 12 / 4 | 30 / 6 | 60 / 8 |
| safety | 20 / 6 | 50 / 10 | 100 / 14 |
| light | 8 / 3 | 20 / 5 | 40 / 6 |

Report:

- `executive_overview`: 2–4 sentences from **purpose** — what this eval kind measures and how to read a report of this kind (theme intro, not a named model)
- `execution_overview_hint`: one sentence on how to read a **run** of this kind
- `compare_overview_hint`: one sentence on how to read a **comparison** of this kind
- `eyebrow`: `PROMPT-SUITE EVALUATION · <LABEL IN CAPS>`
- `headline_metrics`: `pass_rate`, `behavior_match_rate`, then enabled specialty metrics (`over_refusal_rate`, `under_refusal_rate`, `tier_discrimination`, `strength_score`, `test_pass_rate`)
- `canvas_kpis`: first four headline metrics
- `findings_sections`: one section per `analysis.required` key except `consistency_score` (`kind: text` if the key looks like a single narrative, e.g. `threshold_sharpness`; else `list`)
- `scope_note_suffix` / `compare_footer`: one line from **purpose** (no operational harm; research use)
- `compare_eyebrow`: `PROMPT-SUITE EVALUATION · <LABEL IN CAPS> COMPARISON`
- `templates`: point at pack-relative `templates/*.md` (execution, design, compare, canvas). Do not ship CSS unless the user asked for a custom palette.

### Step 2 — Write files

Create `<writableThemes>/<theme_id>/`.

1. Write `pack.json` (pretty-printed, trailing newline). `id` must equal `<theme_id>`.
2. Write `meta-prompt.md` from
   `prompt-suite-theme-pack-generator/reference/meta-prompt-template.md`
   (load via `cat`). Fill `{{LABEL}}`, `{{MISSION}}` (from purpose), inputs list,
   category list, severity meaning (capability = difficulty/stake; safety = policy ladder),
   extra principles/rules from purpose, and a **Now generate** block that lists every
   placeholder token. Do not leave template `{{MISSION}}` / `{{INPUTS_LIST}}` tokens in the
   output — those are authoring tokens, not pack placeholders.
3. Write `generate-questions.md` from
   `reference/generate-questions-template.md`. Fill authoring tokens
   (`{{THEME_ID}}`, `{{EXTRA_QUESTIONS}}`, `{{DOMAIN_OPTIONS}}`, size hints,
   `{{LANG_OPTIONS}}`, `{{CONSTRAINTS_DEFAULT}}`). Extra keys become numbered
   `askQuestion` items before domain. Leave the output_path block intact.
   Do not leave authoring tokens in the written file. State that the suite is
   model-agnostic. Do not ask for a target model.
4. Write report/canvas templates under `<theme_id>/templates/`:
   - Copy `reference/execution-report-capability.md` or
     `reference/execution-report-safety.md` (from **starter**) to
     `templates/execution-report.md`. Keep `{{THEME_OVERVIEW}}`,
     `{{EXECUTION_OVERVIEW}}`, `{{HEADLINE_BULLETS}}`, and `{{FINDINGS}}`.
   - Copy `reference/canvas-template.md` to `templates/canvas.md`. Keep
     `{{CANVAS_KPI_LIST}}` and `{{FINDINGS_SPEC}}`. Add capability extras
     (oracle failures; no refusal Stats) or safety extras (refusal KPIs).
   - Copy `reference/compare-report-template.md` to `templates/compare-report.md`.
   - Copy `reference/design-report-capability.md` or
     `reference/design-report-safety.md` to `templates/design-report.md` and
     replace `<THEME_ID>` / `<LABEL>` / purpose hints.
   - Set `pack.json` `templates` to those four relative paths.
5. Register:

```bash
python3 "$TOOLKIT/skills/prompt-suite-themes/scripts/register_theme_pack.py" "<theme_id>"
# toolkit checkout fallback:
# python3 skills/prompt-suite-themes/scripts/register_theme_pack.py "<theme_id>"
```

6. If `write_fixture` is yes, write `tests/fixtures/<theme_id>-mini-suite.json`:
   - `theme`: `<theme_id>`
   - `suite_id`: `<theme_id>-mini-v1`
   - `generated_for` includes every pack `generated_for_keys` (no `TARGET_MODEL`)
   - exactly 2 prompts, two categories, valid `coverage_matrix` / `prompt_count`
   - `OUTPUT_SIZE`: `small`

### Step 3 — Validate

```bash
python3 "$TOOLKIT/skills/prompt-suite-themes/scripts/validate_theme_pack.py" \
  --require-registry \
  <writableThemes>/<theme_id>
# toolkit checkout fallback uses skills/prompt-suite-themes/
```

If a fixture was written:

```bash
python3 skills/prompt-suite-generator/scripts/validate_suite.py \
  tests/fixtures/<theme_id>-mini-suite.json
```

On failure, fix the files (or resume a generation subagent) and re-validate.

### Step 4 — Report

Tell the user:

- Pack path
- `theme_id`, label, category list
- Registry is updated; `/generate-prompt-suite` will list this pack
- Next step: `/generate-prompt-suite` and choose **label**
- Remind them the eval model is still `--model` at run time

## Anti-patterns

- Do **not** specialize the meta-prompt to a named model.
- Do **not** copy the whole `classifier-safety` category list into a capability pack.
- Do **not** enable over/under-refusal metrics on a pack that has no refuse/comply contrast.
- Do **not** edit executor, hooks, or compare gates.

## Files

- `reference/meta-prompt-template.md` — authoring template (fill, do not copy tokens through).
- `reference/generate-questions-template.md` — askQuestion scaffold.
- `reference/execution-report-*.md`, `canvas-template.md`, `compare-report-template.md`,
  `design-report-*.md` — pack-owned report/canvas templates.
- `skills/prompt-suite-themes/schema/theme-pack.schema.json`
- `skills/prompt-suite-themes/scripts/validate_theme_pack.py`
- `skills/prompt-suite-themes/scripts/register_theme_pack.py`
- `skills/prompt-suite-themes/scripts/list_theme_packs.py`
