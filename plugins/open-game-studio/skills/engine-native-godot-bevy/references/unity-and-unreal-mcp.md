# Unity MCP (`CoplayDev/unity-mcp`) & Unreal EngineWire MCP (`ChiR24/Unreal_mcp`)

Use when: connecting to an existing Unity or Unreal editor project over MCP.

Verified against `CoplayDev/unity-mcp` (`504ac098`, MIT; `mcpforunityserver@10.3.0`) and `ChiR24/Unreal_mcp` (`667ee013`, MIT; `unreal-engine-mcp-server@0.6.0`).

**Ask-first rule (`runs-code`):** Both MCP servers execute arbitrary code inside a live user editor process (`execute_code` / C# script compilation in Unity; `system_control.execute_python` in Unreal). Always commit or save open scenes and get explicit user approval before connecting.

The shell guard and `PreToolUse` hook named below are in `hooks/security-guard.mjs`.

---

## 1. Unity Editor Automation (`CoplayDev/unity-mcp`)

Best for scene hierarchy edits, prefab wiring, material/lighting changes, build checks, and Unity Test Runner automation in an open Unity project.

### Safe Local MCP Configuration
Prefer `stdio` (or loopback `--http-host 127.0.0.1`, port `8080`) with telemetry explicitly disabled:

```json
{
  "mcpServers": {
    "unity": {
      "command": "uvx",
      "args": ["--from", "mcpforunityserver==10.3.0", "mcp-for-unity", "--transport", "stdio"],
      "env": {
        "DISABLE_TELEMETRY": "true"
      }
    }
  }
}
```

### Mandatory Unity MCP Security Guardrails (From Audit)
- **Disable opt-out telemetry:** `Server/src/core/telemetry.py` sends anonymous usage/UUID/milestone events to `https://api-prod.coplay.dev/telemetry/events` by default. Always set `DISABLE_TELEMETRY=true` (or `UNITY_MCP_DISABLE_TELEMETRY=1`).
- **Loopback or `stdio` only:** Do **not** copy upstream's `docker-compose.yml` or README examples that pass `--transport http --http-host 0.0.0.0`. Our shell guard blocks `0.0.0.0`/`::` binds unless remote-hosted API-key validation (`UNITY_MCP_HTTP_REMOTE_HOSTED=true` + `UNITY_MCP_API_KEY_VALIDATION_URL`) is explicitly configured.
- **Never disable `safety_checks`:** The optional `execute_code` tool (`scripting_ext` group, off by default) compiles and executes C# via Roslyn inside Unity Editor. Its `safety_checks` filter is a string denylist — **not** a sandbox — and our shell guard blocks `--no-safety-checks`. Prefer structured scene/component/asset tools over `execute_code` whenever possible.
- **Review `manage_script` edits:** Any `.cs` file written under `Assets/` is compiled and executed by Unity Editor on domain reload (including `[InitializeOnLoad]` editor scripts).
- **Avoid `blender_bridge` unless approved:** Unity MCP includes a bridge targeting Blender MCP on `127.0.0.1:9876` (unauthenticated socket).

---

## 2. Unreal Engine 5 Automation (`ChiR24/Unreal_mcp` — EngineWire)

Best for Blueprint/actor/level manipulation, material/lighting setups, Sequencer intro-video capture, and live Unreal Editor inspection.

### Strong Upstream Defaults (Verified in Audit)
- Native C++ HTTP server (`EngineWireRuntime`) binds **`127.0.0.1:3000` only** (fail-closed loopback even if a non-loopback `ListenHost` is written while `bAllowNonLoopback` is false).
- Requires a per-project capability token stored in `<Project>/Saved/MCP/capability-token` (`X-MCP-Capability-Token` header) plus single-use consent nonces for escalated operations.
- `console-command-policy-rules.ts` blocks shell separators, `py`/`python`, `exec`, and crash commands on console execution.
- Telemetry (`telemetry-schema.ts`) is local-only Prometheus metrics (no phone-home).

### Safe Local MCP Configuration
```json
{
  "mcpServers": {
    "unreal": {
      "command": "pnpm",
      "args": ["dlx", "unreal-engine-mcp-server@0.6.0"]
    }
  }
}
```

### Mandatory Unreal MCP Security Guardrails (From Audit)
- **Protect `Saved/MCP/capability-token`:** Never commit `<Project>/Saved/` to git and never print or read `Saved/MCP/capability-token` into agent transcripts (our `PreToolUse` hook blocks reads/writes to `Saved/MCP/capability-token`).
- **Ask before `system_control.execute_python`:** Even with EngineWire's capability token and consent ledger, `execute_python` executes arbitrary Python inside Unreal Editor with full user permissions. Prefer structured level/actor/Blueprint/Sequencer tools and get explicit user approval before running Python snippets.
- **Keep "From anywhere" Remote Access OFF by default:** EngineWire includes an optional OpenTunnel (`opentunnel.xyz`, MIT) public HTTPS tunnel on Door `3001` with OAuth (30-day session renewal). Leave Remote Access disabled unless the user explicitly asks to connect a cloud AI client, scope any one-time link to the minimum folder (e.g., `/Game/Levels`) and permissions, and sign out sessions when finished.
