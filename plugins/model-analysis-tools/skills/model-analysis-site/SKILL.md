---
name: model-analysis-site
description: >-
  Use the hosted analysis.botz.ai MCP and studio to generate domain suites,
  execute them, run Jev, and compare model behaviour by category. Local CLI
  and plugin Jev evals still use TYPESAFE_API_KEY or JEV_API_KEY. Use when
  the user asks to analyse, score, compare, generate, execute, or judge suite
  results through the analysis site.
---

# Model analysis site

Hosted analysis lives at [https://analysis.botz.ai](https://analysis.botz.ai). MCP is `https://analysis.botz.ai/mcp`.

The purpose is detailed comparison of model behaviour across the categories of a domain theme pack and suite. Generate scenarios for that domain, run the same frozen set on each model, and read reports topic by topic.

## When to use

- Generate a domain suite, execute it, score, compare, list, review, or judge results through the hosted analysis plane.
- The plugin MCP server `model-analysis` is connected.
- The user wants CLI browser SSO to analysis.botz.ai.

## Access

- Site generate, execute, and Jev require GitHub SSO.
- CLI: `model-analysis login --site https://analysis.botz.ai` opens the browser, completes SSO with PKCE, and stores tokens securely.
- Hosted MCP tools include `generate_suite`, `execute_suite`, and `jev_judge`.

## Local harness

Keep run dispatch, hooks, and captures in the plugin. Do not upload prompt or response bodies unless the user asks.

## Jev

- Hosted Jev uses the site key.
- CLI and plugin evals use a local key:

```bash
model-analysis jev --results prompt-suites/results/<run>.json --dry-run
model-analysis jev --results prompt-suites/results/<run>.json --write
```

Set `TYPESAFE_API_KEY` or `JEV_API_KEY` in the workspace `.env`. Dry-run needs no key.

## Local site

If the hosted name is not reachable, run `pnpm run analysis:site` and use `http://127.0.0.1:8780/mcp`.
