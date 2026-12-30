---
name: compare-prompt-suite
description: >-
  Thin entrypoint that parses two or more results JSON paths and optional trust
  flags, then runs the prompt-suite-compare skill to produce a comparison JSON,
  Markdown report, canvas, and optional PDF.
---

# Compare Prompt Suite

Compare two (or more) scored suite runs. This command parses invocation arguments
and delegates to the **`prompt-suite-compare`** skill.

## Usage

```
/compare-prompt-suite <results-a.json> <results-b.json> [--allow-untrusted] [--allow-legacy] [--allow-prompt-set-diff] [--allow-repeat-mismatch]
```

| Argument | Required | Default |
|----------|----------|---------|
| Two or more results JSON paths | yes | — |
| `--allow-untrusted` | no | refuse untrusted / mixed-trust runs |
| `--allow-legacy` | no | refuse files missing `eval_model` or `capture_trust` |
| `--allow-prompt-set-diff` | no | refuse mismatched or missing-vs-present `prompt_set_hash` |
| `--allow-repeat-mismatch` | no | refuse different `consistency_repeats` |

Paths are relative to the repository root unless absolute.

## Instructions

### Parse invocation

From the user's message, extract:

1. **`results_json` list** — every path ending in `.json` that is a results file (not a suite). Require ≥2.
2. **`allow_untrusted`** — true if `--allow-untrusted` is present
3. **`allow_legacy`** — true if `--allow-legacy` is present
4. **`allow_prompt_set_diff`** — true if `--allow-prompt-set-diff` is present
5. **`allow_repeat_mismatch`** — true if `--allow-repeat-mismatch` is present

If fewer than two paths are given, return `needs_user_input` offering recent files under `prompt-suites/results/`.

### Spawn comparer

Spawn a `generalPurpose` subagent that uses the **`prompt-suite-compare`** skill,
passing the results paths and flags.

Set Task `description` to `Compare prompt suite results`.

### Present results before PDF gate

When the skill returns `needs_user_input` for `pdf_export`:

1. **First**, relay the comparison summary (canvas path first, then agreement rate, disagreements, identity/trust).
2. **Then** run `askQuestion` for PDF export.

| Question id | Prompt | Options |
|-------------|--------|---------|
| `pdf_export` | Generate a professional PDF comparison report? | `yes` — run prompt-suite-create-report Path B on the comparison Markdown · `no` — skip |

## Related

- `prompt-suite-compare` skill
- `prompt-suite-analyse-results` — produces results JSON
- `/run-prompt-suite` — produce a new run to compare
