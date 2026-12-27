"""Single source for installer → on-disk layout → runtime lookups (tested for consistency)."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .upstream.paths import comfy_models_dir, comfyui_dir, install_root, model_tree


def load_pins(skill_dir: Path) -> dict[str, Any]:
    return json.loads((skill_dir / "references" / "upstream-pins.json").read_text(encoding="utf-8"))


def comfy_asset_path(asset: dict[str, Any]) -> Path:
    folder = asset["comfy_folder"]
    name = asset["local_name"]
    return comfy_models_dir(folder) / name


def expected_comfy_assets(pins: dict[str, Any], pack: str) -> list[Path]:
    spec = (pins.get("models") or {}).get(pack) or {}
    return [comfy_asset_path(a) for a in spec.get("assets") or []]


def expected_model_dir(pins: dict[str, Any], key: str) -> Path:
    spec = (pins.get("models") or {}).get(key) or {}
    sub = spec.get("local_subdir")
    if not sub:
        raise KeyError(key)
    return model_tree(*sub.split("/"))


def trellis2_companion_runtime_path(pins: dict[str, Any], hf_path: str) -> Path:
    """Where Trellis2ImageTo3DPipeline resolves companion weights under a local model dir.

    pipeline.json entries look like ``microsoft/TRELLIS-image-large/ckpts/ss_dec_...``.
    ``from_pretrained`` first probes ``<model_dir>/<that path>.{json,safetensors}``.
    """
    local = expected_model_dir(pins, "trellis2")
    companion = (pins.get("models") or {}).get("trellis2", {}).get("companion") or {}
    prefix = companion.get("runtime_prefix") or companion.get("hf_repo") or ""
    if not prefix:
        return local / hf_path
    return local.joinpath(*prefix.split("/")) / hf_path


def trellis2_companion_legacy_path(pins: dict[str, Any], hf_path: str) -> Path:
    """Pre-fix installer location (``<model_dir>/ckpts/...``) kept for migration without deletion."""
    return expected_model_dir(pins, "trellis2") / hf_path


def configured_hf_file_downloads(pins: dict[str, Any]) -> list[dict[str, str]]:
    """Every hf_hub_download path the installer uses (for revision existence checks)."""
    rows: list[dict[str, str]] = []
    for pack in ("z_image_turbo", "flux2_klein"):
        spec = (pins.get("models") or {}).get(pack) or {}
        for asset in spec.get("assets") or []:
            rows.append(
                {
                    "hf_repo": spec["hf_repo"],
                    "revision": spec["revision"],
                    "hf_path": asset["hf_path"],
                }
            )
    tspec = (pins.get("models") or {}).get("trellis2") or {}
    companion = tspec.get("companion") or {}
    for rel in companion.get("hf_paths") or []:
        rows.append(
            {
                "hf_repo": companion["hf_repo"],
                "revision": companion["revision"],
                "hf_path": rel,
            }
        )
    for key, probe in (
        ("stable_audio_3_sfx", "model_config.json"),
        ("kimodo", "config.yaml"),
        ("qwen3_tts", "config.json"),
        ("skintokens_weights", "README.md"),
    ):
        spec = (pins.get("models") or {}).get(key) or {}
        if spec.get("hf_repo") and spec.get("revision"):
            rows.append(
                {
                    "hf_repo": spec["hf_repo"],
                    "revision": spec["revision"],
                    "hf_path": probe,
                }
            )
    for g in tspec.get("gated_runtime") or []:
        rows.append(
            {
                "hf_repo": g["hf_repo"],
                "revision": g["revision"],
                "hf_path": g.get("probe_file", "config.json"),
            }
        )
    return rows


def runtime_lookup_paths(pins: dict[str, Any]) -> dict[str, Path]:
    """Paths the GPU pipeline reads at runtime."""
    root = install_root()
    return {
        "install_root": root,
        "comfyui_main": comfyui_dir() / "main.py",
        "comfyui_output": comfyui_dir() / "output",
        "trellis2_weights": expected_model_dir(pins, "trellis2"),
        "qwen3_tts": expected_model_dir(pins, "qwen3_tts"),
        "stable_audio_sfx": model_tree("stable_audio_3", "small-sfx"),
        "kimodo_checkpoints": model_tree("kimodo"),
    }