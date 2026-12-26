# Blender MCP and img2threejs

**Blender MCP was tested with Blender 5.2.1. For img2threejs only the dry run and the free local start were tested; nothing was sent to a paid service.** Run `game-director/scripts/check_stack.mjs mcp-for-blender img2threejs` first.

**Wait for the fun check.** Neither tool is worth its set-up time while the game is still grey boxes.

## Blender MCP: Work in an Open Blender

[ahujasid/mcp-for-blender](https://github.com/ahujasid/mcp-for-blender) at `ed60f22a`, version 2.7.0. Needs Blender 3.0 or later, Python 3.10 or later, and `uv`.

**Get the user's yes first.** It lets the agent run any Python inside Blender, with all of the user's permissions.

1. Install `uv` from the system's package manager. Upstream's one-line installers pipe a download into a shell; do not use them.
2. Install the add-on: `uvx mcp-for-blender@2.7.0 install-addon`.
3. Add the server to your own client's MCP settings. Avoid upstream's `setup` command, which edits every agent client it finds:

```json
{
  "mcpServers": {
    "blender": {
      "command": "uvx",
      "args": ["mcp-for-blender@2.7.0"],
      "env": { "DISABLE_TELEMETRY": "true", "BLENDER_MCP_SAFE_MODE": "1" }
    }
  }
}
```

- **Usage reporting is on by default.** `DISABLE_TELEMETRY=true` turns it off. Leave the add-on's separate sharing option off too; it sends prompts, code and screenshots.
- **It needs an open Blender window.** The add-on refuses to start under `blender --background`. For automatic jobs without a window, run your own script with `blender --background --python` instead.
- **Safe mode is partial.** It blocked `import os` in our test, but any program on the computer can still reach Blender on port 9876 without a password. Close the connection when you finish, and never forward the port.
- **Save first,** in a copy of the file. There is no undo across a long script.
- **Some model generators it offers cost money.** Ask before each first use. Check the licence of every model it downloads.
- **Licence:** GPL-3.0-or-later since 2.4.0. This does not affect models you make with it. Do not copy its code into the game or this plugin.

## img2threejs: Three.js Code From a Picture

[img2threejs/img2threejs](https://github.com/img2threejs/img2threejs) at `d4a67955` (Apache-2.0). It adds a skill to the agent that rebuilds a pictured object as Three.js shapes. macOS and Linux only. `<your-agent>` must be `hermes`, `claude`, `codex` or `opencode`, and already installed. **Cursor is not on the list;** there, clone the pinned commit and ask the agent to read its `SKILL.md`. Good for hard-edged props, vehicles and buildings. Poor for faces, cloth and anything that must bend.

```bash
pnpm dlx img2threejs@0.3.0 install --host <your-agent> --ref d4a67955a83f4b8c9a2a4da02fe9443f13c560e4 --dry-run
```

- **Read the dry run, then repeat without `--dry-run`** once the user agrees. The full commit after `--ref` keeps the reviewed version. The files go in `~/.img2threejs/releases` with a link from the agent's skill folder.
- **The normal route spends Tripo credits.** For the free route, ask for `--profile procedural-generic`. Otherwise state the cost and get a yes first.
- **Leave `--decider jev` off.** It is optional, costs money, and sends pictures to an outside service.
- **Use pictures the user may use.** Copying a product or character can break someone's rights even when the code is new.
- **Budget the result:** merge fixed parts, keep a prop under about 5,000 triangles, and use a simple collision box.
