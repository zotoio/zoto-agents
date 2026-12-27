"""Reproducible source/metadata patches so tools run on D20 OSV-clean stacks (fix forward)."""

from __future__ import annotations

import re
from pathlib import Path

_D20_TRANSFORMERS_PIN = "5.27.1"


def patch_qwen3_tts_repo(dest: Path) -> None:
    """Qwen3-TTS 0.1.1 targets transformers 4.x decorators; D20 pins transformers 5.27.1."""
    model_py = dest / "qwen_tts" / "core" / "tokenizer_12hz" / "modeling_qwen3_tts_tokenizer_v2.py"
    if model_py.is_file():
        text = model_py.read_text(encoding="utf-8")
        patched = text.replace("@check_model_inputs()", "@check_model_inputs")
        if patched != text:
            model_py.write_text(patched, encoding="utf-8")

    pyproject = dest / "pyproject.toml"
    if pyproject.is_file():
        text = pyproject.read_text(encoding="utf-8")
        text = re.sub(
            r"transformers==4\.57\.3",
            f"transformers>={_D20_TRANSFORMERS_PIN}",
            text,
        )
        pyproject.write_text(text, encoding="utf-8")


def patch_kimodo_repo(dest: Path) -> None:
    """Kimodo metadata pins transformers 5.1.0 (OSV); D20 finalize installs 5.27.1."""
    pyproject = dest / "pyproject.toml"
    if not pyproject.is_file():
        return
    text = pyproject.read_text(encoding="utf-8")
    text = re.sub(
        r"transformers==5\.1\.0",
        f"transformers>={_D20_TRANSFORMERS_PIN}",
        text,
    )
    pyproject.write_text(text, encoding="utf-8")


def patch_stable_audio3_repo(dest: Path) -> None:
    """Stable Audio 3 pyproject pins torch 2.7.1 (OSV); D20 installs torch 2.14.1+cu126 from stack."""
    pyproject = dest / "pyproject.toml"
    if not pyproject.is_file():
        return
    text = pyproject.read_text(encoding="utf-8")
    text = re.sub(r'"torch==2\.7\.1"', '"torch>=2.14.1"', text)
    text = re.sub(r'"torchaudio==2\.7\.1"', '"torchaudio>=2.11.0"', text)
    pyproject.write_text(text, encoding="utf-8")