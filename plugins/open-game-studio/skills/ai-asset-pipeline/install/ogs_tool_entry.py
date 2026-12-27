#!/usr/bin/env python3
"""Installed per-tool launcher → D20 ogs_tool.py (tool name = parent directory)."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path


def main() -> int:
    tool = Path(__file__).resolve().parent.name
    d20 = Path(os.environ.get("OGS_D20_ROOT", "")).expanduser()
    if not d20.is_dir():
        print("OGS_D20_ROOT not set", file=sys.stderr)
        return 2
    runner = d20 / "skills/ai-asset-pipeline/scripts/ogs_tool.py"
    if not runner.is_file():
        return 2
    return subprocess.run([sys.executable, str(runner), tool, *sys.argv[1:]], check=False).returncode


if __name__ == "__main__":
    raise SystemExit(main())