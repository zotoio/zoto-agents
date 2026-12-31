#!/usr/bin/env python3
"""Append a theme id to registry.json if it is not already listed."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

THEMES_DIR = Path(__file__).resolve().parents[1]
if str(THEMES_DIR) not in sys.path:
    sys.path.insert(0, str(THEMES_DIR))
from theme_roots import writable_themes_dir  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("theme_id", help="kebab-case pack id")
    parser.add_argument(
        "--themes-dir",
        type=Path,
        default=None,
        help="Theme pack root (default: toolkit themes, or workspace prompt-suites/themes)",
    )
    args = parser.parse_args()
    themes_dir = (args.themes_dir or writable_themes_dir()).resolve()
    registry_path = themes_dir / "registry.json"
    themes_dir.mkdir(parents=True, exist_ok=True)
    if not registry_path.is_file():
        registry_path.write_text(
            json.dumps({"default": None, "themes": []}, indent=2) + "\n",
            encoding="utf-8",
        )
    theme_id = args.theme_id.strip()
    if not theme_id:
        print("theme_id is empty", file=sys.stderr)
        return 2
    if not re.fullmatch(r"[a-z][a-z0-9-]*", theme_id):
        print("theme_id must match ^[a-z][a-z0-9-]*$", file=sys.stderr)
        return 2

    registry = json.loads(registry_path.read_text(encoding="utf-8"))
    themes = list(registry.get("themes") or [])
    if theme_id in themes:
        print(f"already registered: {theme_id}")
        return 0
    themes.append(theme_id)
    registry["themes"] = themes
    if not registry.get("default"):
        registry["default"] = themes[0]
    registry_path.write_text(f"{json.dumps(registry, indent=2)}\n", encoding="utf-8")
    print(f"registered: {theme_id}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
