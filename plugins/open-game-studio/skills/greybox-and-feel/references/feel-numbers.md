# Feel: Tuning Order and Starting Values

Use when: controls feel stiff or floaty, hits feel weak, or the camera and screen shake need tuning (`Rung 2: Core Loop Feel` / legacy stage 4).

Still grey. Change one thing at a time so the game stays playable after every step.

## Feedback Order

Add feedback to the most frequent action first, in this order, and stop when it feels good:
1. a pose or squash before and after
2. a short pause on contact
3. a flash on what was hit
4. a sound
5. sparks
6. knock-back
7. a number, only if the player needs it

Five sounds cover most games: action, hit, hurt, reward, end. Use `jsfxr` (`audio-and-music`) for instant zero-asset arcade presets during Core Loop Feel, and vary pitch by about 5% so repeats do not grate. For deeper genre-specific feel, camera, or input tuning patterns, you can also consult individual discipline guides in `gamedev-skills/awesome-gamedev-agent-skills` (without installing its router).

**Always include** a switch for screen shake, and respect the system's reduced-motion setting. Never flash the full screen more than three times a second.

## Playtest Checkpoint & Done Definition

Let the user replay their core verb, offer **multi-select** feel tweaks (+ free-text `other`) based on their feedback, and advance once controls respond cleanly, feedback hits clearly, and shake/reduced-motion toggles work.

## Starting Values

Starting points, not rules. Put them in the settings file, then tune by playing. Adapted from [seeconever/game-studio](https://github.com/seeconever/game-studio) (MIT).

## Movement

| What | Start with |
| --- | --- |
| Reaction to a key press | visible on the next frame, never above 0.1 s |
| Jump still allowed after leaving a ledge (coyote time) | 0.10 s |
| Jump pressed early still counts (jump buffer) | 0.12 s |
| Gravity while falling | 1.6 to 2 times the rising gravity |
| Lane change | 0.15 to 0.20 s |
| Dodge | 0.35 s long, no damage in the first 0.2 s |

## Hits

| What | Start with |
| --- | --- |
| Pause on a normal hit / a heavy hit | 0.05 s / 0.12 s |
| Screen shake | 0.2 s, fading; rotate the camera slightly instead of moving it |
| Knock-back | most of the distance in the first 0.1 s |
| No damage after being hit | 0.8 s, with a blinking player |
| Warning before a boss attack | 0.6 to 0.9 s; later in the fight never under 0.4 s |

## Camera

| What | Start with |
| --- | --- |
| Follow delay | about 0.15 s |
| Look ahead | 1 to 2 s of travel |
| Wider view at top speed | +8 to +12 degrees |

Use smoothing that does not depend on frame rate: `value += (target - value) * (1 - Math.exp(-dt / delay))`.

## Hit Pause Without Breaking the Rules

Pause inside the simulation, not by skipping frames, so bots and replays see the same thing:

```ts
if (this.pause > 0) {
  this.pause -= dt;
  return;
}
```

## Five Sounds With No Files

```ts
let audio: AudioContext | undefined;

/** Call `unlockAudio` from the first key press or tap; browsers block sound before that. */
export function unlockAudio(): void {
  audio ??= new AudioContext();
  void audio.resume();
}

function tone(from: number, to: number, seconds: number, type: OscillatorType = "triangle", volume = 0.2): void {
  if (!audio) return;
  const vary = 1 + (Math.random() - 0.5) * 0.1;
  const start = audio.currentTime;
  const oscillator = new OscillatorNode(audio, { type, frequency: from * vary });
  const gain = new GainNode(audio, { gain: volume });
  oscillator.frequency.exponentialRampToValueAtTime(to * vary, start + seconds);
  gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + seconds);
}

export const sounds = {
  action: () => tone(320, 520, 0.09),
  hit: () => tone(180, 60, 0.14, "square"),
  hurt: () => tone(140, 45, 0.3, "sawtooth"),
  reward: () => tone(660, 990, 0.12),
  end: () => tone(440, 110, 0.7),
};
```

`Math.random()` is fine here because sound does not change the rules.
