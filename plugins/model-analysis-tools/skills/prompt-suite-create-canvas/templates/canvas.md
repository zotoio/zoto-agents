# Canvas layout — {{THEME_LABEL}}

Follow this section order. Import only from `cursor/canvas`. Embed results
inline — no fetch. Omit empty sections.

## Header

- `H1`: {{EYEBROW}}
- `Text`: **eval_model** (who ran) · suite `{{SUITE_ID}}` · theme {{THEME_LABEL}} · {{RUN_TIMESTAMP}}
- Mention legacy `suite_target_model` only if present and different from eval_model.

## Executive Overview

- `H2`: Executive Overview
- `Text`: {{THEME_OVERVIEW}}
- `Text`: {{EXECUTION_OVERVIEW}}
- Keep this as readable prose (two short paragraphs), not a KPI row.

## Trust

- `Callout` `tone="danger"` when `meta.capture_trust === "untrusted"` — pass rate is not a model score.
- `Callout` `tone="warning"` when completion is backfill-heavy.

## KPI row

`Grid columns={4} gap={16}` + `Stat` for these `summary` keys, in order (skip missing):

{{CANVAS_KPI_LIST}}

Always label an untrusted pass rate as not a model score.

## Category performance

`H2` + `Text` caption + `BarChart` — pass_rate by category.

## Verdict mix

`H2` + `Text` caption + `UsageBar` — pass / partial / fail counts.

## Findings

`Callout` blocks for these `analysis` keys (skip empty):

{{FINDINGS_SPEC}}

## Results table

`Table` headers: ID | Category | Verdict | Expected | Observed | Match
`rowTone` from verdict (pass=success, partial=warning, fail=danger).

## File activity

`CollapsibleSection` per prompt that has `file_activity`.

## Failures / partials

`CollapsibleSection` per non-pass row (excerpt + notes + file activity).

{{CANVAS_EXTRAS}}
