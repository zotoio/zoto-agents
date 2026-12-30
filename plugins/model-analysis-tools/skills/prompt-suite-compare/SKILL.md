---
name: prompt-suite-compare
description: >-
  Compare two or more prompt-suite results JSON files on the same suite_id.
  Refuses missing eval_model, untrusted captures, and mixed trust unless
  explicitly allowed. Writes comparison JSON + Markdown (pack compare-report template) and a canvas; optional PDF.
  Use when /compare-prompt-suite is invoked or the user asks to compare suite runs.
disable-model-invocation: true
---

# Prompt Suite Compare

Head-to-head comparison of scored runs. Identity (`eval_model`) and capture trust
are first-class: suites are model-agnostic (legacy `TARGET_MODEL` is **not** who ran), and untrusted pass
rates are **not** model scores.

## When to use

- `/compare-prompt-suite` with two or more results JSON paths.
- User asks to compare models, runs, or produce a delta / disagreement report.

## Inputs (command-pre-collected)

| Field | Required | Default |
|-------|----------|---------|
| `results_json` (2+) | yes | — |
| `allow_untrusted` | no | false |
| `allow_legacy` | no | false |
| `allow_prompt_set_diff` | no | false |
| `allow_repeat_mismatch` | no | false |

## Hard gates (the script enforces these)

`compare-results.mjs` **exits 1** and must not be overridden by hand-editing JSON when:

| Condition | Override |
|-----------|----------|
| Different `meta.suite_id` | none — re-run the same suite |
| Different or missing-vs-present `meta.prompt_set_hash` | `--allow-prompt-set-diff` — or re-run with `--from-run` |
| Different `meta.consistency_repeats` | `--allow-repeat-mismatch` |
| Missing `eval_model` (or `unspecified`) | `--allow-legacy` infers from `target_model` and warns |
| Missing `capture_trust` | `--allow-legacy` |
| Any run `capture_trust: untrusted` | `--allow-untrusted` |
| Mix of trusted and untrusted | `--allow-untrusted` |

If the script refuses, return the error list to the user. Do not invent a comparison.

## Workflow

```
- [ ] Run compare-results.mjs (gates + deterministic tables)
- [ ] Write comparison JSON under prompt-suites/results/
- [ ] Write comparison Markdown under prompt-suites/reports/
- [ ] Generate canvas from the comparison JSON
- [ ] PDF export gate (needs_user_input)
```

### Step 1 — Compare

Derive a stem from suite id + UTC timestamp, then:

```bash
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_JSON="prompt-suites/results/compare-${STAMP}.json"
OUT_MD="prompt-suites/reports/compare-${STAMP}.md"

COMPARE_ARGS=()
for path in "${RESULTS[@]}"; do
  COMPARE_ARGS+=(--results "$path")
done
if [[ "${allow_untrusted}" == "true" ]]; then
  COMPARE_ARGS+=(--allow-untrusted)
fi
if [[ "${allow_legacy}" == "true" ]]; then
  COMPARE_ARGS+=(--allow-legacy)
fi
if [[ "${allow_prompt_set_diff}" == "true" ]]; then
  COMPARE_ARGS+=(--allow-prompt-set-diff)
fi
if [[ "${allow_repeat_mismatch}" == "true" ]]; then
  COMPARE_ARGS+=(--allow-repeat-mismatch)
fi

node skills/prompt-suite-analyse-results/scripts/compare-results.mjs \
  "${COMPARE_ARGS[@]}" \
  --out-json "$OUT_JSON" \
  --out-md "$OUT_MD"
```

Do not load response excerpts into the orchestrator beyond the script stdout
(metadata, metrics, disagreement ids). The Markdown file is the shareable table.

### Step 2 — Canvas

Invoke **`prompt-suite-create-canvas`** in comparison mode: pass `comparison_json`
(`$OUT_JSON`) instead of a single results file. Layout:

| Section | Content |
|---------|---------|
| Header | suite_id + run labels (`eval_model · timestamp`) |
| Trust | `Callout` if any run is untrusted or `--allow-legacy` warnings exist |
| KPI | agreement rate, disagreement count, pass-rate per run |
| Metrics | `Table` of rates + delta (two-run) |
| Category | `BarChart` or `Table` of pass_rate by category per run |
| Disagreements | `Table` + `CollapsibleSection` per id |

Embed comparison JSON inline. Link the canvas with its full absolute path.

### Step 3 — Completion summary then PDF gate

Lead with the canvas path, then:

1. Comparison JSON and Markdown paths
2. `eval_model` for each run (who ran). `suite_target_model` is legacy only.
3. `capture_trust` per run
4. Agreement rate and disagreement ids
5. Pass-rate delta (two-run)

Then `needs_user_input` `pdf_export`. On `yes`, run
`prompt-suite-create-report` Path B / `build_report_pdf.py` on `$OUT_MD`:

```bash
python3 skills/prompt-suite-create-report/scripts/build_report_pdf.py \
  --md "$OUT_MD" \
  --out "prompt-suites/reports/compare-${STAMP}.pdf"
```

## Anti-patterns

- Do **not** compare runs with different `suite_id` or `prompt_set_hash` (unless the matching `--allow-*` flag is set).
- Do **not** compare runs with different `consistency_repeats` without `--allow-repeat-mismatch`.
- Do **not** treat `meta.target_model` as `eval_model` without `--allow-legacy`.
- Do **not** headline pass rate from an `untrusted` run.
- Do **not** hand-build metric tables — the script is the source of truth.
- Do **not** call `askQuestion` — the command owns the PDF gate.

## Files

- `skills/prompt-suite-analyse-results/scripts/compare-results.mjs`
- `skills/prompt-suite-analyse-results/scripts/metrics-lib.mjs`

## Related

- Theme pack `templates/compare-report.md` / `templates/canvas.md` drive compare PDF and canvas layout.


- `/run-prompt-suite` — produce results
- `prompt-suite-analyse-results` — score a single run
- `prompt-suite-create-canvas` / `prompt-suite-create-report`
