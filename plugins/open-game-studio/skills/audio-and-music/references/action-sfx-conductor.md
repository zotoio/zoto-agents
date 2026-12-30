# Scale-Tuned Action SFX and Bidirectional Music Adaptation

Use when: weapons, drifts, pickups, or impacts must play in key, or the music must react to player actions.

Snippets assume `import * as Tone from "tone";`. `TrackHarmonyClock` comes from the `MusicSeed` row of the decision table; `PhraseSlot` comes from the `ActionPhraseLooper` row.

## `MusicalActionSfx`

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

## `ActionAdaptiveConductor`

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
