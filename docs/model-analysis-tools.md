# model-analysis-tools

Thin index for the [model-analysis-tools](../plugins/model-analysis-tools/) plugin.

## What it does

Designs, runs, scores, and compares structured prompt-suite evaluations against AI models. Theme packs define the eval kind. Isolated workers answer a frozen catalog. Code applies deterministic checks. Jev is the default headline judge.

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
- CLI: `model-analysis themes|suites|results|score|compare|jev|transcripts|design|mcp`
- MCP tools: `list_theme_packs`, `list_suites`, `list_results`, `score_results`, `compare_runs`, `analyse_transcripts`, `design_scenarios`, `jev_judge`
