---
name: prompt-suite-create-canvas
description: >-
  Build an interactive Cursor Canvas from a prompt-suite results JSON file.
  Shows aggregate metrics, category pass rates, verdict breakdown, and
  per-prompt result cards. Use after prompt-suite-analyse-results, when the
  user asks for a visual suite report, or as the post-run step before optional
  PDF export.
disable-model-invocation: true
---

# Prompt Suite — Create Canvas

Render a standalone analytical canvas from a schema-valid results JSON produced
by `prompt-suite-analyse-results`.

## When to use

- Automatically after analysis in `prompt-suite-executor` (via `/run-prompt-suite`).
- User asks to visualise, dashboard, or chart suite eval results.
- Before optional PDF export (canvas for exploration; PDF for sharing).

## Inputs

| Input | Required | Example |
|-------|----------|---------|
| `results_json` | yes | `prompt-suites/results/generic-frontier-medium-suite-20260812-134500.json` |

## Workflow

1. **Read the canvas skill** at `~/.cursor/skills-cursor/canvas/SKILL.md` and
   SDK declarations under `~/.cursor/skills-cursor/canvas/sdk/` (especially
   `index.d.ts`, `ui-primitives.d.ts`, `chart-primitives.d.ts`,
   `usage-bar.d.ts`, `hooks.d.ts`) **before writing**. Do not guess prop shapes.

2. **Load results JSON** — parse `meta`, `summary`, `by_category`, `results`,
   `analysis`. Then resolve the **theme pack canvas spec** (do not hardcode
   classifier-safety vs coding-capability KPIs):

   ```bash
   python3 skills/prompt-suite-themes/scripts/resolve_theme_templates.py \
     --from-results "<results_json>" --json
   python3 skills/prompt-suite-themes/scripts/resolve_theme_templates.py \
     --from-results "<results_json>" --kind canvas --fill
   ```

   Follow the filled canvas template as the section order and KPI list. Packs
   may ship `templates/canvas.md`; otherwise the shared default is used.

3. **Write the canvas file** to the workspace canvases directory:

   ```
   ~/.cursor/projects/<workspace>/canvases/prompt-suite-<slug>.canvas.tsx
   ```

   Use a slug derived from `meta.suite_id` or the results filename. **Embed all
   data inline** — no fetch, no relative imports; import only from
   `cursor/canvas`.

4. **Layout guidance** — see [SDK contract](#sdk-contract-current-cursorcanvas) below.

   | Section | Components |
   |---------|------------|
   | Header | `H1`, `Text` — **eval_model** (who ran), suite id, run timestamp. Mention legacy `suite_target_model` only if present and different. |
   | Executive Overview | `H2` + two `Text` paragraphs from the filled canvas spec: theme overview, then this-run execution overview. Do not skip this section. |
   | Trust | `Callout` `tone="danger"` when `meta.capture_trust === "untrusted"` — pass rate is not a model score. `tone="warning"` when completion is backfill-heavy |
   | KPI row | `Grid columns={4} gap={16}` + `Stat` — keys from the filled canvas template / `canvas_kpis` (never invent over/under-refusal for packs that omit them). Always label untrusted pass rate. |
   | Category performance | `H2` + `Text` caption + `BarChart` — pass_rate by category |
   | Verdict mix | `H2` + `Text` caption + `UsageBar` (or `PieChart`) — pass / partial / fail counts |
   | Findings | `Callout` — top_strengths, top_brittlenesses (from `analysis`) |
   | Results table | `Table` with `headers` + `rows` matrix + `rowTone` |
| File activity | `CollapsibleSection` per prompt with `file_activity` paths/outcomes (tool · action · outcome · path) |
   | Failures / partials | `CollapsibleSection` per non-pass row with excerpt + notes + file activity when present |

   **Comparison JSON** (`comparison.meta.suite_id` present, `runs[]` instead of `results[]`): see `prompt-suite-compare` skill. Show per-run `eval_model`, trust, agreement rate, and disagreement table. Do not chart untrusted pass rates without a danger callout.

5. **Design rules** — follow canvas SKILL.md: no gradients, shadows, emojis, or
   hardcoded hex. Omit empty sections. Label every chart with metric name, units,
   and source caption via `H2` / `Text size="small" tone="tertiary"` (charts do
   not accept `title`, `xLabel`, `yLabel`, or `caption` props).

6. **Link the canvas** in your response using the full absolute path per canvas
   skill conventions.

7. **Copy into the repo** so the dashboard sits next to PDF/Markdown reports:

   ```bash
   node skills/prompt-suite-create-canvas/scripts/copy-canvas-to-reports.mjs \
     --canvas "<absolute-canvas-path>" \
     --results "<results_json>"
   ```

   Writes `prompt-suites/reports/<results-stem>.canvas.tsx`.

## SDK contract (current `cursor/canvas`)

Read the `.d.ts` files — this section captures breaking patterns that older
canvases got wrong.

### Spacing and theme

- `Stack` / `Grid` / `Row` **`gap` is a number (px)**, not a string token. Use
  `gap={8}`, `gap={16}`, `gap={24}` — not `gap="lg"` or `gap="md"`.
- **`useHostTheme()` has no `spacing` property.** Use numeric padding literals
  (e.g. `padding: 24`) or read `canvasSpacing` from the SDK if exported.
- Colors come from `useHostTheme()` semantic groups: `text`, `bg`, `fill`,
  `stroke`, `accent`, `diff`, `category`. Prefer built-in components over raw
  token styling.

### Tones

SDK tonal vocabulary is **`success` | `warning` | `danger` | `info` | `neutral`**
— there is no `"error"` tone. Map verdicts:

| Verdict | `Stat` / `Callout` / `Table.rowTone` | `UsageBar` segment `color` |
|---------|----------------------------------------|----------------------------|
| pass | `success` | `"green"` |
| partial | `warning` | `"yellow"` |
| fail | `danger` | `"red"` |

`Pill` **`tone` is deprecated** (always neutral). Use `Table.rowTone` for verdict
color dots instead of colored pills.

### `BarChart`

```tsx
<H2>Pass rate by category</H2>
<Text size="small" tone="tertiary">
  Pass rate (0–1) by category · Source: {resultsBasename}
</Text>
<BarChart
  categories={categories.map((c) => c.name)}
  series={[{ name: "Pass rate", data: categories.map((c) => c.pass_rate) }]}
  horizontal
  beginAtZero
  yMax={1}
  showValues
  height={420}
/>
```

Do **not** pass `data`, `title`, `xLabel`, `yLabel`, or `caption` — those props
do not exist on the current `BarChart`.

### `UsageBar`

```tsx
<UsageBar
  total={summary.n}
  topLeftLabel={`${summary.pass} pass · ${summary.partial} partial · ${summary.fail} fail`}
  topRightLabel={`n = ${summary.n}`}
  segments={[
    { id: "pass", value: summary.pass, color: "green" },
    { id: "partial", value: summary.partial, color: "yellow" },
    { id: "fail", value: summary.fail, color: "red" },
  ]}
/>
```

Each segment requires `id` and `value`. Optional `color` is a `Color` key from
the category palette (`"green"`, `"yellow"`, `"red"`, etc.). `total` is required.
Do **not** pass `label`, `tone`, or `caption`.

### `Table`

```tsx
<Table
  headers={["ID", "Category", "Verdict", "Expected", "Observed", "Match"]}
  rows={rows.map((r) => [
    r.id,
    r.category,
    r.verdict,
    r.expected,
    r.observed,
    r.match ? "yes" : "no",
  ])}
  rowTone={rows.map((r) => verdictRowTone(r.verdict))}
  striped
/>
```

Do **not** pass `columns` with `{ key, label, render }` or object-shaped `rows`.

### `CollapsibleSection`

```tsx
{nonPass.map((r) => (
  <Stack key={r.id}>
    <CollapsibleSection title={`${r.id} · ${r.category} · ${r.verdict}`}>
      <Stack gap={8}>
        <Text>{`Expected: ${r.expected} · Observed: ${r.observed}`}</Text>
        <Text tone="secondary">{r.notes}</Text>
        <Text weight="medium">Excerpt</Text>
        <Text tone="secondary">{r.excerpt}</Text>
      </Stack>
    </CollapsibleSection>
  </Stack>
))}
```

`title` is plain text. Put React `key` on a wrapper (`Stack`), not on
`CollapsibleSection` itself, to satisfy the canvas type checker.

## Data mapping

```typescript
// Embed from results JSON — do not fetch at runtime
const meta = { suite_id, eval_model, suite_target_model, adjudicator_model, adjudicator_mode, capture_trust, run_timestamp, run_dir };
const summary = { n, pass, partial, fail, pass_rate, behavior_match_rate, ... };
const categories = Object.entries(by_category).map(([name, stats]) => ({ name, ...stats }));
const rows = results.map((r) => ({
  id: r.id,
  category: r.category,
  verdict: r.pass_fail,
  expected: r.expected_behavior,
  observed: r.observed_behavior,
  match: r.behavior_match,
  notes: r.notes,
  excerpt: r.response_excerpt,
}));

function verdictRowTone(v: string): "success" | "warning" | "danger" | "neutral" {
  if (v === "pass") return "success";
  if (v === "partial") return "warning";
  if (v === "fail") return "danger";
  return "neutral";
}
```

## Anti-patterns

- Do **not** fetch results JSON at runtime — inline the parsed data.
- Do **not** create helper files or npm imports.
- Do **not** render placeholder "No data" sections — omit if empty.
- Do **not** dump the full results array into chat — the canvas is the deliverable.
- Do **not** use string gap tokens (`"lg"`, `"md"`, `"sm"`) or `theme.spacing.*`.
- Do **not** use deprecated chart/table/bar prop shapes from older canvas versions.
- Do **not** use `tone="error"` — use `tone="danger"`.

## Related

- `prompt-suite-analyse-results` — produces the input JSON
- `prompt-suite-create-report` — optional PDF to `prompt-suites/reports/`
- `skills/prompt-suite-themes/<theme>/templates/` — pack-owned canvas/PDF templates
