# Lip-Sync Handoff

Use when: spoken dialogue must move a 2D Rigby2D mouth or a 3D VRM avatar's mouth.

Voice generation and the runtime code belong to the `audio-and-music` skill: `../audio-and-music/references/sfx-and-voice-pipeline.md` (Kokoro-82M, Rigby2D tool steps, `updateVrmLipSync`).

## 2D (Rigby2D)

Generate 24 kHz `.wav` dialogue with Kokoro-82M, save it into your `--root` folder, then invoke Rigby2D's `add_audio_track` and `lip_sync` tools (supporting loudness/text alignment, Rhubarb cues, Papagayo/Moho `.dat`, or on-device Whisper) to auto-key mouth visemes before exporting to Phaser 4 / Godot 4 / Unity.

## 3D (VRM)

Drive `vrm.expressionManager.setValue("aa" | "ih" | "ou" | "ee" | "oh", weight)` from a lightweight `AnalyserNode` envelope or pre-baked phoneme cue JSON.
