# Groove-to-Boost Tension Build and Ultra-Bass Drop (`GrooveDropController`)

Use when: a boost or overdrive meter should charge from groove quality, build tension, and drop on activation.

Snippets assume `import * as Tone from "tone";`. `TrackHarmonyClock` comes from the `MusicSeed` row and `evaluateGroove()` from the `ActionPhraseLooper` row of the decision table.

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
