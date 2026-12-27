#!/usr/bin/env python3
"""Run a declarative local-GPU asset batch end to end.

Usage:
  python3 skills/ai-asset-pipeline/scripts/ogs_asset_batch.py \\
    --project . \\
    --manifest path/to/batch.json \\
    [--mock] [--dry-run]

Prints a single JSON summary to stdout (suitable for agents).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(description="Open Game Studio local-GPU asset batch runner")
    parser.add_argument("--project", type=Path, default=Path("."), help="Game repo root")
    parser.add_argument("--manifest", type=Path, required=True, help="Batch manifest JSON")
    parser.add_argument("--mock", action="store_true", help="Use fixture/mock backends (CI)")
    parser.add_argument("--dry-run", action="store_true", help="Plan stages without GPU/Blender")
    args = parser.parse_args()

    project_root = args.project.resolve()
    manifest_path = args.manifest.resolve()
    skill_dir = Path(__file__).resolve().parents[1]

    sys.path.insert(0, str(skill_dir))
    from local_gpu.runner import run_batch  # noqa: WPS433

    summary = run_batch(
        project_root=project_root,
        manifest_path=manifest_path,
        skill_dir=skill_dir,
        mock=args.mock,
        dry_run=args.dry_run,
    )
    print(json.dumps(summary, indent=2))
    return 0 if summary.get("ok") else 2


if __name__ == "__main__":
    raise SystemExit(main())