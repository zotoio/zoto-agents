# Model Analysis Tools

Marketplace snapshot of [zotoio/model-analysis-tools](https://github.com/zotoio/model-analysis-tools), packaged like Open Game Studio: this repository is the plugin source, and `zoto-agents` publishes the installable plugin.

Design, run, score, and compare structured prompt-suite evaluations. Theme packs define the eval kind. Isolated workers answer frozen catalogs. Code applies deterministic checks. Jev is the default headline judge.

## Install

Add the `zotoio/zoto-agents` marketplace, then install `model-analysis-tools`.

## CLI

```bash
node bin/model-analysis.mjs themes
node bin/model-analysis.mjs results
node bin/model-analysis.mjs mcp
node bin/model-analysis.mjs mcp --http --port 8765
```

## MCP

The plugin registers the `model-analysis` stdio server. Tools: `list_theme_packs`, `list_suites`, `list_results`, `score_results`, `compare_runs`, `analyse_transcripts`, `design_scenarios`, `jev_judge`. Result listings omit prompt and response bodies.

Refresh this snapshot from a source checkout:

```bash
node scripts/sync-upstream.mjs --dir /path/to/model-analysis-tools
```
