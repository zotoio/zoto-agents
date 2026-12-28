from __future__ import annotations

import json
from pathlib import Path
from typing import Any


def constraints_path(skill_dir: Path | None = None) -> Path:
    base = skill_dir or Path(__file__).resolve().parents[2]
    return base / "references" / "local-gpu-install-constraints.json"


def load_constraints(skill_dir: Path | None = None) -> dict[str, Any]:
    return json.loads(constraints_path(skill_dir).read_text(encoding="utf-8"))


def merged_pins(tool: str, data: dict[str, Any] | None = None) -> dict[str, str]:
    """PyPI package -> pinned version for ``tool`` (normalized keys)."""
    data = data or load_constraints()
    out: dict[str, str] = {}
    for name, ver in (data.get("global_pins") or {}).items():
        out[_norm(name)] = str(ver)
    for name, ver in ((data.get("per_tool") or {}).get(tool) or {}).items():
        out[_norm(name)] = str(ver)
    return out


def _norm(name: str) -> str:
    return name.lower().replace("_", "-")


def effective_install_specs(pins: dict[str, Any], tool: str) -> list[tuple[str, str, str]]:
    """(package, version, origin) rows the installer enforces for OSV scanning."""
    rows: list[tuple[str, str, str]] = []
    stack = pins.get(f"{tool}_python_stack") or {}
    for key in ("torch", "torchvision", "torchaudio"):
        ver = stack.get(key)
        if ver:
            rows.append((_norm(key), str(ver), f"installer_stack:{tool}"))
    if stack.get("transformers"):
        rows.append((_norm("transformers"), str(stack["transformers"]), f"installer_stack:{tool}"))
    policy = stack.get("flash_attn_policy", "try")
    if policy != "skip" and stack.get("flash_attn"):
        rows.append((_norm("flash-attn"), str(stack["flash_attn"]), f"installer_stack:{tool}"))
    for name, ver in merged_pins(tool).items():
        rows.append((name, ver, f"installer_constraints:{tool}"))
    hf = pins.get("hf_client") or {}
    if hf.get("huggingface_hub"):
        rows.append((_norm("huggingface-hub"), str(hf["huggingface_hub"]), "installer:bootstrap"))
    for name, ver in merged_pins("comfyui").items():
        if name == "setuptools":
            rows.append((name, ver, "installer:bootstrap"))
    return rows