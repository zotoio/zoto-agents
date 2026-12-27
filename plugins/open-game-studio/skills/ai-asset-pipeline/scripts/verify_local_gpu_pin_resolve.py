#!/usr/bin/env python3
"""Dry-run pip resolution per tool stack + constraints (no installs)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SKILL_DIR = Path(__file__).resolve().parents[1]
PIN_PATH = SKILL_DIR / "references" / "upstream-pins.json"
sys.path.insert(0, str(SKILL_DIR))

from local_gpu.install.pip_resolve import pip_dry_run  # noqa: E402

import importlib.util

_scan_path = SKILL_DIR / "scripts" / "scan_local_gpu_deps.py"
_spec = importlib.util.spec_from_file_location("scan_local_gpu_deps", _scan_path)
assert _spec and _spec.loader
_scan = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_scan)
INSTALLER_TOOLS = _scan.INSTALLER_TOOLS
_stack_pip_args = _scan._stack_pip_args


def verify_tool(tool: str, pins: dict[str, Any]) -> dict[str, str]:
    _stack, specs, index, extra = _stack_pip_args(tool, pins)
    if not specs:
        return {"status": "skipped", "detail": "no stack specs"}
    resolve = pip_dry_run(specs, index_url=index, extra_index_url=extra)
    if not resolve.ok:
        return {"status": "failed", "detail": resolve.error or "pip dry-run failed"}
    return {
        "status": "ok",
        "direct_specs": str(len(specs)),
        "resolved_packages": str(len(resolve.package_list)),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pins", type=Path, default=PIN_PATH)
    parser.add_argument("--tool", action="append", dest="tools")
    args = parser.parse_args()
    pins = json.loads(args.pins.read_text(encoding="utf-8"))
    tools = args.tools or [t for t in INSTALLER_TOOLS if t != "ace_step"]
    results = {tool: verify_tool(tool, pins) for tool in tools}
    print(json.dumps(results, indent=2))
    return 0 if all(r.get("status") == "ok" for r in results.values()) else 1


if __name__ == "__main__":
    sys.exit(main())