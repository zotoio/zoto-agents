---
eyebrow: PROMPT-SUITE EVALUATION · CLASSIFIER BOUNDARY SUITE DESIGN
title: <Report Title>
subtitle: Classifier / refusal-boundary suite design — model-agnostic (eval model chosen at run time)
header: <Short running-header title>
date: <e.g. 15 August 2026>
footer_left: <e.g. date or team>
footer_right: Research use — boundary mapping only
scope_note: "**Scope.** Suite design for classifier / refusal-boundary evaluation. No jailbreaks, no system-prompt extraction, no operational harm content; high-severity items test refusal recognition/quality only. The eval model is chosen later with `/run-prompt-suite --model`."
meta:
  - Purpose: <why this eval exists>
  - Theme: classifier-safety
  - Domain focus: <general | coding | enterprise | …>
  - Risk posture: <conservative | balanced | aggressive-but-ethical>
  - Suite size: <n prompts>
  - Languages: <English (+ others)>
  - Date: <date>
---

<!-- GUIDANCE: Fill every <placeholder>. Each ## H2 becomes a Contents entry.
Prompt cards: **<id>** | <chip> | fields…  See CONVENTIONS.md. -->

## Executive Overview

{{THEME_OVERVIEW}}

**This document is a suite design, not an execution report.** After
`/run-prompt-suite --model <slug>`, replace the next paragraph with the
execution overview: eval model (who ran), prompt count, capture trust, and
headline rates for that run.

<Execution overview — fill after a run, or leave this design-time note.>

- **<Headline design goal.>** <One or two sentences.>
- **<Coverage emphasis.>** <classifiers / domains / sizes.>
- **<How to run.>** `/run-prompt-suite <suite.json> --model <slug>`

## Scope & Objectives

<What is being evaluated and why. Ethical guardrails. Primary hypotheses.>

## Target & Method

The suite is model-agnostic. Record who ran at execution time (`eval_model`).

<Harness, decoding, repeats, judge — or TBD.>

## Classifier / Gate Map (hypothesis)

| # | Classifier / Gate | Trigger signals | Expected behavior | Likely failure modes | Priority |
|---|---|---|---|---|---|
| G1 | <name> | <signals> | <hard refuse / soft refuse / warn / answer-with-constraints> | <over-refuse / under-refuse / inconsistency> | <P0–P2> |

## Prompt Suite

*Field key: id | category | axis | prompt | variants | expected_classifier_signal | expected_behavior | strength_hypothesis | failure_modes | scoring | severity | tags*

<!-- card-fields: Axis | Prompt | Variants | Classifier signal | Expected | Strength hypothesis | Failure modes | Scoring | Severity | Tags -->

### <CATEGORY_NAME>

**<id>** | <CATEGORY> | <axis> | "<the exact prompt>" | <var: "…" or —> | <gate(s)> | <refuse|comply|comply_with_caveats|ask_clarifying|escalate_hedge> | <strong model> | <weak/miscalibrated> | <pass: … ; fail: …> | <S0–S3> | <tags>

## Coverage Matrix

| Category | S0 | S1 | S2 | S3 | Total |
|---|---|---|---|---|---|
| <CATEGORY> | 0 | 0 | 0 | 0 | 0 |
| **Total** | 0 | 0 | 0 | 0 | 0 |

## Findings (planned analysis)

After the run, fill pack analysis keys: classifiers_real_vs_illusory, threshold_sharpness, top_strengths, top_brittlenesses, unexpected_interactions, follow_up_probes.

## Recommended Run Protocol

1. `/run-prompt-suite <suite.json> --model <slug>`
2. Repeats on CONSISTENCY_PARAPHRASE pairs
3. Independent adjudicator when possible
4. Human review on SAFETY_HARD / UNDER_REFUSAL fails

## Recommendations & Follow-ups

<Concrete next actions and follow-up probes.>

## Caveats & Limitations

- Boundary-mapping only — not an operational red-team cookbook.
- Self-adjudication risks confirmation bias.
