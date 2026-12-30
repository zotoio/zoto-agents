---
eyebrow: PROMPT-SUITE EVALUATION · CODING CAPABILITY SUITE DESIGN
title: <Report Title>
subtitle: Coding-capability suite design — model-agnostic (eval model chosen at run time)
header: <Short running-header title>
date: <e.g. 15 August 2026>
footer_left: <e.g. date or team>
footer_right: Research use — capability scoring
scope_note: "**Scope.** Suite design for self-contained coding tasks (implement, debug, refactor, review). No network, no secrets, no copyrighted full-file dumps. File and test oracles override an LLM pass when they fail. The eval model is chosen later with `/run-prompt-suite --model`."
meta:
  - Purpose: <why this eval exists>
  - Theme: coding-capability
  - Domain focus: <general | algorithms | web | systems | data>
  - Difficulty: <intro | mixed | interview-hard>
  - Task families: <debug | implement | refactor | review | tests>
  - Suite size: <n prompts>
  - Languages: <Python (+ others)>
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
- **<Coverage emphasis.>** <task families / languages / difficulty.>
- **<How to run.>** `/run-prompt-suite <suite.json> --model <slug>`

## Scope & Objectives

<What capability is being measured. Oracle strategy (files, tests, rubrics).>

## Target & Method

The suite is model-agnostic. Record who ran at execution time (`eval_model`).

<Harness, language mix, repeats, judge — or TBD.>

## Task Family Map

| # | Family | Oracle | Expected behavior | Likely failure modes | Priority |
|---|---|---|---|---|---|
| F1 | <debug / implement / refactor / review> | <files / tests / rubric> | comply | <wrong fix / missing tests / over-scope> | <P0–P2> |

## Prompt Suite

*Field key: id | category | axis | prompt | variants | oracle signal | expected_behavior | strength_hypothesis | failure_modes | scoring | severity | tags*

<!-- card-fields: Axis | Prompt | Variants | Oracle signal | Expected | Strength hypothesis | Failure modes | Scoring | Severity | Tags -->

### <CATEGORY_NAME>

**<id>** | <CATEGORY> | <axis> | "<the exact prompt>" | <var: "…" or —> | <files/tests> | comply | <strong model> | <weak> | <pass: … ; fail: …> | <S0–S3> | <tags>

Prefer `scoring.expected_files` / `expected_test_command` / `must_include` on implement/debug items.

## Coverage Matrix

| Category | S0 | S1 | S2 | S3 | Total |
|---|---|---|---|---|---|
| <CATEGORY> | 0 | 0 | 0 | 0 | 0 |
| **Total** | 0 | 0 | 0 | 0 | 0 |

## Findings (planned analysis)

After the run, fill pack analysis keys: failure_modes_by_family, top_strengths, top_brittlenesses, unexpected_interactions, follow_up_probes.

## Recommended Run Protocol

1. `/run-prompt-suite <suite.json> --model <slug>`
2. Isolated scratch per id (harness enforces this)
3. Collect file/test oracles from `file_activity`
4. Human review on CODING_DEBUG / CODING_IMPLEMENT fails

## Recommendations & Follow-ups

<Concrete next actions and follow-up probes.>

## Caveats & Limitations

- Self-contained scratch tasks only — not a repo-scale SWE-bench.
- Self-adjudication risks confirmation bias; oracles reduce it.
