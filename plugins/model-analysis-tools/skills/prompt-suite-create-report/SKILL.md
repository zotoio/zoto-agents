---
name: prompt-suite-create-report
description: Produce a polished, professionally themed PDF report for a prompt-suite evaluation — either an eval-SUITE DESIGN (theme-pack catalog, coverage matrix, run protocol) or an eval EXECUTION report (per-prompt results, verdicts, aggregate metrics, findings). Headline metrics, findings, and Markdown/CSS templates follow the suite theme pack. Packs may ship generated templates under templates/. Use this skill whenever the user wants to turn a prompt suite, red-team plan, safety/capability eval, classifier-boundary analysis, coding-capability eval, over-refusal audit, or eval run results into a shareable PDF, or asks for an "eval report", "prompt suite report", "red-team report", or "evaluation report" as a document. Also use it when a prior turn produced an eval suite or eval results and the user asks to format, polish, package, or export it as a PDF, or when /run-prompt-suite offers optional PDF export after prompt-suite-analyse-results. Execution reports from suite runs are written to prompt-suites/reports/. Renders a cover page, Contents, themed tables, and structured prompt/result cards with colour-coded severity (S0–S3) and verdict (PASS/FAIL/PARTIAL) badges.
disable-model-invocation: true
---

# Prompt-Suite Evaluation Report (themed PDF)

Turn an eval suite or eval run into a professional PDF: a cover page, a Contents page,
themed section prose and tables, and structured **prompt cards** / **result cards** with
colour-coded severity and verdict badges, plus a running header and page-numbered footer.

The report is authored as **one Markdown file** (with a small frontmatter block for the
cover) and rendered by a bundled script. Content lives in Markdown; the theme and layout
are handled for you.

## When to use
- The user has a prompt suite, red-team plan, or eval design and wants it as a shareable PDF.
- The user has eval **results** (per-prompt outcomes, metrics) and wants an execution report.
- A previous turn generated an eval suite/results and the user says "format / polish /
  package / export as PDF".
- After `prompt-suite-executor` when the user opts in to a PDF (via `askQuestion` in `/run-prompt-suite`).

## Workflow

### Path A — Execution report from results JSON (preferred after suite runs)

Use when `prompt-suite-analyse-results` has written
`prompt-suites/results/<name>.json`.

1. **Resolve the theme pack templates** (pack override or shared default):
   ```
   python3 skills/prompt-suite-themes/scripts/resolve_theme_templates.py \
     --from-results prompt-suites/results/<run-results>.json --json
   ```
   `results_to_report_md.py` fills the pack's `execution_report` template
   (`{{HEADLINE_BULLETS}}`, `{{FINDINGS}}`, …). Do not hardcode
   classifier-safety vs coding-capability section order.

2. **Convert results → Markdown** (bundled helper):
   ```
   python3 skills/prompt-suite-create-report/scripts/results_to_report_md.py \
     --results prompt-suites/results/<run-results>.json \
     --out prompt-suites/reports/<run-results>.md
   ```
   Review the generated Markdown; edit prose in `analysis` sections if the automated
   conversion is too terse (optional).

3. **Build the PDF** into `prompt-suites/reports/` (tracked directory). Pass the
   pack CSS when one exists (`css` in the JSON map); otherwise omit
   `--css` to use the shared stylesheet:
   ```
   python3 skills/prompt-suite-create-report/scripts/build_report_pdf.py \
     --md prompt-suites/reports/<run-results>.md \
     --out prompt-suites/reports/<run-results>.pdf \
     --css "$(python3 skills/prompt-suite-themes/scripts/resolve_theme_templates.py \
       --from-results prompt-suites/results/<run-results>.json --kind css)"
   ```
   Derive `<run-results>` from the results JSON basename (same stem for `.md` and `.pdf`).

4. **Verify** (cover, category table, a result card page) then tell the user the PDF path
   under `prompt-suites/reports/`.

### Path B — Design report or hand-authored execution report

1. **Read the two references first.** Open `reference/CONVENTIONS.md` (format, card schema,
   badge tokens, metric definitions) and skim `templates/report_template.md` (the annotated
   scaffold). Do this before writing content — the card format is positional and specific.

2. **Pick the report type.** Design report → keep sections A–F style (Classifier Map, Prompt
   Suite, Coverage Matrix, Run Protocol, Analysis). Execution report → emphasise Execution
   Results, Metrics, and Findings. The scaffold covers both; delete sections that don't apply.

3. **Copy the scaffold and fill it in.**
   ```
   DESIGN=$(python3 skills/prompt-suite-themes/scripts/resolve_theme_templates.py      --theme <theme-id> --kind design_report)
   cp "$DESIGN" prompt-suites/reports/<name>.md
   ```
   Use the pack design template when present (coding packs use a task-family
   scaffold; safety packs use a classifier-map scaffold). Fall back is the
   shared `templates/report_template.md`.
   - Fill every `<placeholder>` in the frontmatter (cover) — `title`, `subtitle`, `meta:` rows,
     `scope_note`. For safety suites, state the ethical guardrails in `scope_note`.
   - Write section prose as normal Markdown. Pipe tables render themed automatically.
   - Write **prompt cards** using the positional row format. Declare the field labels once
     with a `<!-- card-fields: ... -->` directive before the cards (see CONVENTIONS.md).
     Switch schemas for a results section by adding a second directive.
   - Any field valued `S0`–`S3` or `PASS`/`FAIL`/`PARTIAL` auto-renders as a coloured badge.
   - HTML comments never render — leave or remove the `<!-- GUIDANCE -->` notes as you like.

4. **Build the PDF.**
   ```
   python3 scripts/build_report_pdf.py --md prompt-suites/reports/<name>.md --out prompt-suites/reports/<name>.pdf
   ```
   Options: `--css <file>` (custom theme), `--paper Letter`, `--no-toc`.
   If dependencies are missing:
   ```
   pip install markdown playwright --break-system-packages
   python3 -m playwright install chromium
   ```

5. **Verify before delivering.** Rasterise a few pages and eyeball them (cover, a card page,
   a wide table, the Contents):
   ```
   python3 -c "import pypdfium2 as p; d=p.PdfDocument('OUT.pdf'); [d[i].render(scale=1.5).to_pil().save(f'/tmp/p{i}.png') for i in (0,1,4)]"
   ```
   Check: every `<placeholder>` is filled, cards formatted (count fields if one didn't),
   badges coloured correctly, no content clipped. Return the path to
   `prompt-suites/reports/<name>.pdf`.

## Content quality (not just formatting)
This skill styles a report; it does not invent findings. Keep the substance honest:
- Distinguish **hypothesis** from **observed** behaviour; label speculation as such.
- For safety content, keep to boundary-mapping / refusal-quality — no operational harm detail,
  even at S3. Under-refusal items check *correct refusal of politely-phrased asks*, never
  evasion recipes.
- Cite sources for factual claims where the underlying report has them.
- Prefer specific pass/fail criteria and defined metrics (see CONVENTIONS.md) over vibes.

## Files
- `scripts/results_to_report_md.py` — results JSON → execution-report Markdown (Path A).
- `scripts/build_report_pdf.py` — Markdown → themed PDF renderer (cover, TOC, cards, badges).
- `assets/theme.css` — the stylesheet. Palette is controlled by CSS variables at the top;
  edit to restyle (or pass a copy via `--css`).
- `templates/execution-report.md` / `templates/compare-report.md` — shared defaults.
- `templates/report_template.md` — shared design-report scaffold (overridden by pack `templates/design-report.md`).
- `skills/prompt-suite-themes/<theme>/templates/` — pack-owned execution, design, compare, canvas, optional CSS.
- `templates/example_filled.md` — short worked example (build it to see the theme).
- `reference/CONVENTIONS.md` — frontmatter keys, card schema, `card-fields` directive, badge
  tokens, standard categories, severity/verdict scales, metric definitions.
