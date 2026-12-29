---
name: audio-and-music
description: Complete 4-pillar local-first game audio stack unifying Tone.js (v15+ real-time adaptive Web Audio synths & FFT reactivity), ACE-Step (local AI music composition with ACE-Step 1.5 MIT primary + v1 Apache-2.0 notes and equal-power seamless looping), jsfxr (chr15m/jsfxr zero-dependency public-domain procedural arcade/retro SFX & WAV baking), and Kokoro (hexgrad/kokoro Kokoro-82M Apache-2.0 local voice acting, NPC barks, narration, and lip-sync handoff to Rigby2D & 3D VRM rigs). Includes local-only security guardrails and ffmpeg audio mastering for zoto-rendered intro videos. Use for game music, SFX, voice acting, lip-sync, adaptive audio, or trailer audio.
license: MIT
metadata:
  plugin: open-game-studio
  version: "1.4.0"
  repos: Tonejs/Tone.js, ACE-Step/ACE-Step-1.5, ACE-Music/ACE-Step, chr15m/jsfxr, hexgrad/kokoro, htdt/godogen
---

# Game Audio, Music, SFX & Voice: The 4-Pillar Local Stack

> **Standing Studio Rules:**
> 1. **All intros and games must have an adaptive soundtrack.** Every game *and* its `zoto`-rendered intro video must dynamically respond to gameplay state, intensity, speed, transitions, and beats — never silent and never a flat static loop.
> 2. **Engine sounds, shooting, and other action sounds must become part of the music during play, and the music must adapt to player actions while still owning its overall track-specific music seed.** Engine synths, weapons, drifts, pickups, and impacts harmonize with the active level/circuit's `MusicSeed`, while player action telemetry feeds back into fills, ducking, and filter/voicing sweeps without losing the track's identity.

Open Game Studio unifies **four complementary, local-first, commercially safe audio tools** so every game has a living adaptive soundtrack, punchy SFX, expressive voice acting, and broadcast-ready intro-video audio without paid cloud subscriptions:

| Pillar | Library / Model | License | Best For | Runtime Footprint |
| --- | --- | --- | --- | --- |
| **1. Adaptive Synth & Mix** | **Tone.js** (`tone@^15.1.22`) | MIT | Real-time procedural music, dynamic combat layering, FFT visual reactivity, ducking/mixing buses | Browser Web Audio |
| **2. AI Music Composition** | **ACE-Step 1.5** (`ACE-Step/ACE-Step-1.5`; v1 `ACE-Music/ACE-Step` noted) | MIT (1.5) / Apache-2.0 (v1) | Full instrumentals, boss themes, biome loops, intro-video scores | Local GPU server (`127.0.0.1:8001`) -> `.ogg`/`.mp3` |
| **3. Instant Arcade / Retro SFX** | **jsfxr** (`chr15m/jsfxr@1.4.1`) | Unlicense (Public Domain) | Zero-asset coins, lasers, jumps, hits, explosions, UI blips — live or baked to `.wav` | 0 runtime deps, 0 CVEs, browser/Node/CLI |
| **4. Local Voice Acting & Lip-Sync** | **Kokoro-82M** (`hexgrad/kokoro@0.9.4`, `kokoro-js@1.2.1`) | Apache-2.0 (code & weights) | NPC barks, narrator/intro voiceover, 54 voices across 8 languages, viseme lip-sync handoff | Local Python 24 kHz WAV (preferred) or WebGPU/WASM |

**Sequencing along the refinement ladder:** Start **Rung 2 (Core Loop Feel)** with **`jsfxr` + `Tone.js`** (zero asset wait, five sounds cover 80% of game feel: action, hit, hurt, reward, end). Add **`ACE-Step 1.5`** adaptive music loops, full `MusicSeed` coupling, and **`Kokoro-82M`** voice lines at **Rung 5 (Art Direction & Audio)** once the quick-win core loop is proven fun, then mix all four into the **`zoto`-rendered intro video** at **Rung 8 (Intro Video, Security & Release)**. Do not front-load GPU audio generation ahead of the quick win.

---

## Pillar 1: Real-Time Adaptive Audio & FFT Reactivity (`Tone.js` v15+)

```bash
pnpm add tone
```

### Non-Negotiable Browser Audio Rules
1. **Unlock on first user gesture:** Call `await Tone.start()` inside the first click/tap/keydown handler, never at top-level module load.
2. **Use `Tone.getTransport()`** (Tone v15 deprecated the legacy `Tone.Transport` singleton property).
3. **Never allocate synths inside hit/fire callbacks:** Pre-allocate a fixed synth pool and trigger with `Tone.now()`.
4. **Pause on hidden tabs** (`document.visibilitychange`) and persist a mute toggle in `localStorage`.
5. **Dispose on scene teardown:** Call `.dispose()` on synths, players, effects, analysers, and `Tone.getTransport().cancel()` so restarts never double-layer music.

```ts
import * as Tone from "tone";

export class GameAudio {
  private unlocked = false;
  private muted = false;
  private readonly master = new Tone.Gain(0.8).toDestination();
  private readonly musicBus = new Tone.Gain(0.6).connect(this.master);
  private readonly sfxBus = new Tone.Gain(0.9).connect(this.master);
  private readonly fft = new Tone.Analyser("fft", 64);
  private readonly sfx = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "triangle" },
    envelope: { attack: 0.005, decay: 0.12, sustain: 0.05, release: 0.15 },
  }).connect(this.sfxBus);
  private readonly boom = new Tone.MembraneSynth({
    pitchDecay: 0.06,
    octaves: 5,
    envelope: { attack: 0.002, decay: 0.35, sustain: 0, release: 0.2 },
  }).connect(this.sfxBus);

  constructor() {
    this.musicBus.connect(this.fft);
  }

  async unlock(): Promise<void> {
    if (this.unlocked) return;
    await Tone.start();
    this.unlocked = true;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.master.gain.rampTo(muted ? 0 : 0.8, 0.05);
  }

  /** Duck music briefly during voice lines or heavy boss impacts. */
  duckMusic(durationSec = 1.2, level = 0.25): void {
    const now = Tone.now();
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.rampTo(level, 0.08, now);
    this.musicBus.gain.rampTo(0.6, 0.35, now + durationSec);
  }

  /** Low-frequency energy [0..1] for beat-reactive lighting, bloom, or HUD pulse. */
  getBassEnergy(): number {
    if (!this.unlocked || this.muted) return 0;
    const bins = this.fft.getValue() as Float32Array;
    const db = (bins[1] + bins[2] + bins[3]) / 3;
    return Math.max(0, Math.min(1, (db + 90) / 70));
  }

  playPickup(combo = 0): void {
    if (!this.unlocked || this.muted) return;
    const notes = ["C5", "D5", "E5", "G5", "A5", "C6"];
    this.sfx.triggerAttackRelease(notes[combo % notes.length], "16n", Tone.now());
  }

  playExplosion(): void {
    if (!this.unlocked || this.muted) return;
    this.boom.triggerAttackRelease("C2", "8n", Tone.now());
  }

  dispose(): void {
    Tone.getTransport().stop();
    Tone.getTransport().cancel();
    this.sfx.dispose();
    this.boom.dispose();
    this.fft.dispose();
    this.musicBus.dispose();
    this.sfxBus.dispose();
    this.master.dispose();
  }
}
```

### Adaptive Soundtrack Architecture (Mandatory for Games & Intros)
Never ship a single flat static music loop. Wire your game's simulation state into an **adaptive music controller** using vertical stem layering, horizontal beat-synced transitions, and live DSP modulation:

- **Vertical stem layering (`intensity` `0..1`):** Generate 2–3 ACE-Step 1.5 stems (or Tone.js synth parts) at the **exact same BPM and key** — e.g., `explore` (pads/bass), `action` (+drums/arps), `climax` (+lead/brass) — sync them on `Tone.getTransport()`, and smoothly ramp stem gains on gameplay state changes (`setIntensity(v)`).
- **Speed, tension & menu filters:** Route `musicBus` through a `Tone.Filter(18000, "lowpass")`: sweep cutoff down to `~650 Hz` when paused/in menus, open it brightly during bursts/boosts, and scale `Tone.getTransport().bpm.rampTo(baseBpm * (1 + 0.12 * speedNorm), 0.5)` for racing/chase escalation (when using Tone.js synth/sequenced layers).
- **Beat-synced horizontal transitions & stings:** Quantize state changes, boss intros, level clears, and game-over stings to musical boundaries via `Tone.getTransport().scheduleOnce(() => triggerSting(), "@4n")` (or `"@1m"`) so transitions always land on the beat.

```ts
export class AdaptiveSoundtrack {
  private readonly filter = new Tone.Filter(18000, "lowpass");
  private readonly gains: Record<"explore" | "action" | "climax", Tone.Gain>;
  private readonly players: Tone.Player[] = [];

  constructor(dest: Tone.ToneAudioNode, urls: Record<"explore" | "action" | "climax", string>) {
    this.filter.connect(dest);
    this.gains = {
      explore: new Tone.Gain(1).connect(this.filter),
      action: new Tone.Gain(0).connect(this.filter),
      climax: new Tone.Gain(0).connect(this.filter),
    };
    for (const [key, url] of Object.entries(urls) as Array<[keyof typeof this.gains, string]>) {
      const p = new Tone.Player({ url, loop: true }).connect(this.gains[key]).sync().start(0);
      this.players.push(p);
    }
  }

  /** Drive layers from gameplay intensity [0..1], speed [0..1], and pause state. */
  setState({ intensity, speed = 0, paused = false }: { intensity: number; speed?: number; paused?: boolean }): void {
    const t = Math.max(0, Math.min(1, intensity));
    Tone.getTransport().scheduleOnce((time) => {
      this.gains.explore.gain.rampTo(1 - t * 0.25, 0.35, time);
      this.gains.action.gain.rampTo(Math.min(1, t * 1.4), 0.35, time);
      this.gains.climax.gain.rampTo(Math.max(0, (t - 0.55) / 0.45), 0.35, time);
      const cutoff = paused ? 650 : 2800 + Math.max(t, speed) * 15200;
      this.filter.frequency.rampTo(cutoff, 0.25, time);
    }, "@4n");
  }

  dispose(): void {
    this.players.forEach((p) => p.dispose());
    Object.values(this.gains).forEach((g) => g.dispose());
    this.filter.dispose();
  }
}
```

### Musical SFX & Track-Seeded Bidirectional Adaptation (Mandatory During Play)
Action sounds should never clash harmonically or rhythmically with the soundtrack. Structure every game's live audio around six coupled components (full reusable `@demos/audio`-ready TypeScript implementations live in `references/sfx-and-voice-pipeline.md`):

1. **Deterministic Track Music Seed (`MusicSeed`):** Every track, circuit, biome, or level owns a deterministic musical identity — `bpm`, `rootMidi`, `mode`/scale intervals, `chords` progression, `motif` intervals, and `timbre` preset — derived from its track seed so the level stays unmistakably recognizable even under heavy combat or high-speed modulation.
2. **Multi-Layered Bassy Synth Engines (`HarmonicEngine` — never a single raw turbine drone):** Continuous vehicle engines, hover turbines, thrusters, and charge beams must be synthesized as rich multi-layered bassy synths locked to the active chord:
   - **Sub-bass foundation:** deep warm sine/triangle sub-oscillator locked to the active chord root or fifth (smooth portamento on chord changes).
   - **Resonant mid-bass synth layer:** detuned saw/pulse pair (analog/Reese-style) through soft drive and a resonant low-pass filter whose **cutoff and Q open dynamically with RPM, throttle, and load**.
   - **Upper harmonic & texture layers:** fifth/octave harmonic synth shimmer plus a subtle band-passed air/drive layer that swells during **boost, slipstream, or overdrive** — all harmonically locked to the track's `MusicSeed`.
3. **Scale-Tuned & Micro-Quantized Action / Weapon SFX (`MusicalActionSfx`):** Shooting, bursts, drift ticks, boost pads, warp rings, crystal shatters, reloads, and impacts pull pitches from the active chord/scale (or pitch-shift cached `jsfxr` buffers via `playbackRate = targetHz / baseHz`) and micro-quantize to a tight low-latency 16th/32nd-note groove pocket (`<= 32 ms` max wait so controls stay razor-snappy while locking into the beat).
4. **Live Player-Action Phrase Looper (`ActionPhraseLooper`):** *"A sequence of user accelerated brake shoot sounds become a loop for the track to adapt around."* Capture sequences of player actions (`accel` surges, `brake`/drift drops, `shoot` bursts, `boost`, `impact`) onto a rolling 1–2 bar (16- or 32-step) quantized grid storing action timbre, scale degree, beat-lock timing accuracy, and decaying loop energy. On subsequent bars the captured phrase replays subtly as a chord-following musical ostinato — organically decaying and morphing as new player actions overwrite steps — while the seeded soundtrack carves rhythmic pockets on occupied steps and answers open gaps with call-and-response fills and bass/percussion counter-accents.
5. **Groove Scoring → Boost Bar → Cranking Build-to-Ultra-Bass Drop (`GrooveDropController`):** `ActionPhraseLooper.evaluateGroove()` scores the player's live loop for musical quality — **beat-lock accuracy**, **rhythmic syncopation & multi-action variety** across `accel`/`brake`/`shoot`, and **non-spam density** (peaking around `25%–55%` step occupancy, penalizing button-mashing spam). Higher groove scores feed **gameplay boost/overdrive meter charge** faster; as groove + boost climb, `GrooveDropController` cranks a **tension build** (music high-pass resonant sweep thinning low-end, accelerating `8n -> 16n -> 32n` snare/hat roll, and scale-locked harmonic riser) that slams into an **Ultra-Bass Drop** (sub-impact 808 slam + detuned chord-root Reese roar + filter open + quarter-note sidechain pump) the moment the player activates boost/overdrive.
6. **Bidirectional Music Adaptation (`ActionAdaptiveConductor`):** Live player action telemetry (`engineLoad`, `fireCadence`, `weaponHeat`, `driftChain`, `combo`, `impactEnergy`) plus the looper's active step mask feed back into the soundtrack to trigger scale-locked call-and-response fills, stem ducking/re-voicing, rhythmic sidechain accents, and filter/resonance sweeps — always bounded by the track's own `MusicSeed`.

```ts
// High-level API wiring (placeholder IDs — substitute the user's own track/level ID; see references/sfx-and-voice-pipeline.md for full classes)
const seed = createTrackMusicSeed("track-01"); // deterministic BPM, key, mode, chords, motif, timbre
const harmony = new TrackHarmonyClock(seed);
const engine = new HarmonicEngine(audio.sfxBus, harmony);     // 3-layer bassy synth (sub + Reese mid-bass + shimmer/air)
const actions = new MusicalActionSfx(audio.sfxBus, harmony);  // scale-tuned, <=32ms micro-quantized weapons/drifts/pickups
const conductor = new ActionAdaptiveConductor(audio.musicBus, musicFilter, harmony);
const looper = new ActionPhraseLooper(audio.musicBus, harmony, {
  steps: 16, // 1-bar (16) or 2-bar (32) rolling quantized motif grid
  onStep: (step, slot, prevOccupied) => conductor.adaptAroundPhraseStep(step, slot, prevOccupied),
});
const dropCtrl = new GrooveDropController(audio.musicBus, audio.sfxBus, musicHighPass, harmony);
looper.start();

// Every sim tick:
engine.update({ rpm, throttle, load, boost, slipstream });
const groove = looper.evaluateGroove();
boostMeter = Math.min(1, boostMeter + groove.boostChargePerSec * dt); // best loops charge boost fastest
dropCtrl.updateBuild(groove.score, boostMeter);                       // cranks HPF sweep + roll + riser
conductor.updateTelemetry({ engineLoad: load, fireCadence, weaponHeat, driftChain, combo, impactEnergy });

// On player accelerate surge / brake-drift / shot / boost trigger:
looper.record("accel", 0.7);
looper.record("brake", 0.75);
actions.fireWeapon({ heat: weaponHeat, burstIndex });
looper.record("shoot", 0.85, burstIndex);
if (boostActivated && boostMeter >= 0.85) dropCtrl.triggerUltraBassDrop(4.0);
```

Promote this audio stack into a shared workspace package (e.g., `packages/audio` / `@demos/audio`) when building multiple games in a monorepo.

---

## Pillar 2: Local AI Music & Seamless Loops (`ACE-Step 1.5`)

Use **`ACE-Step/ACE-Step-1.5`** (MIT code & weights, faster, supports `ACESTEP_API_KEY`) as the primary local music engine. `ACE-Music/ACE-Step` (v1, Apache-2.0) is also cataloged for legacy checkpoints, but **do not run v1's `infer-api.py` or `trainer-api.py`** — both hardcode an unauthenticated `0.0.0.0:8000` bind (`infer-api.py` also accepts arbitrary `output_path` writes). Read `references/acestep-workflow.md` for full local GPU setup and adaptive stem prompting.

Use the hardened env-var client bundled with this skill (loopback `http://127.0.0.1:8001` by default; never store keys in plaintext `config.json` or CLI flags):

```bash
python3 <this-skill-dir>/scripts/acestep_client.py health

# CLI syntax example only — replace caption, BPM, and key with the user's own game mood
python3 <this-skill-dir>/scripts/acestep_client.py generate \
  --caption "<mood, instrumentation, energy from the user's brief>, instrumental only" \
  --bpm 120 --key-scale "D minor" --duration 32 \
  -o assets/audio/track_raw.mp3
```

Cut a bar-aligned seamless loop with equal-power crossfading (`ffmpeg`/`ffprobe` + `numpy`):

```bash
python3 <this-skill-dir>/scripts/loop_audio.py assets/audio/track_raw.mp3 \
  --bpm 120 --bars 8 --start-bars 2 --xfade 0.5 \
  -o public/assets/audio/track_loop.ogg
```

Write `.ogg` (Ogg Vorbis) for Godot/Bevy/Unity and `.ogg` + `.mp3`/`.m4a` fallback for Safari/iOS browsers.

---

## Pillar 3: Zero-Dependency Procedural SFX (`chr15m/jsfxr`)

`jsfxr` (`jsfxr@1.4.1`, Unlicense public domain, **0 runtime dependencies, 0 vulnerabilities**) synthesizes crisp arcade, sci-fi, UI, and impact SFX from tiny JSON or base58 recipes — either directly in the browser or baked offline to `.wav` for any engine (Phaser, Three.js, Godot, Unity, Unreal, Bevy).

```bash
pnpm add jsfxr
```

**Built-in presets:** `pickupCoin`, `laserShoot`, `explosion`, `powerUp`, `hitHurt`, `jump`, `blipSelect`, `synth`, `tone`, `click`, `random`.

### Live Browser Synthesis with Buffer Caching & Pitch Jitter
Pre-render each preset once into a Web Audio `AudioBuffer` at startup (or lock a deterministic JSON/base58 recipe so the sound never changes between runs), then vary `playbackRate` by `±5%` on each hit so repeated actions never grate:

```ts
import { sfxr } from "jsfxr";

export class SfxBank {
  private readonly buffers = new Map<string, AudioBuffer>();

  constructor(private readonly ctx: AudioContext, private readonly dest: AudioNode) {}

  /** Bake a jsfxr preset or saved JSON param object once into an AudioBuffer. */
  register(name: string, presetOrParams: string | Record<string, unknown>): void {
    const params = typeof presetOrParams === "string" ? sfxr.generate(presetOrParams) : presetOrParams;
    const samples = sfxr.toBuffer(params); // Float32-compatible PCM array
    const sampleRate = Number((params as { sample_rate?: number }).sample_rate ?? 44100);
    const buf = this.ctx.createBuffer(1, samples.length, sampleRate);
    buf.getChannelData(0).set(samples);
    this.buffers.set(name, buf);
  }

  play(name: string, gain = 0.7, pitchJitter = 0.05): void {
    const buf = this.buffers.get(name);
    if (!buf || this.ctx.state !== "running") return;
    const src = this.ctx.createBufferSource();
    const g = this.ctx.createGain();
    src.buffer = buf;
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitchJitter;
    g.gain.value = gain;
    src.connect(g).connect(this.dest);
    src.start();
  }
}
```

### Offline WAV Baking (For Native Engines & Intro Videos)
Keep SFX deterministic in version control as small `.sfxr.json` files (or base58 strings) and bake `.wav` files with `sfxr-to-wav` or a 10-line Node script — see `references/sfx-and-voice-pipeline.md`.

---

## Pillar 4: Local Voice Acting, Narration & Lip-Sync (`hexgrad/kokoro`)

**Kokoro-82M** (`hexgrad/kokoro`, **Apache-2.0** for both code and weights; 82M parameters, 24 kHz mono WAV) runs locally on CPU or GPU with near-instant synthesis across 54 voices and 8 languages (`a` American English, `b` British English, `e` Spanish, `f` French, `h` Hindi, `i` Italian, `j` Japanese, `p` Portuguese, `z` Mandarin).

**Recommended path: local Python authoring-time WAV generation** (clean `torch.load(..., weights_only=True)`, zero cloud cost, zero runtime download for players):

```bash
# Dedicated venv outside the game repo
uv venv -p 3.11 && source .venv/bin/activate
uv pip install "kokoro==0.9.4" soundfile

# Single voice line via CLI
python3 -m kokoro -l a -v af_heart -t "The gate opens at dawn. Hold the bridge!" -o assets/voice/intro_line.wav
```

Read `references/sfx-and-voice-pipeline.md` for:
- Batch dialogue & NPC bark generation scripts with `KPipeline` and **voice blending** (e.g., `af_heart` + `bm_george`)
- Browser/Node `kokoro-js@1.2.1` usage (and auditing its Node transitive `onnxruntime-node`/`tar`/`sharp` advisories)
- **Lip-Sync Handoff to `rigby2d` (2D characters):** Pass each Kokoro 24 kHz `.wav` + transcript straight into Rigby2D's `add_audio_track` and `lip_sync` MCP tools (loudness/text, Rhubarb cues, or on-device Whisper) to generate frame-accurate 2D mouth visemes.
- **Lip-Sync Handoff to 3D `@pixiv/three-vrm` avatars:** Drive `vrm.expressionManager.setValue("aa" | "ih" | "ou" | "ee" | "oh", weight)` from a lightweight `AnalyserNode` envelope or pre-baked phoneme cue JSON.

---

## 5. Adaptive Soundtrack Mastering for `zoto`-Rendered Intro Videos

Every game **and** its `zoto`-rendered intro video must feature an **adaptive soundtrack** — never silent and never a flat static loop (see `package-and-ship/SKILL.md`). Build the intro audio dynamically across the video's beats:
- **0–3 s (World Hook):** Atmospheric low-intensity stem (`explore`), gentle fade-in, subtle low-pass filter opening into the reveal.
- **3–12 s (Action Escalation):** Crossfade in the high-energy stem (`action`/`climax`) synchronized on the cut/action beat, ducking smoothly under `Kokoro-82M` narration and punctuating impacts with timed `jsfxr` stings.
- **12–18 s (Payoff & Title Sting):** Drop the bed cleanly into a resonant musical resolution + `jsfxr` title sting, loudness-normalized to `-14 LUFS`.

```bash
# Dynamically transition explore -> action stems on beat (3.0s), duck under Kokoro narration,
# layer timed jsfxr stings, normalize to -14 LUFS, and mux with the zoto GPU video capture:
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
    [3:a]adelay=800|800,volume=1.0[vo]; \
    [4:a]adelay=11200|11200,volume=0.9[sting]; \
    [bgm][vo]sidechaincompress=threshold=0.04:ratio=6:attack=25:release=250[ducked]; \
    [ducked][vo][sting]amix=inputs=3:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[aout]" \
  -map 0:v:0 -map "[aout]" \
  -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart \
  -c:a aac -b:a 192k \
  public/assets/intro.mp4

# Verify non-silent audio stream exists (mean_volume must NOT be -91 dB / silent):
ffprobe -v error -select_streams a -show_entries stream=codec_name,sample_rate,channels -of compact public/assets/intro.mp4
ffmpeg -i public/assets/intro.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean_volume|max_volume"
```

---

## 6. Local-Only Privacy & Security Guardrails (From Audit)

- **Loopback only:** Bind ACE-Step 1.5 to `--host 127.0.0.1` unless `ACESTEP_API_KEY` is explicitly set. Never run ACE-Step v1 `infer-api.py` / `trainer-api.py` (hardcoded unauthenticated `0.0.0.0:8000` + arbitrary `output_path` write) or `kokoro/demo/app.py` (hardcoded unauthenticated `0.0.0.0:40001`). Never pass `--share` to Gradio UIs.
- **Secrets in env vars only:** Set `ACESTEP_API_KEY` and `HF_TOKEN` via environment variables; never write plaintext keys to `.claude/skills/acestep/scripts/config.json` or CLI `--api-key`.
- **Safe model & checkpoint loading:** Kokoro explicitly uses `torch.load(..., weights_only=True)` with zero `trust_remote_code`. ACE-Step 1.5/v1 use `trust_remote_code=True` and pickle loaders in training/v1 paths — pin official Hugging Face revisions, cache models locally, and never load untrusted third-party `.pt`/`.ckpt` files.
- **Authoring-time `espeak-ng` GPL separation:** Kokoro's optional OOD/non-English fallback invokes system `espeak-ng` (**GPL-3.0**) as an external authoring tool. Generating `.wav` files at build/authoring time is safe for commercial games; never statically link `espeak-ng` into a proprietary game binary.
- **Audit `kokoro-js` in Node:** `jsfxr@1.4.1` has **0** dependencies and **0** advisories; `kokoro-js@1.2.1` pulls `@huggingface/transformers` -> `onnxruntime-node` (`tar`/`sharp` advisories in Node). Prefer Python `kokoro` to bake static `.ogg`/`.mp3` lines at authoring time, or run `kokoro-js` browser-only (WebGPU/WASM) with audited lockfile overrides.
- **Avoid ACE-Step upstream `acestep-simplemv/scripts/render.mjs`:** Interpolates `--audio` paths into `execSync` (command injection).
