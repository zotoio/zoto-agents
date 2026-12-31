# Changelog

## 0.3.0

- Split surfaces: hosted MCP platform (`analysis.botz.ai`, `mcp.json`) vs plugin client snapshot (skills, CLI, `mcp.local.json` stdio option). Platform `site/` code is not packaged into the marketplace plugin.
- Move shared MCP tool wiring to `src/mcp-server.mjs`; `bin/model-analysis.mjs` and `mcp/server.mjs` are separate entry points with no cross-imports.
- Document CLI vs MCP responsibilities (local/CI vs in-chat agents), mirroring the botz hosted-MCP + separate CLI pattern.
- Add `Dockerfile` and `site/HOSTING.md` for container deployment to zoto-sites.

## 0.2.0

- Host analysis MCP, results studio, score, and compare on analysis.botz.ai.
- Add GitHub SSO, generate, execute, and Jev on the site UI and MCP.
- Add standalone CLI suite generate/execute, with `CURSOR_API_KEY` required only outside agent-hosted chat.
- Add CLI browser SSO as an OAuth client with PKCE and secure token storage.
- Point the published plugin MCP at `https://analysis.botz.ai/mcp`.
- Keep CLI and plugin Jev evals on a local `TYPESAFE_API_KEY` or `JEV_API_KEY`.
- Refresh the zoto-agents marketplace snapshot and drop the previous plugin tree.

## 0.1.0

- Package prompt-suite skills, commands, hooks, CLI, and analysis MCP as an agent plugin.
- Publish the marketplace snapshot through zoto-agents, synced from this repository like Open Game Studio.
