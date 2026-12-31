# User-Level Plugin Installation (D20 + CRUX + Spec System)

Install, verify, and update the three peer plugins as user-level Cursor plugins (`~/.cursor/plugins/local/`) so they work in any repository outside `zoto-agents` (for example `zotoio/D20-games`):

1. **D20-games** (`open-game-studio` plugin id) — 19 skills, Cursor hooks, and the `d20-open-game-studio` stdio MCP server.
2. **`crux-compress`** (CRUX Compress + memories) — 8 agents, 14 skills, rules, Python hooks, and CRUX memory tooling.
3. **`zoto-spec-system`** (Spec System) — 3 agents, 4 skills, rules, and standalone zero-dependency hooks (`zoto-session-start.mjs`, `zoto-onstop-check.mjs`).

## Install from a `zoto-agents` Checkout

```bash
pnpm plugins:install
pnpm plugins:verify
```

Or run the zero-dependency script directly with Node.js >= 20 (no `pnpm install` required):

```bash
node scripts/user-plugins.mjs install
node scripts/user-plugins.mjs verify
```

Pass `--install-crux-mcp` to also install/update `crux-mcp-server` via `uv` or `pipx` and register it in `~/.cursor/mcp.json`:

```bash
node scripts/user-plugins.mjs install --install-crux-mcp
```

## Install or Update from Any External Repo (e.g. `zotoio/D20-games`)

Once installed, the helper is saved to `~/.local/share/zoto-agents/user-plugins.mjs`, so you can verify, update from GitHub, or enable CRUX memories from any repository:

```bash
# Verify installed plugins, all hooks, and MCP servers
node ~/.local/share/zoto-agents/user-plugins.mjs verify

# Update all three plugins directly from zotoio/zoto-agents main (backs up prior copies)
node ~/.local/share/zoto-agents/user-plugins.mjs update --ref main

# Enable CRUX + CRUX memories (enableMemories="true") in the current repo
node ~/.local/share/zoto-agents/user-plugins.mjs init-crux --project .
```

For a first-time install on a fresh machine without keeping a `zoto-agents` checkout:

```bash
git clone --depth 1 https://github.com/zotoio/zoto-agents.git /tmp/zoto-agents-install \
  && node /tmp/zoto-agents-install/scripts/user-plugins.mjs install \
  && node ~/.local/share/zoto-agents/user-plugins.mjs verify
```

## What `install` / `update` Does

- Backs up existing `~/.cursor/plugins/local/<plugin>` folders under `~/.cursor/plugins/backups/<timestamp>/` before replacing them.
- Copies each plugin's complete standalone runtime payload (manifests, skills, agents, commands, rules, hooks, `spec/`, `cli/`, `mcp.json`, assets, metadata) using the shared manifest in `scripts/lib/user-plugin-manifest.mjs`.
- Registers `<plugin>@local` in `~/.claude/plugins/installed_plugins.json` and `~/.claude/settings.json` so Cursor discovers them on restart.
- Backs up and merges `~/.cursor/mcp.json` (preserving existing MCP servers and file permissions) to configure `d20-open-game-studio` and, when `crux-mcp-server` is present or `--install-crux-mcp` is passed, `crux-memories`.
- Initializes `~/.crux/` (`crux-memories.json` with `enableMemories: "true"`, memory directories, and `memory-index.yml`, preserving any existing files) and installs `~/.cursor/rules/crux-durable-memories.mdc`.

## CRUX Memories: Project vs. User Scope

- **Enabling memories in a repo**: run `node ~/.local/share/zoto-agents/user-plugins.mjs init-crux --project .` (or `/z-crux-init` inside Cursor and set `enableMemories: "true"` in `.crux/crux-memories.json`). This copies `CRUX.md`, prepends/refreshes the `<CRUX>` block in `AGENTS.md`, writes `.crux/crux.json` and `.crux/crux-memories.json`, creates `memories/`, and builds `.crux/memory-index.yml`.
- **How `crux-memories` MCP resolves project vs. user memories**:
  - When configured globally in `~/.cursor/mcp.json` with `--project-root $HOME --config $HOME/.crux/crux-memories.json`, `crux-mcp-server` queries the MCP client's workspace roots (`roots/list`) first.
  - **Inside a repo that has `.crux/crux-memories.json`**: `crux-memories` MCP serves **that project's** memories (using the project's `.crux/crux-memories.json`). It does **not** merge `$HOME/.crux/memories` into project queries (upstream `crux_mcp_server` returns only workspace partitions when found and does not scan `scopes.shared`). Agents should still read `~/.crux/memory-index.yml` directly when cross-repo user context applies — `~/.cursor/rules/crux-durable-memories.mdc` documents this automatically.
  - **Inside a repo without `.crux/crux-memories.json`** (or clients without MCP `roots/list`): `crux-memories` MCP falls back to `--project-root $HOME` (`~/.crux/memories/`).
- **Saving memories during work**: use `/crux-remember` to record decisions, changes, and unresolved issues immediately, `/crux-dream` after completing a unit of work, and cite memories inline as `[memory:{title}]` so the `afterAgentResponse` hook tracks references automatically. Never store secrets or credentials in memories.
