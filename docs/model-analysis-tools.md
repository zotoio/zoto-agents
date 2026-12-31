# model-analysis-tools

Thin index for the [model-analysis-tools](../plugins/model-analysis-tools/) plugin.

## What it does

Compares model behaviour across the categories of a domain theme pack and suite. A coding pack, for example, reports topic by topic on the scenarios you generate, then writes detailed reports.

Theme packs define the eval kind. Isolated workers answer a frozen catalog. Code applies deterministic checks. Jev is the default headline judge.

The plugin keeps the local harness. Hosted analysis lives at [https://analysis.botz.ai](https://analysis.botz.ai) with MCP at `https://analysis.botz.ai/mcp`. Generate, execute, and Jev on the site require GitHub SSO. CLI and plugin Jev evals still use `TYPESAFE_API_KEY` or `JEV_API_KEY`. Standalone CLI generate and execute need `CURSOR_API_KEY`. Agent-hosted chat uses the Cursor session. `model-analysis login` opens browser SSO and stores tokens securely.

This is separate from [zoto-eval-system](zoto-eval-system.md), which stamps and updates a repository's own skill, command, and hook evals.

Shipped theme packs:

- `classifier-safety` (default) — classifiers, refusal boundaries, over- and under-refusal
- `coding-capability` — implement, debug, refactor, and review
- `mcp-tool-calling` — tool selection, arguments, result use, and error recovery

## Read more

- Site docs: [https://zotoio.github.io/zoto-agents/model-analysis-tools/](https://zotoio.github.io/zoto-agents/model-analysis-tools/)
- Plugin README: [plugins/model-analysis-tools/README.md](../plugins/model-analysis-tools/README.md)
- Upstream: [zotoio/model-analysis-tools](https://github.com/zotoio/model-analysis-tools)
- Commands: `/generate-theme-pack`, `/generate-prompt-suite`, `/design-scenarios`, `/run-prompt-suite`, `/compare-prompt-suite`, `/review-prompt-suite`
- CLI: `model-analysis themes|suites|results|score|compare|jev|transcripts|design|generate|execute|login|whoami|logout|mcp`
- Hosted MCP: [https://analysis.botz.ai/mcp](https://analysis.botz.ai/mcp)
- MCP tools: `list_theme_packs`, `list_suites`, `list_results`, `score_results`, `compare_runs`, `analyse_transcripts`, `design_scenarios`, `generate_suite`, `execute_suite`, `jev_judge`
- Local Jev: `model-analysis jev --results <file> --dry-run` with `TYPESAFE_API_KEY` or `JEV_API_KEY`
