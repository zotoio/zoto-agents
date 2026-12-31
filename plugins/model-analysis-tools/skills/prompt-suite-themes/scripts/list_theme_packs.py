#!/usr/bin/env python3
"""Print registered theme packs as id<TAB>label<TAB>default|."""

from __future__ import annotations

import json
import sys
from pathlib import Path

THEMES_DIR = Path(__file__).resolve().parents[1]
if str(THEMES_DIR) not in sys.path:
    sys.path.insert(0, str(THEMES_DIR))
from theme_roots import (  # noqa: E402
    theme_search_dirs,
    toolkit_themes_dir,
    workspace_themes_dir,
)


def _ids_for(root: Path) -> tuple[list[str], str | None]:
    registry_path = root / "registry.json"
    default = None
    if registry_path.is_file():
        registry = json.loads(registry_path.read_text(encoding="utf-8"))
        default = registry.get("default")
        themes = list(registry.get("themes") or [])
        if themes:
            return themes, default
    ids = sorted(
        path.name for path in root.iterdir() if path.is_dir() and (path / "pack.json").is_file()
    )
    return ids, default


def main() -> int:
    toolkit = toolkit_themes_dir()
    _toolkit_ids, toolkit_default = _ids_for(toolkit)
    default = toolkit_default or "classifier-safety"
    workspace_themes = workspace_themes_dir()
    if workspace_themes.resolve() != toolkit.resolve() and workspace_themes.is_dir():
        _, workspace_default = _ids_for(workspace_themes)
        if workspace_default:
            default = workspace_default
    seen: set[str] = set()
    for root in theme_search_dirs():
        ids, _root_default = _ids_for(root)
        for theme_id in ids:
            if theme_id in seen:
                continue
            seen.add(theme_id)
            pack_path = root / theme_id / "pack.json"
            label = theme_id
            if pack_path.is_file():
                pack = json.loads(pack_path.read_text(encoding="utf-8"))
                label = pack.get("label") or theme_id
            flag = "default" if theme_id == default else ""
            sys.stdout.write(f"{theme_id}\t{label}\t{flag}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
