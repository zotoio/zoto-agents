"""MCP-side policy (in addition to parent-agent hooks)."""

from __future__ import annotations

import re
from pathlib import Path

from local_gpu.paths import path_is_inside_root

SAFE_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,62}$")


def assert_project_path(project_root: Path, user_path: str) -> Path:
    root = project_root.resolve()
    target = (root / user_path).resolve() if not Path(user_path).is_absolute() else Path(user_path).resolve()
    if not path_is_inside_root(target, root):
        raise PermissionError("path_outside_project_root")
    return target


def assert_handoff_approved(handoff: dict) -> None:
    phase = handoff.get("phase")
    if phase != "production_handoff":
        raise PermissionError(f"invalid_handoff_phase:{phase}")
    design = handoff.get("approved_design") or {}
    if not design.get("approved_at") or not design.get("brief_path"):
        raise PermissionError("handoff_not_approved")


def block_live_publish(cmd: str) -> None:
    if "butler push" in cmd and "--dry-run" not in cmd:
        raise PermissionError("live_publish_blocked")