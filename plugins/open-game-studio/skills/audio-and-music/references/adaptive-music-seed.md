# Track-Seeded Adaptive Music: MusicSeed and System Wiring

Use when: giving each track, level, or biome its own musical identity and wiring action sounds into the soundtrack.

> **Rule:** *"Engine sounds, shooting, and other action sounds must become part of the music during play, and the music must adapt to player actions while still owning its overall track-specific music seed."*

When building multiple games or demos in a monorepo, host these modules in a shared workspace package (e.g., `packages/audio` -> `@demos/audio`) rather than duplicating them inside each `games/*` folder.

## The six coupled components

Action sounds should never clash harmonically or rhythmically with the soundtrack. Structure every game's live audio around six coupled components (full reusable `@demos/audio`-ready TypeScript implementations: `MusicSeed` below; the engine, action SFX and conductor, phrase looper, and drop controller each have their own row in the `SKILL.md` decision table):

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
// High-level API wiring (placeholder IDs — substitute the user's own track/level ID; each class has its own row in the SKILL.md decision table)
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

## Deterministic track `MusicSeed` and `TrackHarmonyClock`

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
