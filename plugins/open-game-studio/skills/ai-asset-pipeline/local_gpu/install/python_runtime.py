from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path


def venv_bin_dir(python_path: Path | str) -> Path:
    """Absolute ``…/bin`` for a venv interpreter **without** following symlinks.

    uv-managed venvs often symlink ``bin/python`` to a shared cpython under
    ``~/.local/share/uv/python/…``. ``Path.resolve()`` would put that uv directory
    on ``PATH``, hiding pip-installed console scripts (``cmake``, ``ninja``, …)
    that live next to the venv's ``python`` link.
    """
    return Path(python_path).expanduser().absolute().parent


def resolve_python(version: str, install_root: Path) -> str:
    """Return a Python interpreter for the given X.Y version (no silent fallback to wrong runtime)."""
    ver = version.strip()
    candidates = [f"python{ver}"]
    if "." in ver:
        candidates.append(f"python{ver.replace('.', '')}")

    for name in candidates:
        path = shutil.which(name)
        if path and _matches_minor(path, ver):
            return path

    uv = shutil.which("uv")
    if uv:
        try:
            subprocess.run([uv, "python", "install", ver], check=True, capture_output=True)
        except subprocess.CalledProcessError:
            pass
        found = subprocess.check_output([uv, "python", "find", ver], text=True).strip()
        if found and Path(found).is_file():
            return found

    raise RuntimeError(
        f"Python {ver} is required for this toolchain. Install python{ver} on PATH, or install https://github.com/astral-sh/uv and re-run setup."
    )


def _matches_minor(py_bin: str, want: str) -> bool:
    try:
        out = subprocess.check_output(
            [py_bin, "-c", "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"],
            text=True,
        ).strip()
    except (subprocess.CalledProcessError, FileNotFoundError):
        return False
    return out == want or out.startswith(want + ".")


def _python_xy(py_bin: str | Path) -> str:
    return subprocess.check_output(
        [str(py_bin), "-c", "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"],
        text=True,
    ).strip()


def create_venv(python_bin: str, venv_path: Path) -> Path:
    """Reuse an existing venv when its X.Y matches; never delete user environments."""
    py_out = venv_path / "bin" / "python"
    force = os.environ.get("OGS_INSTALL_FORCE") == "1"
    if venv_path.is_dir() and py_out.is_file():
        if _venv_python_matches(venv_path, python_bin):
            return py_out
        # Path comparison used to fail when the same X.Y came from uv vs system.
        # Match on major.minor so a healthy install can be resumed in place.
        try:
            have = _python_xy(py_out)
            want = _python_xy(python_bin)
        except subprocess.CalledProcessError as err:
            raise RuntimeError(f"Cannot inspect Python for existing venv at {venv_path}") from err
        if have == want:
            return py_out
        if force:
            # Never delete; reuse the existing interpreter and continue.
            return py_out
        raise RuntimeError(
            f"Existing venv at {venv_path} uses Python {have}, but this tool requires {want}. "
            "Set OGS_INSTALL_FORCE=1 to reuse the existing venv without deleting it "
            "(the installer never removes environments)."
        )
    venv_path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([python_bin, "-m", "venv", str(venv_path)], check=True)
    return py_out


def _venv_python_matches(venv: Path, want_bin: str) -> bool:
    """True when the venv's major.minor matches the requested interpreter."""
    try:
        return _python_xy(venv / "bin" / "python") == _python_xy(want_bin)
    except (subprocess.CalledProcessError, FileNotFoundError):
        return False
