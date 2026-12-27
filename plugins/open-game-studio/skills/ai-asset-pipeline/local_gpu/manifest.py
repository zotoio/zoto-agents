from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

SAFE_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,62}$")

DEFAULT_STAGES_BY_KIND: dict[str, list[str]] = {
    "character": [
        "concept_art",
        "image_to_3d",
        "rig",
        "motion",
        "voice",
        "postprocess",
    ],
    "prop": ["concept_art", "image_to_3d", "postprocess"],
    "texture": ["concept_art", "texture_refine", "postprocess"],
    "concept": ["concept_art"],
    "voice": ["voice"],
    "sfx": ["sfx"],
    "music": ["music"],
}


def load_manifest(path: Path, project_root: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("version") != 1:
        raise ValueError("manifest version must be 1")
    out_dir = (project_root / data["output_dir"]).resolve()
    project_root_res = project_root.resolve()
    if not str(out_dir).startswith(str(project_root_res)):
        raise ValueError("output_dir must stay inside project root")
    data["_output_dir"] = out_dir
    cache_rel = data.get("cache_dir") or ".ogs-cache/local-gpu"
    cache_dir = (project_root / cache_rel).resolve()
    if not str(cache_dir).startswith(str(project_root_res)):
        raise ValueError("cache_dir must stay inside project root")
    data["_cache_dir"] = cache_dir
    for item in data["items"]:
        if not SAFE_ID.match(item["id"]):
            raise ValueError(f"unsafe item id: {item['id']!r}")
        item["_stages"] = item.get("stages") or DEFAULT_STAGES_BY_KIND[item["kind"]]
    return data


def resolve_existing(project_root: Path, item: dict[str, Any]) -> dict[str, Path]:
    found: dict[str, Path] = {}
    existing = item.get("existing") or {}
    for key, rel in existing.items():
        p = (project_root / rel).resolve()
        if p.is_file():
            found[key] = p
    return found