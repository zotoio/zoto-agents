---
name: audio-and-music
description: "Local-first game audio with Tone.js adaptive Web Audio, ACE-Step AI music, jsfxr procedural SFX and Kokoro voice acting with lip-sync. Use when the user asks for game music, an adaptive soundtrack, sound effects, engine or weapon sounds, beat-reactive visuals, voice lines, narration, lip-sync, seamless loops or intro video audio, or mentions Tone.js, ACE-Step, jsfxr, Kokoro or .ogg and .wav game assets."
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.6.1"
  repos: Tonejs/Tone.js, ACE-Step/ACE-Step-1.5, ACE-Music/ACE-Step, chr15m/jsfxr, hexgrad/kokoro, htdt/godogen
---

# Game Audio, Music, SFX & Voice

Four local-first, commercially safe tools (Tone.js, ACE-Step, jsfxr, Kokoro) with no paid cloud subscription, for anyone adding sound to a game or its intro video. Done means a living adaptive soundtrack, punchy SFX, voice where needed, and verified non-silent intro audio.

## Always-on rules

- Every game and its `zoto`-rendered intro video has an adaptive soundtrack that responds to state, intensity, speed, transitions and beats. Never silent, never a flat static loop.
- Engine, shooting and action sounds become part of the music. Each track owns a deterministic `MusicSeed`; player actions feed an `ActionPhraseLooper` whose groove charges boost toward an Ultra-Bass Drop (`../game-director/references/standing-rules.md`).
- Sequence: `jsfxr` + Tone.js at Rung 2; ACE-Step, full `MusicSeed` coupling and Kokoro at Rung 5; final mix at Rung 8. No GPU audio generation before the quick win.
- Browser audio: `await Tone.start()` on the first user gesture, use `Tone.getTransport()`, pre-allocate synths, pause on hidden tabs, persist mute, dispose on teardown.
- Loopback only. Never run ACE-Step v1 `infer-api.py` / `trainer-api.py` or `kokoro/demo/app.py`; never pass `--share`.
- Keys (`ACESTEP_API_KEY`, `HF_TOKEN`) come from env vars only, never `config.json` or `--api-key`.
- Never load untrusted `.pt`/`.ckpt` files. Never statically link GPL-3.0 `espeak-ng` into a game binary.

## Intent decision table

| Intent or trigger | What to do | Load reference / run script |
| --- | --- | --- |
| First game-feel sounds, retro or UI SFX, WAV baking | Use `jsfxr`; pre-render buffers once, jitter pitch 5% | `references/jsfxr-sfx.md` |
| Browser audio setup, mixing, ducking, beat-reactive visuals | Build Tone.js buses; unlock on gesture | `references/tone-js-runtime.md` |
| Soundtrack that follows intensity, speed, pause, stings | Layer same-BPM/key stems; switch on beat boundaries | `references/tone-js-runtime.md` |
| Track or level musical identity; wire the whole system | Derive a `MusicSeed`; wire the six coupled components | `references/adaptive-music-seed.md` |
| Vehicle engine, thruster, turbine or charge sound | Three-layer bassy synth locked to the chord, never a raw drone | `references/engine-bass-synth.md` |
| Weapons, pickups, impacts in key; music reacts to play | Tune to chord, quantize within 32 ms, feed telemetry back | `references/action-sfx-conductor.md` |
| Player accelerate/brake/shoot becomes a loop | Record into `ActionPhraseLooper`; score the groove | `references/action-phrase-looper.md` |
| Boost or overdrive build and payoff | Charge from groove; build tension; trigger the Ultra-Bass Drop | `references/ultra-bass-drop.md` |
| Full instrumentals, boss themes, biome stems | ACE-Step 1.5 on `127.0.0.1:8001` (v1 is legacy) | `references/acestep-workflow.md`; run `python3 scripts/acestep_client.py --help` |
| Seamless bar-aligned loop | Equal-power crossfade; ship `.ogg` plus Safari/iOS fallback | `references/acestep-workflow.md`; run `python3 scripts/loop_audio.py --help` |
| NPC barks, narration, voice lines, lip-sync | Bake WAV with Python Kokoro; audit `tar`/`sharp` if using `kokoro-js` in Node; hand off to Rigby2D or VRM | `references/kokoro-voice-lipsync.md` |
| Intro or trailer audio | Build the beats over the video, `-14 LUFS`, verify non-silent | `references/intro-audio-mastering.md`; `../package-and-ship/references/intro-video.md` |
| Install or run audio servers and models, keys, checkpoints | Check guardrails and licences first | `references/security-local-audio.md`; `../game-director/references/security-and-cost.md` |

## Scripts

Both take `--help`. The client reads `ACESTEP_API_URL` (default `http://127.0.0.1:8001`) and `ACESTEP_API_KEY` from the environment only.

```bash
python3 <this-skill-dir>/scripts/acestep_client.py health
python3 <this-skill-dir>/scripts/loop_audio.py <input> -o <loop.ogg> --bpm <bpm> --bars <n>
```

## Done when

- Audio starts only after a user gesture, mute persists, and restarts never double-layer music.
- The soundtrack audibly changes with gameplay, with transitions on the beat.
- Each track has its own `MusicSeed`; action SFX are in key and the player loop, boost build and drop respond.
- Loops are bar-aligned and seamless, with `.ogg` and `.mp3`/`.m4a` fallback for browsers.
- The intro MP4 has an active audio stream (`mean_volume` not -91 dB) at `-14 LUFS`.
- No key sits in a file or CLI flag, and audio servers are bound to loopback.
- With several games in one workspace, the audio stack lives in `packages/audio` (`@demos/audio`).
