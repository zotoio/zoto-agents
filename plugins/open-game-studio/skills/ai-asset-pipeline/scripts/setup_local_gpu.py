#!/usr/bin/env python3
"""Install pinned local-GPU toolchain + models (dry-run / diagnose capable)."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any

DEFAULT_TOOLS = [
    "comfyui",
    "trellis2",
    "skintokens",
    "kimodo",
    "qwen3_tts",
    "stable_audio_3",
]

SCRIPT_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPT_DIR.parent
sys.path.insert(0, str(SKILL_DIR))

from local_gpu.install import diagnose, install_tools, plan_steps  # noqa: E402
from local_gpu.upstream.paths import install_root  # noqa: E402


def load_pins() -> dict[str, Any]:
    return json.loads((SKILL_DIR / "references" / "upstream-pins.json").read_text(encoding="utf-8"))


def d20_root() -> Path:
    return SKILL_DIR.parents[1]


def main() -> int:
    parser = argparse.ArgumentParser(description="Open Game Studio local-GPU installer")
    parser.add_argument("--dry-run", action="store_true", help="Print install plan JSON only")
    parser.add_argument("--diagnose", action="store_true", help="Report install health under install_root")
    parser.add_argument("--install", nargs="*", default=DEFAULT_TOOLS)
    parser.add_argument("--with-hunyuan", action="store_true")
    args = parser.parse_args()

    pins = load_pins()
    root = install_root()
    os.environ.setdefault("OGS_D20_ROOT", str(d20_root()))
    os.environ.setdefault("OGS_LOCAL_GPU_ROOT", str(root))

    tools = list(args.install)
    if args.with_hunyuan:
        tools.append("hunyuan3d_21")

    if args.diagnose:
        report = diagnose(root, pins)
        print(json.dumps(report, indent=2))
        return 1 if not report.get("ok") else 0

    report: dict[str, Any] = {
        "install_root": str(root),
        "tools": tools,
        "steps": plan_steps(tools, pins, root),
        "hf_download": "huggingface_hub.snapshot_download / hf_hub_download (pinned in upstream-pins hf_client)",
    }
    if args.dry_run:
        print(json.dumps(report, indent=2))
        return 0

    result = install_tools(tools, pins, root)
    print(json.dumps(result, indent=2))
    return 0 if result.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())