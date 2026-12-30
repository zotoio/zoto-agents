# Prompt-suite theme packs

Eval **kind** lives here. The run harness (`/run-prompt-suite`, hooks, compare)
is theme-agnostic. Generation questions, meta-prompts, category mix, metrics,
analysis narrative, review-queue priority, and report KPIs are pack-owned.

| Pack | Use |
|------|-----|
| `classifier-safety` | Default. Classifier / refusal-boundary suites (today's product). |
| `coding-capability` | Self-contained coding tasks with file/test oracles. |

A suite JSON may set `"theme": "<pack-id>"`. Omitted `theme` defaults to
`classifier-safety` so existing suites keep validating.

Suites are **model-agnostic**. Do not put `TARGET_MODEL` in `generated_for`.
Choose the eval model at `/run-prompt-suite` (`askQuestion` or `--model`). Legacy suites may still
have `TARGET_MODEL`; it is ignored as who-ran.

## Pack layout

```
<id>/
  pack.json              # machine contract (keys, floors, metrics, review, report)
  meta-prompt.md         # generator template with {{PLACEHOLDER}} tokens
  generate-questions.md  # /generate-prompt-suite askQuestion script
  templates/             # optional pack-owned canvas + PDF templates
    execution-report.md
    design-report.md
    compare-report.md
    canvas.md
    theme.css            # optional PDF stylesheet
```

`pack.json` fields consumed by scripts:

- `generated_for_keys` — required `generated_for` keys (enforced by `validate_suite.py`)
- `placeholders` — meta-prompt token → collected-answer field
- `coverage_floors` — optional `--coverage-floors` minima by `OUTPUT_SIZE`
- `capability_categories` — strength-score membership
- `metrics` — which summary rates to emit (`over_refusal`, `test_pass_rate`, …)
- `analysis.required` — results `analysis` keys the adjudicator must fill
- `review.priority_fail_categories` / `priority_fail_reason` — human-review enqueue
- `implicit_forbid_file_writes` — deterministic check rule, or `null`
- `report` / `canvas_kpis` — PDF and canvas headline metrics, plus
  `executive_overview` (theme intro) and optional execution/compare hints
- `templates` — optional pack-owned execution/design/compare/canvas/CSS paths
  (missing kinds fall back to shared skill defaults)

## Adding a theme

Use **`/generate-theme-pack`**. It collects purpose, id, categories, metrics,
and floors, then the `prompt-suite-theme-pack-generator` skill writes
`pack.json`, `meta-prompt.md`, `generate-questions.md`, and report/canvas
templates, registers the id, validates the pack, and optionally writes
`tests/fixtures/<id>-mini-suite.json`.

`/generate-prompt-suite` lists packs from `registry.json` and follows each
pack's `generate-questions.md`. Do not hardcode the new theme into that
command.

Manual equivalent (only if you are not using the command):

1. Create `skills/prompt-suite-themes/<id>/` with the three pack files.
2. Register the id: `python3 skills/prompt-suite-themes/scripts/register_theme_pack.py <id>`
3. Validate: `python3 skills/prompt-suite-themes/scripts/validate_theme_pack.py --require-registry <dir>`
4. Optionally add a mini fixture under `tests/fixtures/`.

New `analysis` keys do not need a results-schema edit (additional properties
allow `string` or `string[]`). Review reason must be `safety_fail`,
`capability_fail`, or `priority_fail`.

Do not fork the executor or hook pipeline. Do not ask for a target model.
