"""Patch vendored CUDA extension trees before ``pip install --no-build-isolation``."""

from __future__ import annotations

import re
from pathlib import Path

from .cuda_toolchain import cpp_standard_for_torch


def patch_extension_tree_for_torch(dest: Path, torch_pin: str) -> None:
    """Raise extension C++ standard when upstream hardcodes C++17 but torch needs C++20."""
    want = cpp_standard_for_torch(torch_pin)
    if want < 20:
        return
    for setup in dest.rglob("setup.py"):
        _patch_setup_py(setup, want)
    for pyproject in dest.rglob("pyproject.toml"):
        _patch_pyproject_toml(pyproject, want)


def _patch_setup_py(path: Path, std: int) -> None:
    text = path.read_text(encoding="utf-8")
    orig = text
    text = re.sub(r"-std=c\+\+17\b", f"-std=c++{std}", text)
    text = re.sub(r"/std:c\+\+17\b", f"/std:c++{std}", text)
    text = re.sub(r"cxx_std\s*=\s*17\b", f"cxx_std={std}", text)
    text = re.sub(r"CMAKE_CXX_STANDARD\s*=\s*17\b", f"CMAKE_CXX_STANDARD={std}", text)
    if text != orig:
        path.write_text(text, encoding="utf-8")


def _patch_pyproject_toml(path: Path, std: int) -> None:
    text = path.read_text(encoding="utf-8")
    orig = text
    text = re.sub(r'cpp-standard\s*=\s*"17"', f'cpp-standard = "{std}"', text)
    text = re.sub(r"CMAKE_CXX_STANDARD\s*=\s*17\b", f"CMAKE_CXX_STANDARD={std}", text)
    if text != orig:
        path.write_text(text, encoding="utf-8")