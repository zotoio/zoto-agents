# Skill Routing: Match the Need to a Specialist Skill

Use when: the brief is clear and you need the right specialist skill for a phase.

Load each specialist only when its phase begins, not all up front. Each skill's `SKILL.md` has its own intent table that points to focused references.

| Need | Skill | Primary tools and libraries |
| --- | --- | --- |
| Spec-backed planning before building (`/D20-inception`) | `d20-inception` | Zoto Spec System inception template, user-first elicitation, quick-win slice |
| Grey-box prototype, balance bots, controls and hit feel | `greybox-and-feel` | Bundled starter and bots |
| 2D browser or mobile game, tilemaps, pixel art | `engine-2d-phaser` | Phaser 4, Tiled, Pixelorama |
| 3D browser world, foliage, PBR lookdev, shaders | `engine-3d-threejs` | Three.js, EZ-Tree, Vite + TypeScript |
| Desktop native 2D/3D (Godot, Bevy, Unity MCP, Unreal MCP) | `engine-native-godot-bevy` | Godot 4 (GDScript/C# + Jolt), Bevy, Unity MCP, Unreal EngineWire MCP |
| Sky, light, reflections, water, grass, terrain | `worlds-and-atmosphere` | three-geospatial, postprocessing, Ultra Water, WeedsJS, procedural-terrains |
| Random dungeons, mazes and maps that can be finished | `procedural-levels` | Bundled tile solver, WaveFunctionCollapse |
| Hand, face or body control by webcam | `gesture-controls` | MediaPipe |
| Rigid bodies, vehicles, ragdolls, destruction, CCD | `physics-and-destruction` | Rapier 2D/3D, Jolt Physics |
| Fire, smoke, explosions, trails, optical impact | `vfx-and-particles` | three.quarks (WebGL & WebGPU), pixelfx |
| 2D/3D heroes, anime avatars, rigging, lip-sync, motion | `characters-and-animation` | Mesh2Motion, three-vrm, Rigby2D, UniRig, Kimodo, HY-Motion-1.0 |
| Autonomous enemies (vision, memory, chase, NavMesh) | `game-ai-yuka` | Yuka |
| Procedural synths, arcade SFX, AI music, local voice acting | `audio-and-music` | Tone.js, ACE-Step 1.5/v1, jsfxr, Kokoro-82M |
| Generated 2D sprites, PBR textures, 3D GLBs, Blender | `ai-asset-pipeline` | Local GPU / TRELLIS & TRELLIS.2 / Material Maker / Blender MCP / img2threejs / paid APIs |
| Online multiplayer and rooms | `multiplayer-colyseus` | Colyseus 0.18 |
| UHD production handoff and deterministic GPU batches | `d20-orchestrator` | Production handoff contract, skill compose, D20 MCP |
| Jev skill chains, design-graph steering, token-optimised routing | `skill-chain-orchestrator` | TypeSafe Jev (+ Box/images), 1024-node matrix, high-end review only |
| QA captures, intro videos, profiling, PC/Mac/iOS/Android/itch.io | `package-and-ship` | Canvas inspector, `zoto` intro video pipeline, Genex Desktop, Tauri 2, Capacitor 9, butler |

Paths are relative to the plugin's `skills/` directory, for example `skills/engine-3d-threejs/SKILL.md`.
