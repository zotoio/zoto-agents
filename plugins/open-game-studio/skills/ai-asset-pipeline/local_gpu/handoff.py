"""Validate design→production handoff and compile a batch manifest."""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .presets import resolve_budgets


REQUIRED_PHASE = "production_handoff"


def _check_required(obj: dict[str, Any], keys: list[str], label: str) -> list[str]:
    return [f"{label}_missing:{k}" for k in keys if k not in obj]


def validate_handoff(data: dict[str, Any], project_root: Path) -> list[str]:
    issues: list[str] = []
    if data.get("version") != 1:
        issues.append("version_must_be_1")
    if data.get("phase") != REQUIRED_PHASE:
        issues.append(f"phase_must_be_{REQUIRED_PHASE}")
    issues.extend(_check_required(data, ["approved_design", "quality", "asset_requests"], "handoff"))

    design = data.get("approved_design") or {}
    issues.extend(_check_required(design, ["brief_path", "approved_at"], "approved_design"))
    brief = project_root / design.get("brief_path", "")
    if design.get("brief_path") and not brief.is_file():
        issues.append("brief_not_found")

    quality = data.get("quality") or {}
    issues.extend(_check_required(quality, ["preset", "platforms"], "quality"))
    if quality.get("preset") not in {"prototype", "standard", "uhd_production"}:
        issues.append("invalid_preset")

    for req in data.get("asset_requests") or []:
        if not req.get("id") or not req.get("kind"):
            issues.append("asset_request_incomplete")
    return issues


def compile_batch_manifest(
    handoff: dict[str, Any],
    project_root: Path,
    skill_dir: Path,
) -> dict[str, Any]:
    quality = handoff["quality"]
    seed = int(quality.get("seed", 42))
    preset = quality["preset"]
    platforms = quality["platforms"]
    budgets = resolve_budgets(skill_dir, preset_name=preset, platforms=platforms)

    out_dir = handoff.get("output_dir") or f".ogs-cache/production/{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}"
    items = []
    for req in handoff["asset_requests"]:
        item = {
            "id": req["id"],
            "kind": req["kind"],
        }
        for key in ("existing", "prompts", "style_ref", "scale_meters", "stages"):
            if key in req:
                item[key] = req[key]
        items.append(item)

    studio = dict(handoff.get("studio") or {})
    if os.environ.get("OGS_STUDIO_PROFILE", "").lower() == "zoto" or os.environ.get("HOSTNAME", "").startswith("zoto"):
        studio.setdefault("visible_blender", True)

    return {
        "version": 1,
        "seed": seed,
        "output_dir": out_dir,
        "cache_dir": ".ogs-cache/local-gpu",
        "studio": studio,
        "quality_preset": preset,
        "platforms": platforms,
        "handoff": {
            "brief_path": handoff["approved_design"]["brief_path"],
            "approved_at": handoff["approved_design"]["approved_at"],
        },
        "preferences": {
            "prefer_existing_assets": True,
            "prefer_procedural": True,
            "prefer_mesh2motion_cc0_motion": preset != "uhd_production",
            "image_to_3d_backend": "trellis2",
        },
        "budgets": budgets,
        "items": items,
    }


def handoff_from_path(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))