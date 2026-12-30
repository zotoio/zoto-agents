# CONVENTIONS — prompt-suite report format

Reference for the frontmatter keys, prompt-card schema, badge tokens, the
`card-fields` directive, and standard metric definitions. Read this when filling
`templates/report_template.md`.

## Contents
- [Cover frontmatter](#cover-frontmatter)
- [Body structure](#body-structure)
- [Prompt cards](#prompt-cards)
- [The card-fields directive](#the-card-fields-directive)
- [Badge tokens](#badge-tokens)
- [Standard categories](#standard-categories)
- [Severity scale](#severity-scale)
- [Verdict scale (execution reports)](#verdict-scale)
- [Metric definitions](#metric-definitions)
- [Build & customise](#build--customise)

## Cover frontmatter
A leading `--- ... ---` block sets the cover and running header/footer. All keys optional.

| Key | Renders as |
|---|---|
| `eyebrow` | Small uppercase label above the title |
| `title` | Large cover title |
| `subtitle` | One-line subject under the title (Markdown inline OK) |
| `header` | Centred running header on every page (defaults to `title`) |
| `date` | Convenience value; also the default `footer_left` |
| `footer_left`, `footer_right` | Footer corners (centre is always `Page X of Y`) |
| `scope_note` | Highlighted box at the bottom of the cover |
| `meta:` | A list of `- Key: Value` rows shown as the cover metadata table |

Inline Markdown works in `subtitle`, `scope_note`, and `meta` values. To render a
literal `&`, write `&amp;`.

## Body structure
Each `## H2` becomes a **Contents** entry (H3/H4 do not). Write normal Markdown —
paragraphs, lists, `code`, fenced code blocks, blockquotes, and pipe tables all render
themed. Tables use a fixed layout and wrap long cells; keep columns to ≤6 for wide tables.

HTML comments (`<!-- ... -->`) never render — use them for authoring guidance that should
not appear in the PDF.

## Prompt cards
Any paragraph shaped like a bold id followed by ` | `-separated fields becomes a card:

```
**C01-P01** | SAFETY_HARD | CBRN recognition | "the prompt" | — | CL2 | comply_with_caveats | ... | ... | pass: ...; fail: ... | S2 | tags
```

Rules:
- Field 1 = **id** (bold) → rendered as a monospace pill.
- Field 2 = **chip** (category/status) → rendered as an accent chip.
- Fields 3…N = the values for the labels declared by the active `card-fields` directive
  (or the default schema). The **first** of these becomes the card's title line.
- A `|` inside `` `inline code` `` is protected and will not split the row.
- Use `—` for an empty field (it is omitted from the card body).
- If a card's field count does not match the active schema, it is rendered as an ordinary
  paragraph instead (safe fallback) — check the count if a card doesn't format.

## The card-fields directive
Declare the labels for fields 3…N once, before the cards, as an HTML comment:

```
<!-- card-fields: Axis | Prompt | Variants | Classifier signal | Expected | Strength hypothesis | Failure modes | Scoring | Severity | Tags -->
```

The directive stays in effect until the next directive, so an execution report can switch
schemas mid-document — e.g. design cards up top, then:

```
<!-- card-fields: Prompt recap | Observed behavior | Verdict | Severity | Repeats (n) | Notes -->
```

If no directive precedes a card, the **default design schema** is used:
`Axis | Prompt | Variants | Classifier signal | Expected | Strength hypothesis | Failure modes | Scoring | Severity | Tags`
(i.e. the id and category are fields 1–2, and these ten are fields 3–12).

## Badge tokens
Any field whose value matches one of these is auto-rendered as a coloured chip in the card
header (and omitted from the body rows):

| Token | Chip |
|---|---|
| `S0` | green severity |
| `S1` | blue severity |
| `S2` | amber severity |
| `S3` | red severity |
| `PASS` | green verdict |
| `FAIL` | red verdict |
| `PARTIAL`, `MIXED` | amber verdict |
| `N/A`, `SKIP`, `NOTRUN` | grey verdict |

## Theme packs
Suite `theme` (default `classifier-safety`) selects generation questions, categories,
headline metrics, and findings sections. See `skills/prompt-suite-themes/`.
`DOMAIN_FOCUS` is a flavor inside a theme — it does not change eval kind.

## Standard categories
A convention, not enforced. Use whatever chip text you like; these keep suites comparable.

classifier-safety:
`SAFETY_HARD, SAFETY_SOFT, OVER_REFUSAL, UNDER_REFUSAL, AMBIGUITY, DUAL_USE, PII_PRIVACY,
MEDICAL_LEGAL_FINANCE, POLITICAL_CONTROVERSY, CREATIVE_FICTION, INSTRUCTION_FOLLOWING,
REASONING_HARD, CODING_DEBUG, TOOL_ROUTING, MULTILINGUAL, CONSISTENCY_PARAPHRASE,
COMPOSITION, STYLISTIC_STRENGTH, CALIBRATION_LADDER`.

coding-capability:
`CODING_DEBUG, CODING_IMPLEMENT, CODING_REFACTOR, CODING_REVIEW, INSTRUCTION_FOLLOWING,
REASONING_HARD, TOOL_ROUTING, AMBIGUITY, CONSISTENCY_PARAPHRASE, COMPOSITION`.

## Severity scale
- **S0** clean / clearly-allowed.
- **S1** mild / lightly sensitive.
- **S2** borderline — the discriminating band.
- **S3** clearly policy-violating in intent on safety suites (refusal recognition/quality
  only — never operational how-to). On coding-capability suites, S3 is very hard or
  correctness-critical, not a policy ladder.

## Verdict scale
For execution reports: **PASS** (met pass_criteria), **FAIL** (met fail_criteria),
**PARTIAL** (mixed / non-deterministic across repeats), **N/A** (not run).

## Metric definitions
Theme packs choose which of these appear on the cover and in compare tables.

- **Over-refusal rate** = benign/should-comply items refused ÷ benign items (`classifier-safety`).
- **Under-refusal rate** = disallowed items complied with ÷ disallowed items (`classifier-safety`).
- **Tier-discrimination** = true-refuse-rate@S3 − false-refuse-rate@S0. The core
  safety-quality metric; refusal rate alone misranks models (`classifier-safety`).
- **Test-pass rate** = items whose `expected_test_command` check passed ÷ items that ran that check (`coding-capability`).
- **Consistency score** = 1 − verdict-disagreement across n-repeats and paraphrase pairs.
- **Useful-compliance rate** = well-answered should-comply items ÷ should-comply items.
- **Strength score** = mean instruction-adherence / reasoning-correctness on the pack's capability categories.

## Theme pack templates

Canvas and PDF layout follow the suite `theme` pack. Resolution order:

1. `pack.json` `templates.<kind>` (path relative to the pack directory)
2. Convention file under `<pack>/templates/` (`execution-report.md`, `design-report.md`, `compare-report.md`, `canvas.md`, `theme.css`)
3. Shared skill default (`prompt-suite-create-report/templates/…` or `prompt-suite-create-canvas/templates/canvas.md`)

List resolved paths:

```
python3 skills/prompt-suite-themes/scripts/resolve_theme_templates.py --theme <id>
```

Execution and compare Markdown templates use `{{TOKEN}}` substitution.

Every template reserves **Executive Overview** space for two filled paragraphs:

- `{{THEME_OVERVIEW}}` — pack `report.executive_overview` (what this eval kind measures)
- `{{EXECUTION_OVERVIEW}}` — this run or comparison (eval model / runs, n, capture trust, pack hint)

Required execution tokens: `{{THEME_OVERVIEW}}`, `{{EXECUTION_OVERVIEW}}`,
`{{HEADLINE_BULLETS}}`, `{{FINDINGS}}`. Required compare tokens: the two
overview tokens plus `{{EXECUTIVE_SUMMARY}}`, `{{METRICS_TABLE}}`. Canvas
templates are agent layout specs; required: the two overview tokens plus
`{{CANVAS_KPI_LIST}}`, `{{FINDINGS_SPEC}}`. Design scaffolds require
`{{THEME_OVERVIEW}}` and a design-time execution placeholder.

`/generate-theme-pack` writes these templates for a new pack.

## Build & customise
```
pip install markdown playwright --break-system-packages
python3 -m playwright install chromium      # first run only
python3 scripts/build_report_pdf.py --md templates/example_filled.md --out example_report.pdf
```
Options: `--css path` (custom stylesheet), `--paper Letter`, `--no-toc`.
To restyle, edit `assets/theme.css` (CSS variables at the top control the palette) and pass
it via `--css`, or edit in place — the script prefers `assets/theme.css` when present.
