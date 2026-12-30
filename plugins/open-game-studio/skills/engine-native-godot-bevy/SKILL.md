---
name: engine-native-godot-bevy
description: "Build native games and engine-rendered video with Godot 4 (built-in Jolt Physics) or Bevy (Rust), or drive an existing Unity or Unreal editor project over MCP. Use when the user asks for a native or desktop game, Godot, GDScript, Godot C#, .tscn scene generation, Bevy or Rust ECS, Unity MCP, Unreal Engine 5, Blueprints, Sequencer, headless movie or offscreen capture, or safe save loading. Covers silent engine traps, deterministic capture and ask-first editor security."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.1"
  repos: htdt/godogen, Donchitos/Claude-Code-Game-Studios, jrouwe/JoltPhysics, CoplayDev/unity-mcp, ChiR24/Unreal_mcp
---

# Native Engines: Godot 4, Bevy, Unity MCP and Unreal MCP

For games built in a native engine rather than the browser. Done means the project builds cleanly on the installed toolchain, plays, and any capture or editor automation was done safely.

## Always-on rules

- Check installed versions first (`godot --version`, `dotnet --version`, `cargo --version`) and match project files to them, not to memory.
- Godot: generate `.tscn` files with `extends SceneTree` builders, never by hand-editing text.
- Godot exits `0` even after a runtime script error: grep output for `SCRIPT ERROR`, and wrap `godot` in `timeout`.
- Never use `str_to_var()`, `ConfigFile` or `get_var(true)` on untrusted data; it executes code. Use JSON plus validation.
- Unity and Unreal MCP run code inside the user's live editor: **ask first** and save open scenes.
- Editor bridges stay on loopback or `stdio`. Shared rules: [security-and-cost.md](../game-director/references/security-and-cost.md).

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| Which engine; build gate for a stack | Choose by the user's project and toolchain | `references/stack-choice.md` |
| Godot 4 scene generation (SceneTree at build time) | Build leaf scenes first, check node counts, then save | `references/godot4-guide.md` |
| Godot serialization and physics traps | Jolt setting, owner rules, primitive colliders, silent failures | `references/godot-traps.md` |
| Godot deserialization security: saves, mods, network strings | Ban `str_to_var`, `ConfigFile` and `get_var(true)` on untrusted data | `references/godot-traps.md` |
| Deterministic movie capture | `--write-movie` with fixed fps, scripted input, then ffmpeg | `references/godot4-guide.md`; release videos: `../package-and-ship/references/intro-video.md` |
| Bevy game, or offscreen `RenderTarget::Image` capture | Pin versions; dedicated capture binary with manual time steps | `references/bevy-guide.md` |
| Unity via Unity MCP | Ask first; loopback or `stdio`; `DISABLE_TELEMETRY=true`; never `--no-safety-checks` | `references/unity-and-unreal-mcp.md` |
| Unreal via EngineWire MCP | Ask first; loopback `127.0.0.1:3000`; OpenTunnel off; keep the capability token out of git and transcripts | `references/unity-and-unreal-mcp.md` |

## Done when

- The stack's build gate passes and logs show no `SCRIPT ERROR` (or compile errors).
- Saves and user content load only through validated JSON.
- Captured frames are checked by eye: not black, not white, correct camera.
- Any editor MCP was approved by the user and bound to loopback or `stdio`.
