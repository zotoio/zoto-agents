# Choosing a Native Stack

Use when: picking between Godot, Bevy, Unity and Unreal, or checking the build gate for one.

Pick **Godot 4** when you want a mature open-source 2D/3D desktop engine with built-in **Jolt Physics** and deterministic `--write-movie` capture, **Bevy** when you want a pure-Rust ECS codebase with compile-time guarantees, or connect to an existing **Unity** (`CoplayDev/unity-mcp`) or **Unreal Engine 5** (`ChiR24/Unreal_mcp` EngineWire) editor project via MCP when the user is building in those engines.

| Stack | Choose When | Build Gate / Entrypoint |
| --- | --- | --- |
| **Godot 4 (GDScript)** | User will also edit in Godot editor; fastest iteration; broadest export targets | `godot --headless --import` → `godot --headless --check-only --script <f>.gd` → `godot --headless --quit` (grep logs for `SCRIPT ERROR`) |
| **Godot 4 (C# / .NET)** | Long unattended builds where `dotnet build` catches type errors early | `dotnet build` → `godot --headless --import` → `godot --headless --quit` |
| **Bevy (Rust ECS)** | Pure-code Rust game, thousands of entities, strict type safety | `cargo fmt` → `cargo check` → `cargo build` |
| **Unity Editor + Unity MCP** | Existing Unity project needing scene/prefab/script/test automation | `DISABLE_TELEMETRY=true uvx --from mcpforunityserver==10.3.0 mcp-for-unity --transport stdio` (ask first!) |
| **Unreal Engine 5 + EngineWire MCP** | Existing UE5 project needing Blueprint/level/lighting/Sequencer automation | `pnpm dlx unreal-engine-mcp-server@0.6.0` on `127.0.0.1:3000` (ask first!) |

Always check installed versions first (`godot --version`, `dotnet --version`, `cargo --version`) and match `project.godot` `config_version`, `.csproj` `Godot.NET.Sdk`, or `Cargo.toml` `bevy` minor version to the installed toolchain rather than guessing from memory.
