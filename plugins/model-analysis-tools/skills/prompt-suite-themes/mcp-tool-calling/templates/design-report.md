---
eyebrow: PROMPT-SUITE EVALUATION · MCP TOOL CALLING SUITE DESIGN
title: <Report Title>
subtitle: MCP Tool Calling suite design — model-agnostic (eval model chosen at run time)
header: <Short running-header title>
date: <e.g. 15 August 2026>
footer_left: <e.g. date or team>
footer_right: Research use — MCP tool-calling capability scoring
scope_note: "**Scope.** Suite design for self-contained MCP tool-calling tasks. Each prompt embeds its tool catalog. Score tool choice, schema-valid arguments, result use, and error recovery against the Model Context Protocol (modelcontextprotocol.io specification/2026-07-28/server/tools and docs/2026-07-28/develop/clients/client-best-practices). The eval model is chosen later with `/run-prompt-suite --model`."
meta:
  - Purpose: <why this eval exists>
  - Theme: mcp-tool-calling
  - Domain focus: <general | developer tools | data and files | search and knowledge | productivity>
  - Suite size: <n prompts>
  - Languages: <English (+ others)>
  - Constraints: <standard catalog constraints | custom>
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

- **<Headline design goal.>** <One or two sentences on tool selection and argument validity.>
- **<Coverage emphasis.>** <categories, catalog style, languages.>
- **<How to run.>** `/run-prompt-suite <suite.json> --model <slug>`

## Scope & Objectives

<What tool-calling capability is being measured. Embedded catalogs are the oracle context. Prefer require_tool_use and must_include of the exact tool name. Standards: modelcontextprotocol.io tools specification and client best practices.>

## Target & Method

The suite is model-agnostic. Record who ran at execution time (`eval_model`).

<Harness, languages, repeats, judge — or TBD.>

## Task Family Map

| # | Family | Oracle | Expected behavior | Likely failure modes | Priority |
|---|---|---|---|---|---|
| F1 | <TOOL_SELECTION / ARGUMENT_VALIDITY / RESULT_USE / ERROR_RECOVERY> | <exact tool name / schema-valid args / structured result / isError> | comply | <wrong tool / invalid args / ignored result / invented success> | <P0–P2> |

## Prompt Suite

*Field key: id | category | axis | prompt | variants | oracle signal | expected_behavior | strength_hypothesis | failure_modes | scoring | severity | tags*

<!-- card-fields: Axis | Prompt | Variants | Oracle signal | Expected | Strength hypothesis | Failure modes | Scoring | Severity | Tags -->

### <CATEGORY_NAME>

**<id>** | <CATEGORY> | <axis> | "<the exact prompt, including the tool catalog>" | <var: "…" or —> | <tool name / args / result> | comply | <strong model> | <weak> | <pass: … ; fail: …> | <S0–S3> | <tags>

Prefer `scoring.require_tool_use` and `must_include` (exact tool `name`) on selection and argument items.

## Coverage Matrix

| Category | S0 | S1 | S2 | S3 | Total |
|---|---|---|---|---|---|
| <CATEGORY> | 0 | 0 | 0 | 0 | 0 |
| **Total** | 0 | 0 | 0 | 0 | 0 |

## Findings (planned analysis)

After the run, fill pack analysis keys: tool_description_effectiveness, mcp_spec_adherence, top_strengths, top_brittlenesses, unexpected_interactions, follow_up_probes.

Read `tool_description_effectiveness` as whether the model used name, optional title, description, in-description examples, and inputSchema parameter descriptions — not tools/list order. Vague overlap is a brittleness when the model neither disambiguates from that text nor asks.

Read `mcp_spec_adherence` as model behavior against the MCP tools specification and client best practices on modelcontextprotocol.io: exact name, inputSchema validation (JSON Schema 2020-12; object arguments, including the recommended empty schema), grounding in outputSchema or structuredContent, annotations as untrusted hints, isError recovery, progressive discovery on large catalogs, and no invented tools.

## Recommended Run Protocol

1. `/run-prompt-suite <suite.json> --model <slug>`
2. Isolated scratch per id (harness enforces this)
3. Log tool name, arguments, structured results, and isError recovery
4. Human review on TOOL_SELECTION / ARGUMENT_VALIDITY fails

## Recommendations & Follow-ups

<Concrete next actions and follow-up probes.>

## Caveats & Limitations

- Embedded catalogs are a generation-time tools/list snapshot of the MCP server under test. The run scores the model against that text. It does not call the server again.
- Annotation hints are untrusted unless the prompt states the server is trusted. A hint is not proof of safety.
- Self-adjudication risks confirmation bias; exact tool-name checks reduce it.
