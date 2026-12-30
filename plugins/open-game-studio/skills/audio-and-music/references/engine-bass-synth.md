# Multi-Layered Bassy Synth Engines (`HarmonicEngine`)

Use when: building continuous vehicle engine, hover turbine, thruster, or charge-beam sound.

Never a single raw turbine drone. Snippets assume `import * as Tone from "tone";`. `TrackHarmonyClock` comes from the `MusicSeed` row of the decision table.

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
