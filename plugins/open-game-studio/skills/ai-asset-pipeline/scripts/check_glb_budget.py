#!/usr/bin/env python3
"""Check GLB files against a triangle budget (stdlib only, no network)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from local_gpu.validators import glb_triangle_count, validate_glb_budget  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(
        description="Check GLB files against a triangle budget.",
        epilog="Exit codes: 0 all within budget, 1 over budget, missing or unreadable, 2 bad usage.",
    )
    p.add_argument("glb", nargs="+", help="GLB file(s) to check")
    p.add_argument("--max-tris", type=int, required=True, help="Maximum triangles per file")
    args = p.parse_args(argv)
    if args.max_tris < 1:
        p.error("--max-tris must be a positive integer")

    results = []
    for name in args.glb:
        path = Path(name)
        tris = None
        try:
            tris = glb_triangle_count(path)
            issues = validate_glb_budget(path, args.max_tris)
        except Exception as exc:  # malformed GLBs raise many types
            issues = [f"unreadable_glb:{type(exc).__name__}"]
        results.append({"path": name, "triangle_count": tris, "ok": not issues, "issues": issues})

    ok = all(r["ok"] for r in results)
    print(json.dumps({"ok": ok, "max_tris": args.max_tris, "files": results}))
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
