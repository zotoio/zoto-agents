# Intro Video Audio Mastering

Use when: scoring and mixing the soundtrack of a `zoto`-rendered intro video.

Every game **and** its `zoto`-rendered intro video must feature an **adaptive soundtrack** — never silent and never a flat static loop (video capture, loudness and mux procedure: `../package-and-ship/references/intro-video.md`). Build the intro audio dynamically across the video's beats:
- **0–3 s (World Hook):** Atmospheric low-intensity stem (`explore`), gentle fade-in, subtle low-pass filter opening into the reveal.
- **3–12 s (Action Escalation):** Crossfade in the high-energy stem (`action`/`climax`) synchronized on the cut/action beat, ducking smoothly under `Kokoro-82M` narration and punctuating impacts with timed `jsfxr` stings.
- **12–18 s (Payoff & Title Sting):** Drop the bed cleanly into a resonant musical resolution + `jsfxr` title sting, loudness-normalized to `-14 LUFS`.

Mix the stems, narration and stings with the `asplit` command in `../package-and-ship/references/intro-video.md`. It keeps the narration on both the output and the ducking key, which a filter label can only do with `asplit`. Keep its delays in step with the beats above.

```bash
# Verify non-silent audio stream exists (mean_volume must NOT be -91 dB / silent):
ffprobe -v error -select_streams a -show_entries stream=codec_name,sample_rate,channels -of compact public/assets/intro.mp4
ffmpeg -i public/assets/intro.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean_volume|max_volume"
```
