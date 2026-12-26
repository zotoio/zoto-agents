#!/usr/bin/env python3
"""Cut a seamless equal-power crossfaded loop from any audio file.

Requires `ffmpeg`, `ffprobe`, and `numpy`. Outputs JSON to stdout.
Example:
  python3 loop_audio.py track.mp3 --bpm 120 --bars 8 --start-bars 2 -o loop.ogg
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

CODECS = {
    ".ogg": ["-c:a", "libvorbis", "-q:a", "6"],
    ".mp3": ["-c:a", "libmp3lame", "-q:a", "2"],
    ".wav": ["-c:a", "pcm_s16le"],
    ".flac": ["-c:a", "flac"],
}


def fail(msg: str) -> int:
    print(json.dumps({"ok": False, "error": msg}))
    return 1


def probe(path: Path) -> tuple[int, int]:
    res = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            "stream=sample_rate,channels",
            "-of",
            "csv=p=0",
            str(path),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    parts = res.stdout.strip().split(",")
    return int(parts[0]), int(parts[1])


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Create a seamless equal-power crossfaded audio loop.")
    ap.add_argument("input", help="Source audio file")
    ap.add_argument("-o", "--output", required=True, help="Output .ogg / .wav / .mp3 / .flac")
    ap.add_argument("--start", type=float, default=0.0, help="Start offset in seconds")
    ap.add_argument("--length", type=float, default=None, help="Loop length in seconds")
    ap.add_argument("--bpm", type=float, default=None, help="Tempo in BPM (used with --bars)")
    ap.add_argument("--bars", type=int, default=None, help="Loop length in bars")
    ap.add_argument("--start-bars", type=int, default=None, help="Start offset in bars")
    ap.add_argument("--beats-per-bar", type=int, default=4)
    ap.add_argument("--xfade", type=float, default=0.5, help="Crossfade duration in seconds")
    args = ap.parse_args(argv)

    src = Path(args.input)
    dst = Path(args.output)
    ext = dst.suffix.lower()
    if ext not in CODECS:
        return fail(f"Unsupported output extension {ext!r}; expected one of {', '.join(sorted(CODECS))}")
    if not src.is_file():
        return fail(f"Input file not found: {src}")

    bar = (args.beats_per_bar * 60.0 / args.bpm) if (args.bpm and args.bpm > 0) else None
    length = (args.bars * bar) if (bar and args.bars) else args.length
    start = (args.start_bars * bar) if (bar and args.start_bars is not None) else args.start
    if not length or length <= 0 or start < 0 or args.xfade < 0:
        return fail("Provide positive --length (or --bpm with --bars) and non-negative --start/--xfade")

    try:
        import numpy as np
    except ImportError:
        return fail("numpy is required: pip install numpy")

    try:
        rate, channels = probe(src)
        raw = subprocess.run(
            ["ffmpeg", "-v", "error", "-i", str(src), "-f", "f32le", "-acodec", "pcm_f32le", "-"],
            capture_output=True,
            check=True,
        ).stdout
    except (subprocess.CalledProcessError, ValueError, FileNotFoundError) as exc:
        return fail(f"Cannot decode {src}: {exc}")

    audio = np.frombuffer(raw, dtype=np.float32).reshape(-1, channels)
    s, n, x = int(start * rate), int(length * rate), int(args.xfade * rate)
    if x >= n or s + n + x > len(audio):
        return fail(
            f"Need {start + length + args.xfade:.2f}s of audio; source is {len(audio) / rate:.2f}s"
        )

    loop = audio[s : s + n].copy()
    if x > 0:
        t = np.linspace(0.0, 1.0, x, dtype=np.float32)[:, None]
        loop[:x] = audio[s : s + x] * np.sqrt(t) + audio[s + n : s + n + x] * np.sqrt(1.0 - t)

    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-f",
            "f32le",
            "-ar",
            str(rate),
            "-ac",
            str(channels),
            "-i",
            "-",
            *CODECS[ext],
            str(dst),
        ],
        input=loop.tobytes(),
        check=True,
    )
    print(json.dumps({"ok": True, "path": str(dst), "start": round(start, 3), "length": round(length, 3), "xfade": args.xfade}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
