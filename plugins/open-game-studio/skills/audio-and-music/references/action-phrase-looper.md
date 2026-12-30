# Live Player-Action Phrase Looper (`ActionPhraseLooper`)

Use when: player accelerate, brake, and shoot sequences should become a loop the track adapts around, with a groove score.

Snippets assume `import * as Tone from "tone";`. `TrackHarmonyClock` comes from the `MusicSeed` row of the decision table.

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
