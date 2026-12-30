# ACE-Step 1.5 Local & API Music Workflow

Use when: composing full instrumentals, boss themes, biome loops, stems, or intro scores, and cutting seamless loops.

Verified against `ACE-Step/ACE-Step-1.5` (`2e59c9d0`, MIT — recommended) and `ACE-Music/ACE-Step` v1 (`2571b814`, Apache-2.0 — legacy notes below).

Use **`ACE-Step/ACE-Step-1.5`** (MIT code & weights, faster, supports `ACESTEP_API_KEY`) as the primary local music engine. `ACE-Music/ACE-Step` (v1, Apache-2.0) is also cataloged for legacy checkpoints, but **do not run v1's `infer-api.py` or `trainer-api.py`** — both hardcode an unauthenticated `0.0.0.0:8000` bind (`infer-api.py` also accepts arbitrary `output_path` writes).

## Script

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

Usage: `python3 <this-skill-dir>/scripts/acestep_client.py {health,generate} [options]` (`--help`, `generate --help`). Env: `ACESTEP_API_URL` (default `http://127.0.0.1:8001`), `ACESTEP_API_KEY`.

Usage: `python3 <this-skill-dir>/scripts/loop_audio.py <input> -o <out.ogg|.mp3|.wav|.flac> (--bpm N --bars N | --length S)` (`--help` for options).

## Safe Local Server Startup

Never run the upstream `run_api_server.sh` as-is (it hardcodes `--host 0.0.0.0` without requiring auth and activates a hardcoded conda path). Start ACE-Step 1.5 on loopback with an API key:

```bash
export ACESTEP_API_KEY="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
python -m acestep.api.server_cli --host 127.0.0.1 --port 8001
```

If exposing ACE-Step across a trusted private LAN, terminate TLS via a reverse proxy and enforce `ACESTEP_API_KEY` on every request. Do not enable TensorBoard (`start_tensorboard` spawns `--bind_all` on port `6006`) on shared networks.

## Prompting Game Music That Loops Cleanly

- **Put genre, mood, and instrumentation first:** `"Cozy acoustic tavern theme, lute, wooden flute, soft bodhran percussion, warm fireplace ambience, instrumental only, no vocals"`.
- **Always specify `--bpm`, `--key-scale`, and `--duration`** so `scripts/loop_audio.py --bpm <BPM> --bars <N>` cuts on exact bar boundaries.
- **Request extra tail bars:** Generate 12–16 bars when you need an 8-bar loop so `--start-bars 2` skips the intro fade-in and leaves audio after bar 10 for the equal-power crossfade tail.
- **Adaptive music stems:** Generate 2–3 tracks at the exact same BPM and key (e.g., *Explore* at low intensity, *Combat* with drums + brass) and crossfade gain nodes in `Tone.js` on bar boundaries (`Tone.getTransport().scheduleOnce(..., "@1m")`).

## Remote Cloud Endpoint

To target an HTTPS ACE-Step endpoint instead of local `127.0.0.1:8001`:

```bash
export ACESTEP_API_URL="https://api.acemusic.ai"
export ACESTEP_API_KEY="..."
python3 <this-skill-dir>/scripts/acestep_client.py generate --caption "..." -o out.mp3
```

`acestep_client.py` rejects non-HTTPS remote URLs (allowing plain `http://` only for loopback `127.0.0.1` / `localhost` / `::1`) and never writes credentials to disk.

## Legacy `ACE-Music/ACE-Step` (v1, Apache-2.0) Notes

Prefer **ACE-Step 1.5** (MIT) for all new work. If you must run an existing v1 checkpoint from `ACE-Music/ACE-Step` (`2571b814`):
- **Never run `infer-api.py` or `trainer-api.py` directly:** both hardcode `uvicorn.run(app, host="0.0.0.0", port=8000)` with no authentication, and `infer-api.py` writes directly to caller-supplied `output_path` (arbitrary file write).
- **Keep the Gradio GUI on loopback:** `python3 acestep/gui.py --server_name 127.0.0.1 --share false` (our shell guard blocks `--server_name 0.0.0.0` and `--share`).
- **Official weights only:** v1's `pipeline_ace_step.py` calls `torch.load` without `weights_only=True`, `LangSegment.py` unpickles a langid model, and `trainer.py` loads `m-a-p/MERT-v1-330M` with `trust_remote_code=True`. Never load untrusted third-party `.pt`/`.ckpt` files.
