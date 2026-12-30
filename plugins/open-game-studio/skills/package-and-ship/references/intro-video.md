# `zoto` Intro Video and Adaptive Soundtrack Mastering

Use when: producing, scoring, verifying or embedding a finished game's intro video (refinement Rung 8 / legacy Stage 8).

Script paths are relative to the `package-and-ship` skill folder. Run commands from the game project and prefix them with that folder.

## Standing studio rules

> **All games must have creative and engaging intro videos, rendered on `zoto`.**
> **All intros and games must have an adaptive soundtrack.**

Every finished game ships with a short, high-craft intro video: **never** a silent software-rendered clip, **never** a static title screen, and **never** a flat static music loop. Do not start it during the quick-win slice.

## 1. Render on real GPU hardware (`zoto` RTX 4090)

Use GPU-accelerated rendering, never SwiftShader or a CPU fallback.

- **Browser games (Three.js / Phaser 4):** drive a choreographed camera and gameplay script against `http://127.0.0.1:5188` with hardware GPU Chromium (`--enable-gpu`, real WebGL2/WebGPU), or capture the headed GPU window with `ffmpeg` (`x11grab` / NVENC `h264_nvenc`). `scripts/capture_webgl_60fps.mjs` does deterministic 1080p60 frame stepping with `--headed`, `--choreography` and `--nvenc`.
- **Godot 4:** deterministic GPU movie capture (`godot --write-movie artifacts/intro_raw.avi --fixed-fps 60`) or hardware display capture on `zoto`.
- **Bevy / Unity / Unreal:** capture offscreen or sequencer frames at 60 fps on `zoto` and encode with `ffmpeg`.

## 2. Direct it like a real trailer

10–25 seconds, 1280x720 or 1920x1080, 30–60 fps.

| Time | Picture | Audio |
| --- | --- | --- |
| 0–3 s (Hook & World) | Dramatic camera sweep or atmospheric establishing beat that sets the mood immediately | Low-intensity `explore` stem, gentle fade-in, subtle low-pass filter opening into the reveal |
| 3–12 s (Core Action & Juice) | Choreographed real gameplay: signature verb, enemy pressure, hits/VFX, escalating stakes | Crossfade into the high-energy `action`/`climax` stem on the cut or action beat, duck smoothly under narration, punctuate impacts with timed `jsfxr` stings |
| 12–18 s (Payoff & Title Sting) | Clean climax cutting into a readable game title and tagline | Drop the bed cleanly into a resonant musical resolution plus a `jsfxr` title sting |

## 3. Adaptive soundtrack and real mixed audio (mandatory)

Never silent, never a flat static loop. Master an adaptive soundtrack from the `audio-and-music` skill: BPM/key-locked ACE-Step / Tone.js stems that build from the atmospheric opening into action escalation, speed/intensity beats and title resolution, ducked under `Kokoro-82M` narration and punctuated by `jsfxr` impact/UI stings. Keep the track's `MusicSeed`. Loudness-normalize to `-14 LUFS` and encode H.264 `yuv420p` + AAC with `-movflags +faststart` for universal browser and GitHub playback.

Mix stems, narration and stings onto the GPU capture (adjust the delays to your cut points):

```bash
# explore -> action on beat (3.0s), duck under Kokoro narration, timed jsfxr sting, -14 LUFS.
# asplit: a filter label can be consumed once. apad: stops the sidechain cutting the bed when narration ends.
ffmpeg -y \
  -i artifacts/intro_raw_gpu.mp4 \
  -i assets/audio/stem_explore.ogg \
  -i assets/audio/stem_action.ogg \
  -i assets/voice/intro_vo.wav \
  -i assets/sfx/title_sting.wav \
  -filter_complex "\
    [1:a]volume=0.40,afade=t=in:st=0:d=0.6,afade=t=out:st=13.5:d=1.5[s1]; \
    [2:a]volume=0.45,afade=t=in:st=3.0:d=1.0,afade=t=out:st=13.5:d=1.5[s2]; \
    [s1][s2]amix=inputs=2:normalize=0[bgm]; \
    [3:a]adelay=800|800,volume=1.0,asplit=2[vo][vokey]; \
    [4:a]adelay=11200|11200,volume=0.9[sting]; \
    [vokey]apad[key]; \
    [bgm][key]sidechaincompress=threshold=0.04:ratio=6:attack=25:release=250[ducked]; \
    [ducked][vo][sting]amix=inputs=3:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]" \
  -map 0:v:0 -map "[aout]" \
  -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart \
  -c:a aac -b:a 192k -ar 48000 \
  public/assets/intro.mp4
```

If the audio is already mixed into one file, `intro_video.mjs master` applies the loudness target and encoding settings.

## 4. Verify the muxed file

It must have an active, non-silent audio track (a `mean_volume` of -91 dB is digital silence):

```bash
ffprobe -v error -show_entries stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate -of compact public/assets/intro.mp4
ffmpeg -i public/assets/intro.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean_volume|max_volume"
```

`intro_video.mjs check` runs both and exits 1 on a missing or silent track. Watch the video, and run the Jev gameplay visual-QA gate on its keyframes.

## 5. Poster frame

Take it from the peak visual frame, never frame 0 if the video fades in from black:

```bash
ffmpeg -y -ss 00:00:06 -i public/assets/intro.mp4 -frames:v 1 -q:v 2 public/assets/intro-poster.png
```

## 6. Embed in the game's `README.md`

The clickable poster fallback keeps a preview on GitHub even where inline `<video>` tags don't autoplay:

```markdown
## Intro Video

[![Watch the intro video](public/assets/intro-poster.png)](public/assets/intro.mp4)

<video src="public/assets/intro.mp4" poster="public/assets/intro-poster.png" controls playsinline width="100%"></video>
```

For GitHub-hosted releases or PRs where a raw repo MP4 needs external hosting or GitHub user-attachment drag-and-drop, keep the clickable poster image linked to the hosted video URL and commit the poster PNG.

## 7. Optional in-game attract / intro mode

Play `public/assets/intro.mp4` (or the live scripted camera attract sequence with the same adaptive audio cues) on the title screen, with instant skip on any key, click or tap and a mute toggle.

## Script

```bash
node scripts/intro_video.mjs check <mp4>
node scripts/intro_video.mjs poster <mp4> [--at 00:00:06] [--out <png>]
node scripts/intro_video.mjs master <input> --out <mp4> [--lufs -14]
node scripts/intro_video.mjs readme-embed --video <path> --poster <path>
```

Run `node scripts/intro_video.mjs --help` for options and exit codes. Needs `ffmpeg` and `ffprobe`.
