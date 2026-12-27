from __future__ import annotations

import os
from pathlib import Path


DEFAULT_INSTALL_ROOT = Path("~/.local/share/ogs-local-gpu").expanduser()


def default_install_root() -> Path:
    return DEFAULT_INSTALL_ROOT.resolve()


def install_root() -> Path:
    """Shared GPU toolchain location (MCP + manual installer default to ~/.local/share/ogs-local-gpu)."""
    raw = os.environ.get("OGS_LOCAL_GPU_ROOT")
    if raw:
        return Path(os.path.expanduser(raw)).resolve()
    return default_install_root()


def src_dir(tool: str) -> Path:
    return install_root() / "src" / tool


def comfyui_dir() -> Path:
    return src_dir("comfyui")


def comfyui_output_dir() -> Path:
    return comfyui_dir() / "output"


def comfyui_input_dir() -> Path:
    return comfyui_dir() / "input"


def venv_python(tool: str) -> Path:
    return install_root() / "venvs" / tool / "bin" / "python"


def models_dir() -> Path:
    return install_root() / "models"


def model_tree(*parts: str) -> Path:
    return models_dir().joinpath(*parts)


def extensions_dir() -> Path:
    return install_root() / "extensions"


def hf_home() -> Path:
    return models_dir() / "hf_home"


def local_trellis2_model() -> Path | None:
    p = model_tree("trellis2", "TRELLIS.2-4B")
    return p if p.is_dir() else None


def local_qwen3_tts_model() -> Path | None:
    p = model_tree("qwen3_tts", "Qwen3-TTS-12Hz-0.6B-CustomVoice")
    return p if p.is_dir() else None


def local_stable_audio_sfx_dir() -> Path | None:
    p = model_tree("stable_audio_3", "small-sfx")
    if p.is_dir() and (p / "model_config.json").is_file() and (p / "model.safetensors").is_file():
        return p
    return None


def local_kimodo_checkpoint_dir() -> Path:
    return model_tree("kimodo")


def comfy_models_dir(kind: str) -> Path:
    """kind: diffusion_models | text_encoders | vae | checkpoints | loras"""
    return comfyui_dir() / "models" / kind