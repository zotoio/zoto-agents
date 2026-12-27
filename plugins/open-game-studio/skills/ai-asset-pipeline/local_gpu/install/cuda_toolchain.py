"""CUDA extension host compiler selection and C++ standard flags (zoto: gcc 15 + CUDA 12.4)."""

from __future__ import annotations

import re
import shutil
import subprocess
from typing import Any


def _gcc_major(gcc_path: str) -> int | None:
    try:
        out = subprocess.check_output([gcc_path, "-dumpversion"], text=True, stderr=subprocess.DEVNULL).strip()
    except (subprocess.CalledProcessError, FileNotFoundError):
        return None
    m = re.match(r"(\d+)", out)
    return int(m.group(1)) if m else None


def select_cuda_host_compiler(*, max_gcc_major: int = 13) -> tuple[str, str] | None:
    """Prefer gcc/g++ <= ``max_gcc_major`` when the default compiler is too new for the host CUDA toolkit."""
    default_cc = shutil.which("gcc")
    if default_cc:
        major = _gcc_major(default_cc)
        if major is not None and major <= max_gcc_major:
            default_cxx = shutil.which("g++") or default_cc.replace("gcc", "g++", 1)
            if shutil.which(default_cxx) or default_cxx != default_cc:
                return None
    for ver in range(max_gcc_major, 10, -1):
        cc = shutil.which(f"gcc-{ver}")
        cxx = shutil.which(f"g++-{ver}")
        if cc and cxx:
            return cc, cxx
    return None


def cpp_standard_for_torch(torch_pin: str) -> int:
    base = str(torch_pin).split("+", 1)[0]
    parts = base.split(".")
    if len(parts) < 2:
        return 17
    major, minor = int(parts[0]), int(parts[1])
    return 20 if (major, minor) >= (2, 14) else 17


def augment_cuda_build_env(base: dict[str, str], stack: dict[str, Any]) -> dict[str, str]:
    """Return a copy of ``base`` with CC/CXX/C++ standard flags for PyTorch CUDA extensions."""
    env = dict(base)
    torch_pin = str(stack.get("torch") or "")
    std = cpp_standard_for_torch(torch_pin)
    cxxflags = f"-std=c++{std}"
    if env.get("CXXFLAGS"):
        cxxflags = f"{cxxflags} {env['CXXFLAGS']}"
    env["CXXFLAGS"] = cxxflags.strip()
    env["CMAKE_CXX_STANDARD"] = str(std)
    chosen = select_cuda_host_compiler()
    if chosen:
        env["CC"], env["CXX"] = chosen
        env["CUDAHOSTCXX"] = chosen[1]
    return env