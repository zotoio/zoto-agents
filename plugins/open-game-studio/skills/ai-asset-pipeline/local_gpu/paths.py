"""Project-root path confinement (component-aware, not string prefixes)."""

from __future__ import annotations

from pathlib import Path


def path_is_inside_root(target: Path, root: Path) -> bool:
    root_res = root.resolve()
    target_res = target.resolve()
    try:
        target_res.relative_to(root_res)
        return True
    except ValueError:
        return False


def require_inside_root(target: Path, root: Path, *, label: str = "path") -> None:
    if not path_is_inside_root(target, root):
        raise ValueError(f"{label} must stay inside project root")