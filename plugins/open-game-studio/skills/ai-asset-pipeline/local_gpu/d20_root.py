from __future__ import annotations

from pathlib import Path


def find_d20_root(start: Path | None = None) -> Path:
    p = (start or Path(__file__)).resolve()
    for parent in [p, *p.parents]:
        if (parent / "plugin.json").is_file() and (parent / "skills" / "ai-asset-pipeline").is_dir():
            return parent
    raise RuntimeError("Could not locate D20 plugin root (plugin.json)")


def skill_dir() -> Path:
    return find_d20_root() / "skills" / "ai-asset-pipeline"