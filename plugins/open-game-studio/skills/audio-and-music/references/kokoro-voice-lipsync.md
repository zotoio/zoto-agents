# Kokoro Voice Acting, Narration and Lip-Sync

Use when: the game or intro needs NPC barks, narration, voice lines, or mouth animation.

Verified against `hexgrad/kokoro` (`dfb907a0`, Apache-2.0 code & weights; PyPI `kokoro@0.9.4`, npm `kokoro-js@1.2.1`). Runs as local Python 24 kHz WAV (preferred) or WebGPU/WASM.

**Kokoro-82M** (`hexgrad/kokoro`, **Apache-2.0** for both code and weights; 82M parameters, 24 kHz mono WAV) runs locally on CPU or GPU with near-instant synthesis across 54 voices and 8 languages (`a` American English, `b` British English, `e` Spanish, `f` French, `h` Hindi, `i` Italian, `j` Japanese, `p` Portuguese, `z` Mandarin).

**Recommended path: local Python authoring-time WAV generation** (clean `torch.load(..., weights_only=True)`, zero cloud cost, zero runtime download for players):

```bash
# Dedicated venv outside the game repo
uv venv -p 3.11 && source .venv/bin/activate
uv pip install "kokoro==0.9.4" soundfile

# Single voice line via CLI
python3 -m kokoro -l a -v af_heart -t "The gate opens at dawn. Hold the bridge!" -o assets/voice/intro_line.wav
```

## Batch voice acting and voice blending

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

# Voice blending example pair: af_heart + bm_george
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

## Browser / Node option (`kokoro-js`)
Only use `kokoro-js@1.2.1` when a game genuinely needs dynamic runtime TTS (e.g., player-typed names or procedural dialogue) and cannot pre-bake lines:
- Prefer **browser WebGPU / WASM** (`dtype: "q8"` or `"q4"`) with self-hosted ONNX weights rather than shipping `kokoro-js` on a Node server.
- In Node, `kokoro-js` pulls `@huggingface/transformers@^3.5.1` -> `onnxruntime-node` (`tar`/`sharp` transitive advisories) — audit with `pnpm audit` and apply `pnpm.overrides` if used server-side.

## Licensing note on `espeak-ng`
English G2P (`misaki[en]`) handles common English words natively, falling back to system `espeak-ng` (**GPL-3.0**) for out-of-vocabulary words and several non-English languages. Because Open Game Studio runs Kokoro as a standalone authoring tool that emits `.wav`/`.ogg` audio files, `espeak-ng`'s GPL-3.0 license does not cover the rendered voice audio you ship in your game. Do **not** statically link or bundle `espeak-ng` into a proprietary game executable.

## Lip-sync handoff (2D Rigby2D and 3D VRM)

### 2D skeletal characters (`jaisurya-dev-art/rigby2d`)
Rigby2D natively aligns audio tracks to 2D mouth viseme slot keys through its sandboxed stdio MCP server (`rigby2d-mcp --root <project-dir>`):
1. Generate the character's dialogue line as a 24 kHz mono `.wav` with **Kokoro-82M**.
2. Call Rigby2D's `add_audio_track` tool with the `.wav` path inside `--root`.
3. Call Rigby2D's `lip_sync` tool passing either the exact **script text** (loudness + text phoneme alignment), a **Rhubarb Lip Sync** JSON cue file, a **Papagayo/Moho** `.dat` file, or on-device Whisper alignment.
4. Export the animated Rigby2D skeleton to your game runtime (Phaser 4, PixiJS 8, Godot 4, Unity, Defold, JS, or Rust) — the mouth keyframes stay synchronized with the baked `.ogg`/`.wav` file.

### 3D VRM avatars (`@pixiv/three-vrm`)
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
