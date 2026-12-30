# Bevy (Rust ECS) Setup & Offscreen Capture Guide

Use when: building a Bevy game or capturing Bevy frames offscreen.

## High-Impact Rules

1. Keep every `bevy_*` crate pinned to the exact same Bevy minor version.
2. Add `[profile.dev] opt-level = 1` and `[profile.dev.package."*"] opt-level = 3` so dev builds stay playable.
3. Verify current API shapes in `~/.cargo/registry/src/.../bevy-*` rather than guessing from older releases.
4. Enable `features = ["jpeg"]` on `bevy` if glTF textures use `.jpg` (otherwise textures silently load white).
5. Capture headless Linux builds with a dedicated offscreen binary using `RenderTarget::Image` and `TimeUpdateStrategy::ManualDuration`, never the windowed binary under virtual X.

## Cargo Manifest Pattern

Resolve the latest stable release with `cargo add bevy`, pin the exact version, and optimize dependencies in dev builds:

```toml
[dependencies]
bevy = { version = "0.18.0", features = ["jpeg"] } # replace with version resolved by `cargo add bevy`

[profile.dev]
opt-level = 1

[profile.dev.package."*"]
opt-level = 3
```

## Project Layout

- `src/main.rs` — minimal entrypoint launching `App` from `lib.rs`
- `src/lib.rs` — single `App` wiring point (`DefaultPlugins` + `GamePlugin`)
- `src/game/` — domain plugins (player, enemies, physics, UI, audio)
- `src/bin/capture.rs` — dedicated deterministic offscreen capture binary
- `assets/` — runtime-loaded assets only (keep screenshots and raw generation inputs outside `assets/`)

## Offscreen Headless Capture Checklist

Do not capture the windowed binary under virtual X on headless Linux (window initialization can panic). Build `src/bin/capture.rs` reusing `GamePlugin`:

1. Configure `DefaultPlugins` with `WindowPlugin { primary_window: None, exit_condition: ExitCondition::DontExit, ..default() }`, disable `WinitPlugin`, and add `ScheduleRunnerPlugin`.
2. Allocate the target `Image` directly via `world_mut().resource_mut::<Assets<Image>>()` **before** camera and `OnEnter` systems run (deferred `Commands` allocation produces black first frames).
3. Point the camera at `RenderTarget::Image(handle)` and drive deterministic stepping with `TimeUpdateStrategy::ManualDuration(Duration::from_secs_f64(1.0 / 30.0))`.
4. Save frames via Bevy's `Screenshot::image(handle)` observer and encode:
   ```bash
   cargo run --bin capture -- frames screenshots/result 300
   ffmpeg -y -framerate 30 -i screenshots/result/frame%05d.png \
     -c:v libx264 -pix_fmt yuv420p -movflags +faststart screenshots/result/video.mp4
   ```
5. Check Bevy's `headless_renderer` and `screenshot` examples in the installed crate source if any type name moved in your resolved Bevy minor release.
