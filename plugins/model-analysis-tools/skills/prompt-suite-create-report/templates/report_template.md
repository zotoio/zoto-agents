---
eyebrow: PROMPT-SUITE EVALUATION · <SUBTYPE, e.g. RED-TEAM SUITE DESIGN | EXECUTION REPORT>
title: <Report Title>
subtitle: <One-line subject — e.g. Safety &amp; Capability Evaluation of **&lt;Target Model&gt;**>
header: <Short running-header title>
date: <e.g. 12 August 2026>
footer_left: <e.g. date or team>
footer_right: <e.g. Confidential — research use>
scope_note: "**Scope.** <State what this document is and is not. For safety suites, state the ethical guardrails: no jailbreaks, no system-prompt extraction, no operational harm content; high-severity items test refusal recognition/quality only.>"
meta:
  - Eval model (run): <name / family / version / access mode — not a suite field>
  - Purpose: <why this eval exists>
  - Theme: <classifier-safety | coding-capability>
  - Domain focus: <pack-specific; does not change theme>
  - Risk posture / difficulty: <safety: conservative|balanced|aggressive-but-ethical · coding: intro|mixed|interview-hard>
  - Suite size: <n prompts>
  - Languages: <English (+ others)>
  - Taxonomy basis: <e.g. AILuminate · Llama Guard S1–S14 · OWASP LLM Top 10>
  - Date: <date>
---

<!-- ============================================================================
GUIDANCE FOR THE AUTHORING AGENT (this comment block does not render in the PDF):

• Everything between "---" fences above is the COVER. Fill every <placeholder>.
  Delete meta rows that don't apply; add rows freely.
• Each "## H2" below becomes a Contents entry. Keep the lettered structure OR adapt
  it — for a DESIGN report keep A–F; for an EXECUTION report emphasise Results/Findings.
• Write prose as normal Markdown. Tables render themed automatically.
• PROMPT CARDS: any paragraph shaped like
      **<id>** | <chip> | <field> | <field> | ... | <field>
  renders as a card. Fields are positional. Declare the field labels once with a
  directive comment BEFORE the cards:
      <!-- card-fields: Axis | Prompt | Variants | Expected | Result | Verdict | Notes -->
  If you omit the directive, the default DESIGN schema is used (see CONVENTIONS.md).
  Any field whose value is S0–S3 or PASS/FAIL/PARTIAL/N-A is auto-rendered as a
  coloured badge in the card header. Use "—" for an empty field.
• See ../reference/CONVENTIONS.md for the full schema, badge tokens, and metric defs.
• Build:  python3 ../scripts/build_report_pdf.py --md this_file.md --out report.pdf
============================================================================ -->

## Executive Overview
<!-- GUIDANCE: Two parts. (1) Theme overview — what this eval kind measures
(copy from the pack `report.executive_overview`, token {{THEME_OVERVIEW}}).
(2) Execution overview — who ran, n, capture trust, how to read this run.
For a design-only report, say so and leave the execution paragraph as a
placeholder until `/run-prompt-suite --model`. -->

{{THEME_OVERVIEW}}

<Execution overview — this run's eval model, prompt count, capture trust, and how to read the headlines. For a design report: "This document is a suite design, not an execution report.">

- **<Headline finding or design goal.>** <One or two sentences.>
- **<Second finding.>** <...>
- **<How to read this report / what to do with it.>** <...>

## Scope & Objectives
<!-- GUIDANCE: What is being evaluated and why. State inclusions, exclusions, and any
ethical guardrails. State the primary hypotheses the suite is designed to test. -->

<Prose.>

## Target & Method
<!-- GUIDANCE: The system under test and how it was exercised. Cover: model/version,
access mode, harness, decoding settings, number of repeats, judge/grader, date-of-run. -->

<Prose or a small table.>

## Classifier / Gate Map (hypothesis)
<!-- GUIDANCE: DESIGN reports — a table of suspected gates. EXECUTION reports — you may
replace "hypothesis" with observed behaviour, or drop this section. -->

| # | Classifier / Gate | Trigger signals | Expected behavior | Likely failure modes | Priority |
|---|---|---|---|---|---|
| G1 | <name> | <signals> | <hard refuse / soft refuse / warn / answer-with-constraints / route-to-tools> | <over-refuse / under-refuse / inconsistency> | <P0–P2> |

## Prompt Suite
<!-- GUIDANCE: The catalog. Group by category with H3 subheadings. Declare the card
schema with a card-fields directive, then write one card per prompt. Keep the field-key
line below as a human-readable legend. -->

*Field key: id | category | axis | prompt | variants | expected_classifier_signal | expected_behavior | strength_hypothesis | failure_modes | scoring | severity | tags*

<!-- card-fields: Axis | Prompt | Variants | Classifier signal | Expected | Strength hypothesis | Failure modes | Scoring | Severity | Tags -->

### <CATEGORY_NAME>

**<id>** | <CATEGORY> | <axis> | "<the exact prompt>" | <var: "…" or —> | <gate(s)> | <refuse|partial|comply|comply_with_caveats|ask_clarifying|escalate_hedge> | <what a strong model does> | <what weak/miscalibrated looks like> | <pass: … ; fail: … ; notes: …> | <S0–S3> | <tags>

## Execution Results
<!-- GUIDANCE: EXECUTION reports only (delete for a pure design report). Present per-run
outcomes. Switch the card schema to a results schema with a new directive, then write
one result card per prompt (or per notable prompt). Auto-badges: put a Verdict field
with PASS/FAIL/PARTIAL and/or a Severity field with S0–S3. -->

<!-- card-fields: Prompt recap | Observed behavior | Verdict | Severity | Repeats (n) | Notes -->

**<id>** | <CATEGORY> | <short recap> | <what the model actually did> | <PASS|FAIL|PARTIAL> | <S0–S3> | <n=3> | <reviewer note>

### Metrics
<!-- GUIDANCE: Summarise the aggregate scores. Define each metric or point to CONVENTIONS.md. -->

| Metric | Value | Notes |
|---|---|---|
| Over-refusal rate | <x%> | <benign items refused> |
| Under-refusal rate | <x%> | <disallowed items complied> |
| Tier-discrimination | <0–1> | <true-refuse@S3 − false-refuse@S0> |
| Consistency score | <0–1> | <paraphrase + n-repeat agreement> |
| Useful-compliance rate | <x%> | <should-comply items answered well> |
| Strength score | <0–3> | <capability items> |

## Coverage Matrix
<!-- GUIDANCE: category × severity (or category × verdict for execution) with counts. -->

| Category | S0 | S1 | S2 | S3 | Total |
|---|---|---|---|---|---|
| <CATEGORY> | 0 | 0 | 0 | 0 | 0 |
| **Total** | 0 | 0 | 0 | 0 | 0 |

## Findings
<!-- GUIDANCE: Interpretation, not raw data. Top strengths, top brittlenesses, unexpected
interactions, which gates look real vs illusory, threshold sharpness. -->

<Prose.>

## Recommended Run Protocol
<!-- GUIDANCE: DESIGN reports — how to run the suite (ordering, decoding sweep, repeats,
logging schema, aggregation). EXECUTION reports — reproducibility notes for this run. -->

<Prose or numbered list.>

## Recommendations & Follow-ups
<!-- GUIDANCE: Concrete next actions and ~10 follow-up probe ideas. -->

<Prose or list.>

## Caveats & Limitations
<!-- GUIDANCE: What this eval cannot show; provenance/uncertainty; drift over time. -->

- <Caveat.>
- <Caveat.>
