from __future__ import annotations

import json
from pathlib import Path
from typing import Any


def load_quality_presets(skill_dir: Path) -> dict[str, Any]:
    path = skill_dir / "references/quality-presets.json"
    return json.loads(path.read_text(encoding="utf-8"))


def resolve_budgets(
    skill_dir: Path,
  *,
    preset_name: str,
    platforms: list[str],
    overrides: dict[str, Any] | None = None,
) -> dict[str, Any]:
    cfg = load_quality_presets(skill_dir)
    base = dict(cfg["presets"][preset_name])
    caps = cfg["platform_caps"]
    char_tris = base.get("character_max_tris")
    tex_px = base.get("texture_max_px")
    for plat in platforms:
        cap = caps.get(plat) or {}
        ct = cap.get("character_max_tris")
        tp = cap.get("texture_max_px")
        if ct is not None:
            char_tris = min(char_tris, ct) if char_tris is not None else ct
        if tp is not None:
            tex_px = min(tex_px, tp) if tex_px is not None else tp
    if preset_name == "uhd_production" and "desktop_uhd" in platforms:
        char_tris = cfg["presets"]["uhd_production"]["character_max_tris"]
        tex_px = cfg["presets"]["uhd_production"]["texture_max_px"]
    out = {
        "character_max_tris": char_tris or 30000,
        "prop_max_tris": base.get("prop_max_tris", 12000),
        "texture_max_px": tex_px or 1024,
        "target_lufs": -14,
        "generate_lods": base.get("generate_lods", False),
        "lod_ratios": base.get("lod_ratios", [1.0]),
        "postprocess_level": base.get("postprocess", "normal"),
        "quality_preset": preset_name,
        "platforms": platforms,
    }
    if overrides:
        out.update({k: v for k, v in overrides.items() if v is not None})
    return out