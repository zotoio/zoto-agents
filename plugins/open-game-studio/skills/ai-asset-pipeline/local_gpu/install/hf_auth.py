"""Hugging Face auth for installer downloads without relocating or copying user tokens."""

from __future__ import annotations

import os
from pathlib import Path


def default_hf_token_paths() -> tuple[Path, ...]:
    """Standard token file locations (huggingface-cli login). Never read file contents here."""
    home = Path.home()
    return (
        home / ".cache" / "huggingface" / "token",
        home / ".huggingface" / "token",
    )


def resolve_hf_token_path() -> Path | None:
    """Return an existing token file path, or None if the user has not logged in."""
    explicit = os.environ.get("HF_TOKEN_PATH")
    if explicit:
        p = Path(explicit).expanduser()
        return p if p.is_file() else None
    for candidate in default_hf_token_paths():
        if candidate.is_file():
            return candidate
    return None


def augment_hf_env(base: dict[str, str] | None = None) -> dict[str, str]:
    """Merge HF_HOME (when OGS_LOCAL_GPU_ROOT is set) and HF_TOKEN_PATH for hub subprocesses."""
    env = dict(os.environ) if base is None else dict(base)
    root = env.get("OGS_LOCAL_GPU_ROOT")
    if root:
        managed_hf_home = str(Path(root).expanduser().resolve() / "models" / "hf_home")
        env.setdefault("HF_HOME", managed_hf_home)
        env.setdefault("HUGGINGFACE_HUB_CACHE", env["HF_HOME"])
    if not env.get("HF_TOKEN"):
        token_path = resolve_hf_token_path()
        if token_path is not None:
            env.setdefault("HF_TOKEN_PATH", str(token_path))
    return env