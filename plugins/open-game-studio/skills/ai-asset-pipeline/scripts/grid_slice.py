#!/usr/bin/env python3
"""Slice a grid sprite/icon sheet into individual RGBA PNGs safely.

Sanitizes --names to prevent path traversal outside --output.
Requires Pillow (`pip install pillow`).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

SAFE_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")


def fail(msg: str) -> int:
    print(json.dumps({"ok": False, "error": msg}))
    return 1


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Slice a ColsxRows grid image into individual PNGs.")
    p.add_argument("input", help="Source grid image path")
    p.add_argument("-o", "--output", required=True, help="Output directory")
    p.add_argument("--grid", default="2x2", help="Grid dimensions ColsxRows (default: 2x2)")
    p.add_argument("--names", default=None, help="Comma-separated output basenames (no .png)")
    args = p.parse_args(argv)

    try:
        cols_s, rows_s = args.grid.lower().split("x", 1)
        cols, rows = int(cols_s), int(rows_s)
        if cols < 1 or rows < 1 or cols > 64 or rows > 64:
            raise ValueError("grid out of bounds")
    except ValueError:
        return fail(f"Invalid --grid {args.grid!r}; expected ColsxRows like 2x2")

    total = cols * rows
    names: list[str] | None = None
    if args.names:
        names = [n.strip() for n in args.names.split(",")]
        if len(names) != total:
            return fail(f"--names has {len(names)} entries, but grid {args.grid} has {total} cells")
        for n in names:
            if not SAFE_NAME_RE.match(n) or ".." in n:
                return fail(f"Unsafe cell name {n!r}; use only alphanumeric, '.', '_', '-'")

    try:
        from PIL import Image
    except ImportError:
        return fail("Pillow is required: pip install pillow")

    src = Path(args.input)
    if not src.is_file():
        return fail(f"Input image not found: {src}")

    out_dir = Path(args.output).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    img = Image.open(src).convert("RGBA")
    w, h = img.size
    cell_w, cell_h = w // cols, h // rows
    if cell_w < 1 or cell_h < 1:
        return fail(f"Image {w}x{h} is smaller than grid {cols}x{rows}")

    paths: list[str] = []
    for idx in range(total):
        row, col = divmod(idx, cols)
        x0, y0 = col * cell_w, row * cell_h
        cell = img.crop((x0, y0, x0 + cell_w, y0 + cell_h))
        stem = names[idx] if names else f"{idx + 1:02d}"
        dest = (out_dir / f"{stem}.png").resolve()
        try:
            dest.relative_to(out_dir)
        except ValueError:
            return fail(f"Output path escaped target directory: {stem}")
        cell.save(dest)
        paths.append(str(dest))

    print(json.dumps({"ok": True, "cells": total, "cell_size": f"{cell_w}x{cell_h}", "paths": paths}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
