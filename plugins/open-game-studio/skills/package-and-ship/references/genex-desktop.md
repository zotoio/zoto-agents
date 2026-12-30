# Genex Desktop Studio Companion

Use when: the user wants one desktop studio to orchestrate several engines with a visual playtest loop.

`genex-games/genex-desktop` (MIT, Electron v43 desktop app) is optional. It covers Three.js, Godot, Unity, Unreal, Blender and Roblox, with a hardened sandboxed renderer (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`) and opt-in telemetry. Skip it on headless servers or CLI-only workflows.

## Security gates before use

- Keep the optional computer-use driver (`cua-driver`) off unless the user explicitly asks for it. It can control the OS desktop.
- Get user approval before enabling unsandboxed native editor plugins (`runs-code`). The Blender plugin calls `exec()`.
- Confirm before enabling paid cloud Genex Tools (`mcp.genex.games/mcp`).

General MCP and spend rules: `../../game-director/references/security-and-cost.md`.
