# Playtest Rounds and Ultra 60 fps Fallbacks

Use when: stress-playing the build, checking restarts, leaks and frame times (Rung 7, legacy Stage 8b).

Script paths are relative to the `package-and-ship` skill folder. Run commands from the game project and prefix them with that folder.

## Performance target

Default to **Ultra 60 fps** on capable GPUs, with adaptive quality (`@demos/quality` or the starter `src/quality/`) so weaker devices stay playable: capability-based Auto preset, `targetFps` / `fpsPolicy` (`quality-first` on mobile and low-power: lock 60/40/30 before visual cuts), hysteresis governor, persisted settled level, and a manual Auto/Mobile/Low/Medium/High/Ultra override. Keep the WebGL2 fallback when WebGPU is absent, and the `?grey` toggle. Full contract: `../../game-director/references/adaptive-quality.md`.

## The four rounds

`scripts/playtest_rounds.mjs` plays a bot, a player who does nothing, random key mashing and a phone-sized screen. It checks for errors, restart time and memory growth over ten restarts, measures frame time, and writes `report.json` with a contact sheet of pictures. It needs the test hooks (`window.__GAME_TEST_HOOKS__`) that `--greybox` sets up.

## Loop

1. **Look at the contact sheet.** A run can pass every check and still look wrong.
2. **Fix the worst problem, then run again.** Do at least three rounds.
3. **Add a round played by the user**, because scripts cannot judge fun.

If the report says frame time was **not measured**, the browser had no real GPU. Measure on real hardware.

## Script

```bash
node scripts/playtest_rounds.mjs --url http://127.0.0.1:5188 --out artifacts/playtest [--seconds 12]
```

This script has no `--help` flag; the usage line above and its file header list every option. It accepts local URLs only and needs `playwright` in the current project. Exit codes: 0 all measured checks passed, 1 a check failed, 2 bad usage.
