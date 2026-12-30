#!/usr/bin/env python3
"""Print registered theme packs as id<TAB>label<TAB>default|."""

from __future__ import annotations

import json
import sys
from pathlib import Path

THEMES_DIR = Path(__file__).resolve().parents[1]


def main() -> int:
    registry_path = THEMES_DIR / "registry.json"
    registry = json.loads(registry_path.read_text(encoding="utf-8"))
    default = registry.get("default") or "classifier-safety"
    for theme_id in registry.get("themes") or []:
        pack_path = THEMES_DIR / theme_id / "pack.json"
        label = theme_id
        if pack_path.is_file():
            pack = json.loads(pack_path.read_text(encoding="utf-8"))
            label = pack.get("label") or theme_id
        flag = "default" if theme_id == default else ""
        sys.stdout.write(f"{theme_id}\t{label}\t{flag}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
