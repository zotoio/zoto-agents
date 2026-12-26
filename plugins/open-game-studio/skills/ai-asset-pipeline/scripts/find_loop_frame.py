#!/usr/bin/env python3
"""Find the best seamless loop point in a directory of numbered PNG frames.

Requires `numpy` and `pillow`. Outputs JSON to stdout.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

EMBED_SIZE = 32
MIN_SIM = 0.90
TOP_K = 10


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Find best seamless loop frame in a PNG sequence.")
    ap.add_argument("frames_dir", help="Directory containing numbered *.png frames")
    ap.add_argument("--skip", type=int, default=10, help="Skip first N frames (default: 10)")
    ap.add_argument("--min-gap", type=int, default=5, help="Minimum frame separation between peaks")
    args = ap.parse_args(argv)

    try:
        import numpy as np
        from PIL import Image
    except ImportError as exc:
        print(json.dumps({"ok": False, "error": f"Missing dependency: {exc}"}))
        return 1

    frames_dir = Path(args.frames_dir)
    paths = sorted(frames_dir.glob("*.png"))
    if len(paths) < args.skip + 2:
        print(json.dumps({"ok": False, "error": f"Not enough frames ({len(paths)}) for skip={args.skip}"}))
        return 1

    embeddings = []
    for p in paths:
        img = Image.open(p).convert("RGB").resize((EMBED_SIZE, EMBED_SIZE))
        vec = np.array(img, dtype=np.float32).flatten()
        embeddings.append(vec / (np.linalg.norm(vec) + 1e-8))

    n = len(embeddings)
    for window in (7, 1):
        first = args.skip + window
        last = n - window
        if first > last:
            continue
        scored = []
        for start in range(first, last + 1):
            sim = sum(float(np.dot(embeddings[o], embeddings[start + o])) for o in range(window)) / window
            scored.append((start, sim))
        scored.sort(key=lambda item: -item[1])
        peaks: list[tuple[int, float]] = []
        for idx, sim in scored[:TOP_K]:
            if all(abs(idx - k) >= args.min_gap for k, _ in peaks):
                peaks.append((idx, sim))
        if not peaks:
            continue
        top_sim = max(s for _, s in peaks)
        latest = max(peaks, key=lambda c: c[0])
        best = latest if (top_sim - latest[1] < 0.01) else max(peaks, key=lambda c: c[1])
        if best[1] >= MIN_SIM:
            print(
                json.dumps(
                    {
                        "ok": True,
                        "loop_frame": best[0] + 1,
                        "similarity": round(best[1], 4),
                        "window": window,
                        "total_frames": n,
                    }
                )
            )
            return 0

    print(
        json.dumps(
            {
                "ok": True,
                "loop_frame": n,
                "similarity": 0.0,
                "window": 0,
                "total_frames": n,
                "note": "no strong loop point found; using full clip",
            }
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
