# Procedural SFX (`jsfxr`), Local Voice Acting (`Kokoro-82M`) & Lip-Sync Pipeline

Verified against `chr15m/jsfxr` (`b7b6aa27`, Unlicense; npm `jsfxr@1.4.1`) and `hexgrad/kokoro` (`dfb907a0`, Apache-2.0 code & weights; PyPI `kokoro@0.9.4`, npm `kokoro-js@1.2.1`).

## 1. Baking Deterministic `jsfxr` SFX Libraries

Rather than randomizing SFX at boot (which makes playtests inconsistent), author presets once, save their parameter JSON in `assets/sfx/presets.json`, and bake `.wav` files for native engines or intro videos:

```mjs
// scripts/bake_sfx.mjs — zero external dependencies beyond jsfxr
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sfxr } from "jsfxr";

const presets = JSON.parse(readFileSync("assets/sfx/presets.json", "utf8"));
mkdirSync("public/assets/sfx", { recursive: true });

for (const [name, def] of Object.entries(presets)) {
  const params = typeof def === "string" ? sfxr.generate(def) : def;
  const wave = sfxr.toWave(params);
  writeFileSync(path.join("public/assets/sfx", `${name}.wav`), Buffer.from(wave.wav));
}
```

You can also convert a single `sfxr.me` base58 preset or JSON file on stdin using the CLI shipped with `jsfxr`:

```bash
cat assets/sfx/coin.sfxr.json | pnpm exec sfxr-to-wav public/assets/sfx/coin.wav
```

**Design tip for Stage 4 feel:** Layer one `jsfxr` transient (`hitHurt` or `click`, 40–90 ms) with a pitched `Tone.MembraneSynth` sub-thump for impacts that cut through speakers on both laptops and phones.

---

## 2. Batch Voice Acting & Voice Blending with `Kokoro-82M`

`kokoro` (`0.9.4`) loads weights with `torch.load(..., weights_only=True)` and requires no API keys or cloud telemetry. On first run it downloads `hexgrad/Kokoro-82M` from Hugging Face into the local cache (`HF_HOME`); afterwards pass `HF_HUB_OFFLINE=1` for deterministic offline builds.

```python
# scripts/bake_voices.py — run inside your local kokoro Python venv
from pathlib import Path
import json
import numpy as np
import soundfile as sf
from kokoro import KPipeline

# Language codes: 'a'=US English, 'b'=UK English, 'e'=Spanish, 'f'=French,
# 'h'=Hindi, 'i'=Italian, 'j'=Japanese, 'p'=Portuguese, 'z'=Mandarin
pipe = KPipeline(lang_code="a")

# Optional: blend two voice tensors for a unique narrator or boss voice
# v1 = pipe.load_voice("am_fenrir"); v2 = pipe.load_voice("bm_george")
# custom_voice = 0.65 * v1 + 0.35 * v2

lines = json.loads(Path("assets/voice/dialogue.json").read_text())
out_dir = Path("public/assets/voice")
out_dir.mkdir(parents=True, exist_ok=True)

for entry in lines:
    chunks = [audio for _, _, audio in pipe(entry["text"], voice=entry["voice"], speed=entry.get("speed", 1.0))]
    wav = np.concatenate(chunks)
    sf.write(out_dir / f'{entry["id"]}.wav', wav, 24000)
```

Popular English starter voices (all 54 voice IDs live in `hexgrad/Kokoro-82M`):
- **Narrator / Intro Trailer:** `bm_george` (warm UK male), `bf_emma` (crisp UK female), `am_fenrir` (dramatic US male), `af_heart` (clear expressive US female)
- **NPC Barks / Guides:** `af_bella`, `af_nova`, `am_michael`, `am_puck`, `bf_alice`, `bm_fable`

Compress baked 24 kHz `.wav` dialogue to `.ogg` (and `.mp3` for Safari) before bundling into web/mobile builds so dialogue stays tiny:

```bash
ffmpeg -y -i public/assets/voice/intro_01.wav -af "loudnorm=I=-16:TP=-1.5:LRA=11" -c:a libvorbis -q:a 4 public/assets/voice/intro_01.ogg
```

### Browser / Node Option (`kokoro-js`)
Only use `kokoro-js@1.2.1` when a game genuinely needs dynamic runtime TTS (e.g., player-typed names or procedural dialogue) and cannot pre-bake lines:
- Prefer **browser WebGPU / WASM** (`dtype: "q8"` or `"q4"`) with self-hosted ONNX weights rather than shipping `kokoro-js` on a Node server.
- In Node, `kokoro-js` pulls `@huggingface/transformers@^3.5.1` -> `onnxruntime-node` (`tar`/`sharp` transitive advisories) — audit with `pnpm audit` and apply `pnpm.overrides` if used server-side.

### Licensing Note on `espeak-ng`
English G2P (`misaki[en]`) handles common English words natively, falling back to system `espeak-ng` (**GPL-3.0**) for out-of-vocabulary words and several non-English languages. Because Open Game Studio runs Kokoro as a standalone authoring tool that emits `.wav`/`.ogg` audio files, `espeak-ng`'s GPL-3.0 license does not cover the rendered voice audio you ship in your game. Do **not** statically link or bundle `espeak-ng` into a proprietary game executable.

---

## 3. Audio Lip-Sync Handoff (2D `Rigby2D` & 3D `@pixiv/three-vrm`)

### 2D Skeletal Characters (`jaisurya-dev-art/rigby2d`)
Rigby2D natively aligns audio tracks to 2D mouth viseme slot keys through its sandboxed stdio MCP server (`rigby2d-mcp --root <project-dir>`):
1. Generate the character's dialogue line as a 24 kHz mono `.wav` with **Kokoro-82M**.
2. Call Rigby2D's `add_audio_track` tool with the `.wav` path inside `--root`.
3. Call Rigby2D's `lip_sync` tool passing either the exact **script text** (loudness + text phoneme alignment), a **Rhubarb Lip Sync** JSON cue file, a **Papagayo/Moho** `.dat` file, or on-device Whisper alignment.
4. Export the animated Rigby2D skeleton to your game runtime (Phaser 4, PixiJS 8, Godot 4, Unity, Defold, JS, or Rust) — the mouth keyframes stay synchronized with the baked `.ogg`/`.wav` file.

### 3D VRM Avatars (`@pixiv/three-vrm`)
For 3D characters, connect the playing voice `AudioBufferSourceNode` (or `Tone.Player`) through an `AnalyserNode` and drive VRM mouth blendshapes smoothly each frame:

```ts
export function updateVrmLipSync(vrm: { expressionManager?: { setValue(k: string, v: number): void } }, analyser: AnalyserNode, timeBuf: Float32Array): void {
  analyser.getFloatTimeDomainData(timeBuf);
  let sum = 0;
  for (let i = 0; i < timeBuf.length; i++) sum += timeBuf[i] * timeBuf[i];
  const rms = Math.sqrt(sum / timeBuf.length);
  const open = Math.min(1, rms * 6.5);
  vrm.expressionManager?.setValue("aa", open);
  vrm.expressionManager?.setValue("oh", open * 0.3);
}
```

For authored cutscenes and intro trailers, pair `Kokoro` WAV output with pre-baked Rhubarb cue timestamps (`A`..`H`/`X`) mapped to VRM `aa`, `ih`, `ou`, `ee`, `oh` expressions for crisp vowel shapes.

---

## 4. Musical SFX & Action-Adaptive Seeded Soundtracks (Reusable `@demos/audio` Architecture)

> **Rule:** *"Engine sounds, shooting, and other action sounds must become part of the music during play, and the music must adapt to player actions while still owning its overall track-specific music seed."*

When building multiple games or demos in a monorepo, host these four modules in a shared workspace package (e.g., `packages/audio` -> `@demos/audio`) rather than duplicating them inside each `games/*` folder.

### 4.1 Deterministic Track `MusicSeed` & `TrackHarmonyClock`

Every track, circuit, biome, or level derives its musical identity from a deterministic seed string so its tempo, key, scale, chord loop, rhythmic motif, and synth timbre remain coherent across restarts and intense player modulation:

```ts
import * as Tone from "tone";

export type ScaleMode = "dorian" | "minor" | "phrygian" | "mixolydian" | "lydian";

export interface MusicSeed {
  id: string;
  bpm: number;
  rootMidi: number;            // e.g. 38 = D2
  mode: ScaleMode;
  scale: readonly number[];    // semitone offsets from root
  chords: readonly number[][]; // scale-degree triads/7ths per bar, e.g. [[0,2,4],[5,0,2],[3,5,0],[4,6,1]]
  motif: readonly number[];    // signature melodic/arp scale degrees
  timbre: {
    subWave: "sine" | "triangle";
    midWave: "sawtooth" | "pulse";
    baseDetuneCents: number;   // e.g. 8..14 for analog/Reese warmth
    baseFilterHz: number;
  };
}

const SCALES: Record<ScaleMode, readonly number[]> = {
  minor:      [0, 2, 3, 5, 7, 8, 10],
  dorian:     [0, 2, 3, 5, 7, 9, 10],
  phrygian:   [0, 1, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  lydian:     [0, 2, 4, 6, 7, 9, 11],
};

const PROGRESSIONS: readonly (readonly number[][])[] = [
  [[0, 2, 4], [5, 0, 2], [3, 5, 0], [4, 6, 1]],
  [[0, 2, 4], [6, 1, 3], [5, 0, 2], [4, 6, 1]],
  [[0, 2, 4, 6], [3, 5, 0, 2], [5, 0, 2, 4], [4, 6, 1, 3]],
];

function hashSeed(id: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function createTrackMusicSeed(id: string, overrides: Partial<MusicSeed> = {}): MusicSeed {
  const rand = hashSeed(id);
  const modes: ScaleMode[] = ["minor", "dorian", "phrygian", "mixolydian", "lydian"];
  const mode = overrides.mode ?? modes[Math.floor(rand() * modes.length)];
  const scale = overrides.scale ?? SCALES[mode];
  const chords = overrides.chords ?? PROGRESSIONS[Math.floor(rand() * PROGRESSIONS.length)];
  return {
    id,
    bpm: overrides.bpm ?? Math.round(112 + rand() * 32), // 112..144 BPM
    rootMidi: overrides.rootMidi ?? (36 + Math.floor(rand() * 12)), // C2..B2
    mode,
    scale,
    chords,
    motif: overrides.motif ?? [0, 2, 4, 2, 5, 4, 2, 0],
    timbre: overrides.timbre ?? {
      subWave: rand() > 0.5 ? "sine" : "triangle",
      midWave: rand() > 0.35 ? "sawtooth" : "pulse",
      baseDetuneCents: 8 + Math.round(rand() * 6),
      baseFilterHz: 260 + Math.round(rand() * 160),
    },
  };
}

export const midiToHz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

export class TrackHarmonyClock {
  constructor(public readonly seed: MusicSeed) {}

  currentBar(): number {
    const pos = String(Tone.getTransport().position).split(":")[0];
    return Math.max(0, Number.parseInt(pos, 10) || 0);
  }

  activeChord(): readonly number[] {
    return this.seed.chords[this.currentBar() % this.seed.chords.length];
  }

  /** Frequency (Hz) of a scale degree shifted by octaves above seed.rootMidi. */
  degreeToHz(degree: number, octaveOffset = 0): number {
    const s = this.seed.scale;
    const len = s.length;
    const wrapped = ((degree % len) + len) % len;
    const extraOct = Math.floor(degree / len);
    return midiToHz(this.seed.rootMidi + s[wrapped] + (octaveOffset + extraOct) * 12);
  }

  /** Chord root (index 0), third (1), or fifth (2) in Hz. */
  chordToneHz(toneIndex: number, octaveOffset = 0): number {
    const chord = this.activeChord();
    return this.degreeToHz(chord[((toneIndex % chord.length) + chord.length) % chord.length], octaveOffset);
  }

  /**
   * Low-latency micro-quantizer: snaps action SFX to the next 16th or 32nd note ONLY if it is
   * within `maxLatencySec` (default 32 ms) so gameplay feel stays immediate while locking to groove.
   */
  nextGrooveTime(subdivision: 16 | 32 = 16, maxLatencySec = 0.032): number {
    const now = Tone.now();
    const stepSec = (60 / Math.max(60, Tone.getTransport().bpm.value)) * (4 / subdivision);
    const transportSec = Tone.getTransport().seconds;
    const rem = stepSec - (transportSec % stepSec);
    return rem <= maxLatencySec ? now + rem : now;
  }
}
```

### 4.2 Multi-Layered Bassy Synth `HarmonicEngine` (Not a Raw Turbine Drone)

Continuous vehicle engines, hover turbines, thrusters, and charge beams must be built as a **three-layer bassy synth** whose pitches lock to the active track's chord root, fifth, and octave with smooth portamento:

1. **Sub-bass foundation:** warm `sine`/`triangle` oscillator locked to the active chord root (or fifth on high-gear climbs), giving weight without muddying the mix.
2. **Resonant mid-bass synth layer (analog / Reese-style):** two detuned `sawtooth`/`pulse` oscillators routed through soft saturation (`Tone.Distortion`) into a resonant `-24 dB/oct` low-pass `Tone.Filter` whose **cutoff frequency and resonance (`Q`) open dynamically with RPM, throttle, and load**.
3. **Upper harmonic & boost/slipstream texture:** a fifth/octave harmonic synth shimmer oscillator plus a band-passed noise air/drive layer that swells during **boost, slipstream, or overdrive** — all harmonically bounded by the active `MusicSeed`.

```ts
export interface EngineTelemetry {
  rpm: number;        // normalized 0..1
  throttle: number;   // normalized 0..1
  load: number;       // normalized 0..1 (hill climb, drift grip, heavy acceleration)
  boost?: number;     // normalized 0..1 (nitro, overdrive)
  slipstream?: number;// normalized 0..1 (drafting / wind rush)
}

export class HarmonicEngine {
  private readonly out: Tone.Gain;
  // Layer 1: Deep warm sub-bass foundation locked to chord root/fifth
  private readonly subOsc: Tone.Oscillator;
  private readonly subGain: Tone.Gain;
  // Layer 2: Resonant detuned mid-bass synth (analog / Reese-style)
  private readonly midOscA: Tone.Oscillator;
  private readonly midOscB: Tone.Oscillator;
  private readonly midDrive: Tone.Distortion;
  private readonly midFilter: Tone.Filter;
  private readonly midGain: Tone.Gain;
  // Layer 3: Upper fifth/octave harmonic shimmer + boost/slipstream air/drive
  private readonly shimmerOsc: Tone.Oscillator;
  private readonly shimmerGain: Tone.Gain;
  private readonly airNoise: Tone.Noise;
  private readonly airFilter: Tone.Filter;
  private readonly airGain: Tone.Gain;

  constructor(dest: Tone.ToneAudioNode, private readonly harmony: TrackHarmonyClock) {
    const { timbre } = harmony.seed;
    const rootHz = harmony.chordToneHz(0, 0);
    const fifthHz = harmony.chordToneHz(2, 1);

    this.out = new Tone.Gain(0.55).connect(dest);

    this.subGain = new Tone.Gain(0.45).connect(this.out);
    this.subOsc = new Tone.Oscillator(rootHz * 0.5, timbre.subWave).connect(this.subGain);

    this.midGain = new Tone.Gain(0.35).connect(this.out);
    this.midFilter = new Tone.Filter({ type: "lowpass", frequency: timbre.baseFilterHz, Q: 2.2, rolloff: -24 }).connect(this.midGain);
    this.midDrive = new Tone.Distortion(0.22).connect(this.midFilter);
    const midType = timbre.midWave === "pulse" ? "square" : "sawtooth";
    this.midOscA = new Tone.Oscillator({ frequency: rootHz, type: midType, detune: -timbre.baseDetuneCents }).connect(this.midDrive);
    this.midOscB = new Tone.Oscillator({ frequency: rootHz, type: midType, detune: timbre.baseDetuneCents }).connect(this.midDrive);

    this.shimmerGain = new Tone.Gain(0.0).connect(this.out);
    this.shimmerOsc = new Tone.Oscillator(fifthHz, "triangle").connect(this.shimmerGain);

    this.airGain = new Tone.Gain(0.0).connect(this.out);
    this.airFilter = new Tone.Filter({ type: "bandpass", frequency: 900, Q: 1.4 }).connect(this.airGain);
    this.airNoise = new Tone.Noise("pink").connect(this.airFilter);
  }

  start(): void {
    const now = Tone.now();
    this.subOsc.start(now);
    this.midOscA.start(now);
    this.midOscB.start(now);
    this.shimmerOsc.start(now);
    this.airNoise.start(now);
  }

  /** Smoothly harmonize engine layers to the current chord while tracking RPM/load/boost. */
  update({ rpm, throttle, load, boost = 0, slipstream = 0 }: EngineTelemetry): void {
    const now = Tone.now();
    const r = Math.max(0, Math.min(1, rpm));
    const th = Math.max(0, Math.min(1, throttle));
    const ld = Math.max(0, Math.min(1, load));
    const bs = Math.max(0, Math.min(1, boost));
    const sl = Math.max(0, Math.min(1, slipstream));

    // Lock sub & mid fundamentals to active chord root (stepping up to chord fifth/octave at high RPM/boost)
    const rootHz = this.harmony.chordToneHz(0, 0);
    const subTarget = r > 0.78 && bs > 0.2 ? this.harmony.chordToneHz(2, -1) : rootHz * 0.5;
    const midTarget = r > 0.65 ? rootHz * 2 : rootHz;
    const shimmerTarget = bs > 0.35 ? this.harmony.chordToneHz(0, 2) : this.harmony.chordToneHz(2, 1);

    this.subOsc.frequency.rampTo(subTarget, 0.14, now);
    this.subGain.gain.rampTo(0.32 + th * 0.24 + ld * 0.14, 0.08, now);

    // Resonant Reese mid-bass widens detune & opens cutoff + Q with RPM, throttle, and load
    const detune = this.harmony.seed.timbre.baseDetuneCents + ld * 9 + bs * 8;
    this.midOscA.frequency.rampTo(midTarget, 0.12, now);
    this.midOscB.frequency.rampTo(midTarget, 0.12, now);
    this.midOscA.detune.rampTo(-detune, 0.1, now);
    this.midOscB.detune.rampTo(detune, 0.1, now);
    const cutoff = this.harmony.seed.timbre.baseFilterHz + r * 1400 + th * 950 + ld * 600 + bs * 1600;
    this.midFilter.frequency.rampTo(cutoff, 0.07, now);
    this.midFilter.Q.rampTo(1.8 + ld * 4.2 + bs * 3.0, 0.09, now);
    this.midDrive.distortion = Math.min(0.65, 0.18 + ld * 0.22 + bs * 0.25);
    this.midGain.gain.rampTo(0.22 + th * 0.25 + r * 0.15, 0.08, now);

    // Upper harmonic shimmer + subtle air/drive swell on boost, slipstream, or overdrive
    const overdrive = Math.max(bs, sl);
    this.shimmerOsc.frequency.rampTo(shimmerTarget, 0.12, now);
    this.shimmerGain.gain.rampTo(Math.max(0, (r - 0.35) * 0.14) + overdrive * 0.18, 0.08, now);
    this.airFilter.frequency.rampTo(700 + r * 1800 + overdrive * 2400, 0.08, now);
    this.airGain.gain.rampTo(overdrive * 0.16 + ld * 0.04, 0.08, now);
  }

  dispose(): void {
    for (const n of [this.subOsc, this.midOscA, this.midOscB, this.shimmerOsc, this.airNoise]) n.stop().dispose();
    for (const n of [this.subGain, this.midDrive, this.midFilter, this.midGain, this.shimmerGain, this.airFilter, this.airGain, this.out]) n.dispose();
  }
}
```

### 4.3 Scale-Tuned & Micro-Quantized Action / Weapon SFX (`MusicalActionSfx`)

Weapons, bursts, drift ticks, boost pads, warp rings, crystal shatters, reloads, and impacts harmonize with the active chord and micro-quantize onto the 16th/32nd-note groove pocket (capped at `<= 32 ms` so controls never lag):

```ts
export class MusicalActionSfx {
  private readonly synth: Tone.PolySynth;
  private readonly impact: Tone.MembraneSynth;

  constructor(dest: Tone.ToneAudioNode, private readonly harmony: TrackHarmonyClock) {
    this.synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "triangle" },
      envelope: { attack: 0.004, decay: 0.11, sustain: 0.04, release: 0.14 },
    }).connect(dest);
    this.impact = new Tone.MembraneSynth({
      pitchDecay: 0.05,
      octaves: 4,
      envelope: { attack: 0.002, decay: 0.24, sustain: 0, release: 0.15 },
    }).connect(dest);
  }

  /** Shooting & bursts: climb chord tones with weapon heat/burst index on a tight 32nd pocket. */
  fireWeapon({ burstIndex = 0, heat = 0 }: { burstIndex?: number; heat?: number }): void {
    const t = this.harmony.nextGrooveTime(32, 0.028);
    const octave = heat > 0.7 ? 3 : 2;
    const hz = this.harmony.chordToneHz(burstIndex, octave);
    this.synth.triggerAttackRelease(hz, "32n", t, 0.55 + heat * 0.25);
  }

  /** Drift ticks / combo pulses: 16th-note groove-locked rhythmic accent from the track motif. */
  playDriftTick(chainStep: number): void {
    const t = this.harmony.nextGrooveTime(16, 0.032);
    const motif = this.harmony.seed.motif;
    const deg = motif[chainStep % motif.length];
    this.synth.triggerAttackRelease(this.harmony.degreeToHz(deg, 2), "32n", t, 0.4);
  }

  /** Boost pads & warp rings: rapid chord-arpeggio bloom in the track's active key. */
  playBoostPad(): void {
    const t = this.harmony.nextGrooveTime(16, 0.028);
    [0, 1, 2, 0].forEach((tone, idx) => {
      const oct = idx === 3 ? 3 : 2;
      this.synth.triggerAttackRelease(this.harmony.chordToneHz(tone, oct), "16n", t + idx * 0.045, 0.65);
    });
  }

  /** Crystal shatter / pickup burst: high harmonic sparkle in scale. */
  playCrystalShatter(): void {
    const t = this.harmony.nextGrooveTime(32, 0.025);
    const chord = this.harmony.activeChord();
    chord.forEach((deg, i) => {
      this.synth.triggerAttackRelease(this.harmony.degreeToHz(deg, 3 + (i % 2)), "16n", t + i * 0.022, 0.45);
    });
  }

  /** Reload: crisp two-step fifth -> octave resolution. */
  playReload(): void {
    const t = this.harmony.nextGrooveTime(16, 0.032);
    this.synth.triggerAttackRelease(this.harmony.chordToneHz(2, 1), "32n", t, 0.5);
    this.synth.triggerAttackRelease(this.harmony.chordToneHz(0, 2), "16n", t + 0.09, 0.65);
  }

  /** Impact: sub-thump locked to active chord root (pair with a cached jsfxr noise transient). */
  playImpact(strength = 0.8): void {
    const rootHz = this.harmony.chordToneHz(0, 0);
    this.impact.triggerAttackRelease(rootHz, "16n", Tone.now(), Math.max(0.2, Math.min(1, strength)));
  }

  dispose(): void {
    this.synth.dispose();
    this.impact.dispose();
  }
}
```

**Tuning cached `jsfxr` buffers to the track key:** Record a `jsfxr` tonal preset's nominal fundamental `baseHz` (e.g., `440 Hz`), then play it with `src.playbackRate.value = harmony.chordToneHz(step, 2) / baseHz` so even retro `jsfxr` lasers, coins, and power-ups sit squarely in the track's scale.

### 4.4 Bidirectional Music Adaptation (`ActionAdaptiveConductor`)

Player action telemetry feeds back into the soundtrack while keeping the track's `MusicSeed` (BPM, root key, mode, chords, motif) authoritative:

```ts
export interface PlayerActionTelemetry {
  engineLoad: number;   // 0..1
  fireCadence: number;  // 0..1 (recent shots/sec normalized)
  weaponHeat: number;   // 0..1
  driftChain: number;   // integer streak
  combo: number;        // integer combo count
  impactEnergy: number; // 0..1 (spikes on heavy hits/collisions, decays smoothly)
}

export class ActionAdaptiveConductor {
  private readonly fillSynth: Tone.PolySynth;
  private lastFillBar = -1;

  constructor(
    private readonly musicBus: Tone.Gain,
    private readonly musicFilter: Tone.Filter,
    private readonly harmony: TrackHarmonyClock
  ) {
    this.fillSynth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "sawtooth" },
      envelope: { attack: 0.01, decay: 0.16, sustain: 0.1, release: 0.2 },
    }).connect(musicFilter);
  }

  /** Feed player actions back into stem filter, sidechain accents, and call-and-response fills. */
  updateTelemetry(t: PlayerActionTelemetry): void {
    const now = Tone.now();
    const energy = Math.min(1, Math.max(t.engineLoad, t.fireCadence * 0.9, t.weaponHeat * 0.85, t.combo * 0.08));

    // Filter cutoff & resonance sweep driven by load + firing intensity (bounded inside track mood)
    const cutoff = 1800 + energy * 14500;
    this.musicFilter.frequency.rampTo(cutoff, 0.12, now);
    this.musicFilter.Q.rampTo(1.0 + t.weaponHeat * 3.5 + t.engineLoad * 1.5, 0.12, now);

    // Rhythmic sidechain ducking on heavy player impacts so hits punch through the mix
    if (t.impactEnergy > 0.65) {
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.rampTo(0.32, 0.02, now);
      this.musicBus.gain.rampTo(0.6, 0.22, now + 0.06);
    }

    // Call-and-response motif fill on bar boundaries when player chains drifts or combos (at most once per bar)
    const bar = this.harmony.currentBar();
    if ((t.driftChain >= 3 || t.combo >= 5) && bar > this.lastFillBar) {
      this.lastFillBar = bar;
      const motif = this.harmony.seed.motif;
      Tone.getTransport().scheduleOnce((time) => {
        for (let i = 0; i < 4; i++) {
          const deg = motif[(bar * 2 + i) % motif.length];
          this.fillSynth.triggerAttackRelease(this.harmony.degreeToHz(deg, 2), "16n", time + i * 0.12, 0.35);
        }
      }, "@4n");
    }
  }

  /**
   * Adapts the track around a live ActionPhraseLooper step:
   * - Occupied step: carves a tight rhythmic pocket in the music bus so the player's motif breathes.
   * - Open gap right after an occupied step: answers with a scale-locked MusicSeed counter-note / arp accent.
   */
  adaptAroundPhraseStep(step: number, slot: PhraseSlot | null, prevOccupied: boolean, time = Tone.now()): void {
    if (slot) {
      // Carve a subtle 16th-note rhythmic pocket around the player's captured hit
      const dip = Math.max(0.36, 0.6 - slot.energy * 0.22);
      this.musicBus.gain.cancelScheduledValues(time);
      this.musicBus.gain.rampTo(dip, 0.015, time);
      this.musicBus.gain.rampTo(0.6, 0.11, time + 0.04);
      // Accent percussion/filter brightness on player shots or boosts
      if (slot.kind === "shoot" || slot.kind === "boost") {
        this.musicFilter.frequency.rampTo(14500, 0.03, time);
      }
    } else if (prevOccupied && step % 2 === 1) {
      // Call-and-response answer in the rhythmic gap, strictly locked to the track's MusicSeed motif
      const motif = this.harmony.seed.motif;
      const deg = motif[step % motif.length];
      this.fillSynth.triggerAttackRelease(this.harmony.degreeToHz(deg, 2), "32n", time, 0.24);
    }
  }

  dispose(): void {
    this.fillSynth.dispose();
  }
}
```

### 4.5 Live Player-Action Phrase Looper (`ActionPhraseLooper`)

> **Rule:** *"A sequence of user accelerated brake shoot sounds become a loop for the track to adapt around."*

Captures player action sequences (`accel`, `brake`, `shoot`, `boost`, `impact`) onto a rolling **1-bar (16-step) or 2-bar (32-step)** quantized grid. Each captured slot stores its action timbre, chord-relative scale degree, and decaying loop energy so:
- The player's recent accelerate -> brake/drift -> shoot rhythm replays subtly as a live musical ostinato that **automatically re-harmonizes** as the track's `MusicSeed` chord progression moves from bar to bar.
- Unrefreshed slots decay organically (`decayPerBar`) and vanish cleanly, while fresh player actions overwrite steps so the loop evolves naturally with gameplay.
- The `onStep` hook hands the occupied/gap step mask straight to `ActionAdaptiveConductor.adaptAroundPhraseStep(...)`, letting the seeded soundtrack carve rhythmic pockets on player hits and play call-and-response counter-accents in the open gaps.

```ts
export type ActionKind = "accel" | "brake" | "shoot" | "boost" | "impact";

export interface PhraseSlot {
  kind: ActionKind;
  degreeIndex: number;    // chord-tone or scale index re-voiced dynamically against active MusicSeed chord
  energy: number;         // 0..1, decays each loop cycle so stale phrases fade out naturally
  timingAccuracy: number; // 0..1, closeness of player trigger to the 16th-note beat grid
  recordedLoop: number;   // prevents double-triggering on the exact loop pass where the player performed it
}

export interface GrooveMetrics {
  score: number;             // 0..1 overall musical quality of the live player loop
  beatLock: number;          // 0..1 average timing accuracy onto the quantized beat grid
  variety: number;           // 0..1 timbre/action interplay across accel, brake, shoot, boost, impact
  syncopation: number;       // 0..1 balance of groove downbeat anchors + off-beat syncopated hits
  densityScore: number;      // 0..1 bell-curve density reward (peaks at 25%–55%, penalizes button-mash spam)
  boostChargePerSec: number; // gameplay boost/overdrive charge rate fed directly from musical loop quality
}

export interface ActionPhraseLooperOptions {
  steps?: 16 | 32;     // 16 = 1 bar, 32 = 2 bars of 16th notes
  decayPerLoop?: number;
  minEnergy?: number;
  onStep?: (step: number, slot: PhraseSlot | null, prevOccupied: boolean, time: number) => void;
}

export class ActionPhraseLooper {
  private readonly steps: 16 | 32;
  private readonly decayPerLoop: number;
  private readonly minEnergy: number;
  private readonly slots: Array<PhraseSlot | null>;
  private readonly onStep?: ActionPhraseLooperOptions["onStep"];
  private readonly out: Tone.Gain;
  private readonly filter: Tone.Filter;
  // Distinct, mix-friendly musical timbres per action kind (subtly lower than live SFX)
  private readonly swellSynth: Tone.Synth;     // accel / boost warm bassy synth swell
  private readonly brakeSynth: Tone.NoiseSynth;// brake / drift rhythmic filtered drop
  private readonly shootSynth: Tone.PolySynth; // shoot / burst crisp scale-locked pluck
  private readonly impactSynth: Tone.MembraneSynth;
  private eventId: number | null = null;
  private stepCounter = 0;

  constructor(
    dest: Tone.ToneAudioNode,
    private readonly harmony: TrackHarmonyClock,
    opts: ActionPhraseLooperOptions = {}
  ) {
    this.steps = opts.steps ?? 16;
    this.decayPerLoop = opts.decayPerLoop ?? 0.68;
    this.minEnergy = opts.minEnergy ?? 0.14;
    this.slots = new Array<PhraseSlot | null>(this.steps).fill(null);
    this.onStep = opts.onStep;

    this.out = new Tone.Gain(0.34).connect(dest);
    this.filter = new Tone.Filter({ type: "lowpass", frequency: 4200, Q: 1.5 }).connect(this.out);
    this.swellSynth = new Tone.Synth({
      oscillator: { type: "sawtooth" },
      envelope: { attack: 0.015, decay: 0.12, sustain: 0.08, release: 0.14 },
    }).connect(this.filter);
    this.brakeSynth = new Tone.NoiseSynth({
      noise: { type: "pink" },
      envelope: { attack: 0.005, decay: 0.09, sustain: 0, release: 0.06 },
    }).connect(this.filter);
    this.shootSynth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: "triangle" },
      envelope: { attack: 0.003, decay: 0.08, sustain: 0.02, release: 0.1 },
    }).connect(this.filter);
    this.impactSynth = new Tone.MembraneSynth({
      pitchDecay: 0.04,
      octaves: 3,
      envelope: { attack: 0.002, decay: 0.16, sustain: 0, release: 0.08 },
    }).connect(this.out);
  }

  private currentStepAndLoop(): { step: number; loop: number; timingAccuracy: number } {
    const stepSec = (60 / Math.max(60, Tone.getTransport().bpm.value)) / 4; // 16th note
    const exact = Tone.getTransport().seconds / stepSec;
    const total = Math.round(exact);
    const offset = Math.abs(exact - total); // 0 = dead-on beat, 0.5 = worst off-grid
    return {
      step: ((total % this.steps) + this.steps) % this.steps,
      loop: Math.floor(total / this.steps),
      timingAccuracy: Math.max(0, Math.min(1, 1 - offset * 2)),
    };
  }

  /** Capture a live player action (accelerate surge, brake/drift, shoot, boost, impact) onto the quantized grid. */
  record(kind: ActionKind, energy = 0.8, degreeIndex = 0): void {
    const { step, loop, timingAccuracy } = this.currentStepAndLoop();
    this.slots[step] = {
      kind,
      degreeIndex,
      energy: Math.max(0.25, Math.min(1, energy)),
      timingAccuracy,
      recordedLoop: loop,
    };
  }

  /**
   * Scores the live player-captured loop for musical quality so the best-sounding grooves feed
   * gameplay boost/overdrive meter charge while button-mashing spam earns minimal charge.
   */
  evaluateGroove(maxBoostChargePerSec = 0.18): GrooveMetrics {
    const active: Array<{ step: number; slot: PhraseSlot }> = [];
    for (let i = 0; i < this.steps; i++) {
      const slot = this.slots[i];
      if (slot && slot.energy >= this.minEnergy) active.push({ step: i, slot });
    }
    if (active.length < 2) {
      return { score: 0, beatLock: 0, variety: 0, syncopation: 0, densityScore: 0, boostChargePerSec: 0 };
    }

    // 1. Beat-lock accuracy (weighted by slot energy)
    let wAcc = 0;
    let wSum = 0;
    const kinds = new Set<ActionKind>();
    let downbeats = 0;
    let offbeats = 0;
    for (const { step, slot } of active) {
      wAcc += slot.timingAccuracy * slot.energy;
      wSum += slot.energy;
      kinds.add(slot.kind);
      if (step % 4 === 0) downbeats++;
      else offbeats++;
    }
    const beatLock = wSum > 0 ? wAcc / wSum : 0;

    // 2. Rhythmic variety across accel / brake / shoot / boost / impact (3+ distinct kinds = full credit)
    const variety = Math.min(1, (kinds.size - 1) / 2) * 0.65 + 0.35;

    // 3. Syncopation pocket: reward both an anchor downbeat AND off-beat hits (ideal ~40%–75% off-beat)
    const offRatio = offbeats / active.length;
    const hasAnchor = downbeats > 0 ? 1 : 0.65;
    const syncopation = hasAnchor * Math.max(0, 1 - Math.abs(offRatio - 0.58) / 0.58);

    // 4. Non-spam density bell curve: sweet spot is 25%–55% step occupancy; >75% spam drops sharply
    const density = active.length / this.steps;
    const densityScore =
      density < 0.25
        ? density / 0.25
        : density <= 0.55
          ? 1
          : Math.max(0, 1 - (density - 0.55) / 0.35);

    const score = Math.max(
      0,
      Math.min(1, 0.3 * beatLock + 0.3 * variety + 0.2 * syncopation + 0.2 * densityScore)
    );
    return {
      score,
      beatLock,
      variety,
      syncopation,
      densityScore,
      boostChargePerSec: score * score * maxBoostChargePerSec, // quadratic curve rewards truly locked grooves
    };
  }

  /** Returns active step occupancy mask (0..1 energy per step) for visualizers or percussion pattern adaptation. */
  getPocketMask(): number[] {
    return this.slots.map((s) => (s ? s.energy : 0));
  }

  start(): void {
    if (this.eventId !== null) return;
    this.eventId = Tone.getTransport().scheduleRepeat((time) => {
      const step = this.stepCounter % this.steps;
      const loop = Math.floor(this.stepCounter / this.steps);
      const prev = this.slots[(step - 1 + this.steps) % this.steps];
      const slot = this.slots[step];
      this.stepCounter++;

      // Replay captured actions on subsequent loop passes as a subtle chord-following ostinato
      if (slot && loop > slot.recordedLoop) {
        this.playOstinatoSlot(slot, time);
        this.onStep?.(step, slot, Boolean(prev), time);
        slot.energy *= this.decayPerLoop;
        if (slot.energy < this.minEnergy) this.slots[step] = null;
      } else {
        this.onStep?.(step, null, Boolean(prev && loop > prev.recordedLoop), time);
      }
    }, "16n");
  }

  private playOstinatoSlot(slot: PhraseSlot, time: number): void {
    const vel = Math.max(0.1, slot.energy * 0.65);
    switch (slot.kind) {
      case "accel":
        this.swellSynth.triggerAttackRelease(this.harmony.chordToneHz(0, 0), "16n", time, vel);
        break;
      case "brake":
        this.brakeSynth.triggerAttackRelease("32n", time, vel * 0.8);
        break;
      case "shoot":
        this.shootSynth.triggerAttackRelease(this.harmony.chordToneHz(slot.degreeIndex, 2), "32n", time, vel);
        break;
      case "boost":
        this.swellSynth.triggerAttackRelease(this.harmony.chordToneHz(2, 1), "16n", time, vel);
        break;
      case "impact":
        this.impactSynth.triggerAttackRelease(this.harmony.chordToneHz(0, 0), "16n", time, vel);
        break;
    }
  }

  clear(): void {
    this.slots.fill(null);
  }

  dispose(): void {
    if (this.eventId !== null) {
      Tone.getTransport().clear(this.eventId);
      this.eventId = null;
    }
    this.swellSynth.dispose();
    this.brakeSynth.dispose();
    this.shootSynth.dispose();
    this.impactSynth.dispose();
    this.filter.dispose();
    this.out.dispose();
  }
}
```

### 4.6 Groove-to-Boost Tension Build & Ultra-Bass Drop (`GrooveDropController`)

Closes the loop between **player mechanics, live musical performance, and tactile game feel**:
1. Best-sounding player action loops (`ActionPhraseLooper.evaluateGroove()`) fill the gameplay **Boost / Overdrive meter** faster.
2. As `grooveScore` and `boostMeter` climb toward ready (`boostMeter > 0.35`), `GrooveDropController` cranks a **tension build**:
   - **High-pass resonant sweep** on `musicHighPass` (`24 Hz -> 520 Hz`, `Q: 0.7 -> 4.5`) that deliberately pulls sub-bass out of the mix right before impact so the drop hits twice as hard.
   - **Accelerating snare/hi-hat roll** (`8n -> 16n -> 32n` subdivision ratchet synced to `Tone.getTransport()`).
   - **Harmonic pitch riser** gliding up the active `MusicSeed` chord root (`root -> +12st -> +24st`).
3. The moment the player activates **Boost / Overdrive**, `triggerUltraBassDrop()` snaps into the tightest micro-groove pocket (`<= 45 ms`), slams `musicHighPass` back to `20 Hz`, kills the riser/roll cleanly, and unleashes a **chord-root 808 sub-slam + detuned Reese ultra-bass roar + quarter-note sidechain pump** across the overdrive window.

```ts
export class GrooveDropController {
  private readonly riserOsc: Tone.Oscillator;
  private readonly riserGain: Tone.Gain;
  private readonly rollNoise: Tone.NoiseSynth;
  private readonly rollFilter: Tone.Filter;
  private readonly dropSub: Tone.MembraneSynth;
  private readonly dropReeseA: Tone.Oscillator;
  private readonly dropReeseB: Tone.Oscillator;
  private readonly dropDrive: Tone.Distortion;
  private readonly dropFilter: Tone.Filter;
  private readonly dropGain: Tone.Gain;
  private rollEventId: number | null = null;
  private tension = 0;
  private dropUntil = 0;
  private rollStep = 0;

  constructor(
    private readonly musicBus: Tone.Gain,
    sfxBus: Tone.ToneAudioNode,
    private readonly musicHighPass: Tone.Filter, // insert before musicBus (type: "highpass", freq: 20)
    private readonly harmony: TrackHarmonyClock
  ) {
    // Harmonic tension riser (glides across active MusicSeed root octaves)
    this.riserGain = new Tone.Gain(0).connect(sfxBus);
    this.riserOsc = new Tone.Oscillator({ type: "sawtooth", frequency: 110 }).connect(this.riserGain).start();

    // Accelerating snare/hat tension roll
    this.rollFilter = new Tone.Filter({ type: "bandpass", frequency: 1800, Q: 1.8 }).connect(sfxBus);
    this.rollNoise = new Tone.NoiseSynth({
      noise: { type: "white" },
      envelope: { attack: 0.002, decay: 0.055, sustain: 0, release: 0.03 },
    }).connect(this.rollFilter);

    // Ultra-Bass Drop layer 1: 808 sub-impact slam
    this.dropSub = new Tone.MembraneSynth({
      pitchDecay: 0.09,
      octaves: 4,
      oscillator: { type: "sine" },
      envelope: { attack: 0.002, decay: 0.55, sustain: 0.08, release: 0.45 },
    }).connect(sfxBus);

    // Ultra-Bass Drop layer 2: detuned Reese ultra-bass roar locked to active MusicSeed chord root
    this.dropGain = new Tone.Gain(0).connect(sfxBus);
    this.dropFilter = new Tone.Filter({ type: "lowpass", frequency: 180, Q: 3.6, rolloff: -24 }).connect(this.dropGain);
    this.dropDrive = new Tone.Distortion({ distortion: 0.34, wet: 0.45 }).connect(this.dropFilter);
    this.dropReeseA = new Tone.Oscillator({ type: "sawtooth", frequency: 55, detune: -16 }).connect(this.dropDrive).start();
    this.dropReeseB = new Tone.Oscillator({ type: "sawtooth", frequency: 55, detune: +16 }).connect(this.dropDrive).start();

    // 32nd-note transport grid drives both the accelerating tension roll and post-drop sidechain pump
    this.rollEventId = Tone.getTransport().scheduleRepeat((time) => {
      const idx = this.rollStep++;
      if (time < this.dropUntil) {
        // Track stays locked to chord root during overdrive + quarter-note sidechain pump
        const subHz = this.harmony.chordToneHz(0, -1);
        this.dropReeseA.frequency.rampTo(subHz, 0.05, time);
        this.dropReeseB.frequency.rampTo(subHz, 0.05, time);
        if (idx % 8 === 0) {
          this.musicBus.gain.cancelScheduledValues(time);
          this.musicBus.gain.rampTo(0.28, 0.012, time);
          this.musicBus.gain.rampTo(0.66, 0.16, time + 0.03);
        }
        return;
      }
      if (this.tension < 0.25) return;
      // Escalate roll rate: 8n (every 4 ticks) -> 16n (every 2 ticks) -> 32n (every tick)
      const stride = this.tension > 0.8 ? 1 : this.tension > 0.52 ? 2 : 4;
      if (idx % stride === 0) {
        this.rollFilter.frequency.rampTo(1200 + this.tension * 5200, 0.02, time);
        this.rollNoise.triggerAttackRelease("64n", time, 0.12 + this.tension * 0.48);
      }
    }, "32n");
  }

  /** Call every frame with live groove score [0..1] and boost meter [0..1] to crank the tension build. */
  updateBuild(grooveScore: number, boostMeter: number): void {
    const now = Tone.now();
    if (now < this.dropUntil) return; // drop owns the filter & sub until overdrive ends
    const ramp = Math.max(0, Math.min(1, (boostMeter - 0.35) / 0.65));
    this.tension = ramp * (0.45 + 0.55 * Math.max(0, Math.min(1, grooveScore)));

    // Sweep HPF up to thin the low end before the drop + climb the harmonic pitch riser
    this.musicHighPass.frequency.rampTo(20 + this.tension * this.tension * 500, 0.08, now);
    this.musicHighPass.Q.rampTo(0.7 + this.tension * 3.8, 0.08, now);
    const rootHz = this.harmony.chordToneHz(0, 0);
    this.riserOsc.frequency.rampTo(rootHz * Math.pow(2, this.tension * 2), 0.06, now);
    this.riserGain.gain.rampTo(this.tension > 0.2 ? (this.tension - 0.2) * 0.22 : 0, 0.08, now);
  }

  /** Unleash the Ultra-Bass Drop on Boost / Overdrive activation! */
  triggerUltraBassDrop(durationSec = 4.0): void {
    const t = this.harmony.nextGrooveTime(16, 0.045);
    const subHz = this.harmony.chordToneHz(0, -1); // deep chord-root sub octave (~32–65 Hz)
    this.tension = 0;
    this.dropUntil = t + durationSec;

    // 1. Cut HPF back to 20 Hz and silence tension riser on the exact impact frame
    this.musicHighPass.frequency.cancelScheduledValues(t);
    this.musicHighPass.frequency.rampTo(20, 0.012, t);
    this.musicHighPass.Q.rampTo(0.7, 0.012, t);
    this.riserGain.gain.cancelScheduledValues(t);
    this.riserGain.gain.rampTo(0, 0.01, t);

    // 2. Slam the 808 sub-impact on the chord root
    this.dropSub.triggerAttackRelease(subHz, "2n", t, 0.95);

    // 3. Unleash the detuned Reese ultra-bass roar + resonant filter sweep across the overdrive window
    this.dropReeseA.frequency.setValueAtTime(subHz, t);
    this.dropReeseB.frequency.setValueAtTime(subHz, t);
    this.dropGain.gain.cancelScheduledValues(t);
    this.dropGain.gain.rampTo(0.46, 0.025, t);
    this.dropGain.gain.rampTo(0, 0.45, t + Math.max(0.5, durationSec - 0.45));

    this.dropFilter.frequency.cancelScheduledValues(t);
    this.dropFilter.frequency.setValueAtTime(140, t);
    this.dropFilter.frequency.exponentialRampToValueAtTime(2200, t + 0.14);
    this.dropFilter.frequency.exponentialRampToValueAtTime(520, t + durationSec * 0.75);
  }

  dispose(): void {
    if (this.rollEventId !== null) {
      Tone.getTransport().clear(this.rollEventId);
      this.rollEventId = null;
    }
    this.riserOsc.stop().dispose();
    this.riserGain.dispose();
    this.rollNoise.dispose();
    this.rollFilter.dispose();
    this.dropSub.dispose();
    this.dropReeseA.stop().dispose();
    this.dropReeseB.stop().dispose();
    this.dropDrive.dispose();
    this.dropFilter.dispose();
    this.dropGain.dispose();
  }
}
```
