"""Hugging Face auth for installer downloads without relocating or copying user tokens."""

from __future__ import annotations

import os
from pathlib import Path

# Exact names plus suffix matches. Inference / editor children must not inherit these.
_HF_AUTH_KEYS = frozenset(
    {
        "HF_TOKEN",
        "HF_TOKEN_PATH",
        "HUGGING_FACE_HUB_TOKEN",
        "HUGGINGFACE_HUB_TOKEN",
        "HUGGINGFACE_TOKEN",
    }
)
_SECRET_ENV_EXACT = _HF_AUTH_KEYS | frozenset(
    {
        "GITHUB_TOKEN",
        "GH_TOKEN",
        "GH_ENTERPRISE_TOKEN",
        "AWS_ACCESS_KEY_ID",
        "AWS_SECRET_ACCESS_KEY",
        "AWS_SESSION_TOKEN",
        "BUTLER_API_KEY",
        "FAL_KEY",
        "DOCKER_AUTH_CONFIG",
    }
)
_SECRET_ENV_SUFFIXES = (
    "_API_KEY",
    "_TOKEN",
    "_SECRET",
    "_SECRET_KEY",
    "_PASSWORD",
    "_PASSWD",
    "_ACCESS_KEY",
    "_PRIVATE_KEY",
    "_CREDENTIAL",
    "_CREDENTIALS",
    "_PAT",
)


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


def is_secret_env_key(name: str) -> bool:
    upper = name.upper()
    if upper in _SECRET_ENV_EXACT:
        return True
    return upper.endswith(_SECRET_ENV_SUFFIXES)


def strip_secret_env(env: dict[str, str], *, keep_hf_auth: bool = False) -> dict[str, str]:
    """Drop credential-like keys so child processes cannot read host tokens."""
    out = dict(env)
    for key in list(out):
        if not is_secret_env_key(key):
            continue
        if keep_hf_auth and key.upper() in _HF_AUTH_KEYS:
            continue
        out.pop(key, None)
    return out


def _apply_hf_home(env: dict[str, str]) -> None:
    root = env.get("OGS_LOCAL_GPU_ROOT")
    if not root:
        return
    managed_hf_home = str(Path(root).expanduser().resolve() / "models" / "hf_home")
    env.setdefault("HF_HOME", managed_hf_home)
    env.setdefault("HUGGINGFACE_HUB_CACHE", env["HF_HOME"])


def augment_hf_env(base: dict[str, str] | None = None) -> dict[str, str]:
    """Download env: HF_HOME + hub auth only. Unrelated API keys are stripped."""
    env = dict(os.environ) if base is None else dict(base)
    _apply_hf_home(env)
    if not env.get("HF_TOKEN"):
        token_path = resolve_hf_token_path()
        if token_path is not None:
            env.setdefault("HF_TOKEN_PATH", str(token_path))
    return strip_secret_env(env, keep_hf_auth=True)


def inference_env(
    base: dict[str, str] | None = None,
    *,
    install_root: Path | str | None = None,
) -> dict[str, str]:
    """Local generation / editor env: cache paths only, no hub tokens or API keys."""
    env = dict(os.environ) if base is None else dict(base)
    if install_root is not None:
        env.setdefault("OGS_LOCAL_GPU_ROOT", str(install_root))
    _apply_hf_home(env)
    return strip_secret_env(env, keep_hf_auth=False)
