# Model Analysis Tools

Marketplace snapshot of [zotoio/model-analysis-tools](https://github.com/zotoio/model-analysis-tools), packaged like Open Game Studio: this repository is the plugin source, and `zoto-agents` publishes the installable plugin.

Compare model behaviour across the categories of a domain theme pack and suite. A coding pack, for example, reports topic by topic on the scenarios you generate.

The plugin keeps the local harness: theme packs, suite JSON, isolated workers, capture hooks, and deterministic checks. Hosted analysis lives at [https://analysis.botz.ai](https://analysis.botz.ai). Generate, execute, and Jev on the site require GitHub SSO. CLI and plugin Jev evals still use `TYPESAFE_API_KEY` or `JEV_API_KEY`.

## Install

Add the `zotoio/zoto-agents` marketplace, then install `model-analysis-tools`.

## CLI

```bash
node bin/model-analysis.mjs themes
node bin/model-analysis.mjs results
node bin/model-analysis.mjs generate --theme coding-capability --size small
node bin/model-analysis.mjs execute --suite coding-capability-general-small-v1 --model composer-2.5 --limit 4
node bin/model-analysis.mjs jev --results prompt-suites/results/<run>.json --dry-run
node bin/model-analysis.mjs jev --results prompt-suites/results/<run>.json --write
node bin/model-analysis.mjs login --site https://analysis.botz.ai
```

Standalone CLI generate and execute need `CURSOR_API_KEY`. Agent-hosted chat uses the Cursor session. Set `TYPESAFE_API_KEY` or `JEV_API_KEY` before a live Jev write. Dry-run needs no key. `login` opens the browser, completes GitHub SSO with PKCE, and stores tokens securely.

## MCP

The plugin registers hosted `model-analysis` at `https://analysis.botz.ai/mcp` (see `mcp.json`). Tools: `list_theme_packs`, `list_suites`, `list_results`, `score_results`, `compare_runs`, `analyse_transcripts`, `design_scenarios`, `generate_suite`, `execute_suite`, `jev_judge`. Result listings omit prompt and response bodies.

For offline stdio MCP, merge `mcp.local.json` into your host MCP config or run `node mcp/server.mjs` from this plugin root. The hosted platform (`site/`, SSO) ships only from the [source repo](https://github.com/zotoio/model-analysis-tools); it is not in this snapshot.

| Surface | Use for |
| --- | --- |
| **MCP** (`mcp.json`) | Agents in chat: list/score/compare, design, generate, execute, Jev against the hosted workspace after GitHub SSO |
| **CLI** (`bin/model-analysis.mjs`) | Local and CI runs, browser `login`, offline harness commands (`themes`, `score`, `compare`, `jev`) |

Refresh this snapshot from a source checkout:

```bash
node scripts/sync-upstream.mjs --dir /path/to/model-analysis-tools
```
