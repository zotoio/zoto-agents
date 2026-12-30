# Model Analysis Tools

Marketplace snapshot of [zotoio/model-analysis-tools](https://github.com/zotoio/model-analysis-tools), packaged like Open Game Studio: this repository is the plugin source, and `zoto-agents` publishes the installable plugin.

Design, run, score, and compare structured prompt-suite evaluations. Theme packs define the eval kind. Isolated workers answer frozen catalogs. Code applies deterministic checks. Jev is the default headline judge.

Published docs: [https://zotoio.github.io/zoto-agents/model-analysis-tools/](https://zotoio.github.io/zoto-agents/model-analysis-tools/)

## Install

Add the `zotoio/zoto-agents` marketplace, then install `model-analysis-tools`.

## Workflow

1. Optional: `/generate-theme-pack` for a new eval kind. Shipped packs are `classifier-safety` (default), `coding-capability`, and `mcp-tool-calling`.
2. `/generate-prompt-suite` writes a model-agnostic suite JSON. The eval model is chosen at run time.
3. `/run-prompt-suite` dispatches one isolated worker per prompt.
4. Deterministic checks run first. Jev sets the headline `pass_fail`. Incomplete captures make the run untrusted.
5. `/compare-prompt-suite` diffs two trusted results that share `suite_id` and `prompt_set_hash`.

## CLI

```bash
node bin/model-analysis.mjs themes
node bin/model-analysis.mjs suites
node bin/model-analysis.mjs results
node bin/model-analysis.mjs score --results <file>
node bin/model-analysis.mjs compare --results <a.json> --results <b.json>
node bin/model-analysis.mjs jev --results <file> --dry-run
node bin/model-analysis.mjs transcripts
node bin/model-analysis.mjs design --theme classifier-safety
node bin/model-analysis.mjs mcp
node bin/model-analysis.mjs mcp --http --port 8765
```

## MCP

The plugin registers the `model-analysis` stdio server. Tools: `list_theme_packs`, `list_suites`, `list_results`, `score_results`, `compare_runs`, `analyse_transcripts`, `design_scenarios`, `jev_judge`. Result listings omit prompt and response bodies.

Live Jev calls need `TYPESAFE_API_KEY` or `JEV_API_KEY`. Scenario design needs `CURSOR_API_KEY`.

Refresh this snapshot from a source checkout:

```bash
node scripts/sync-upstream.mjs --dir /path/to/model-analysis-tools
```
