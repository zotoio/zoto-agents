from __future__ import annotations

import json
import os
import shutil
import subprocess
import traceback
from pathlib import Path
from typing import Any

from ..model_catalog import (
    expected_comfy_assets,
    expected_model_dir,
    trellis2_companion_legacy_path,
    trellis2_companion_runtime_path,
)
from ..upstream.paths import comfy_models_dir, comfyui_dir, extensions_dir, install_root, model_tree
from .hf import (
    bootstrap_hf_venv,
    download_file,
    hf_cli,
    install_hub_file,
    model_access_report,
    snapshot_download,
)
from .python_runtime import create_venv, resolve_python, venv_bin_dir

TOOL_KEYS = (
    "comfyui",
    "trellis2",
    "skintokens",
    "kimodo",
    "qwen3_tts",
    "stable_audio_3",
    "hunyuan3d_21",
)

UTILS3D_COMMIT = "9a4eb15e4021b67b12c460c7057d642626897ec8"

# Build deps required before `--no-build-isolation` CUDA extension installs.
CUDA_BUILD_DEPS = ("ninja", "psutil", "packaging", "setuptools", "wheel")
# Pip packages that provide `cmake` / `ninja` CLIs in the venv (no sudo / system packages).
CMAKE_BUILD_TOOLS = ("cmake", "ninja")


def _run(cmd: list[str], *, cwd: Path | None = None, env: dict[str, str] | None = None) -> None:
    subprocess.run(cmd, check=True, cwd=str(cwd) if cwd else None, env=env)


def build_tmp_dir(root: Path) -> Path:
    """On-disk temp under the install root (same FS as pip cache; avoid /tmp tmpfs + EXDEV)."""
    d = Path(root) / ".build-tmp"
    d.mkdir(parents=True, exist_ok=True)
    return d


def install_env(
    py: Path,
    root: Path | None = None,
    *,
    extra_path_dirs: list[Path] | None = None,
) -> dict[str, str]:
    """Env for pip/builds: venv bin on PATH; TMPDIR on the install-root filesystem when known.

    ``extra_path_dirs`` are prepended (e.g. pip ``cmake`` package's native ``data/bin``) so
    subprocesses find real ELF tools before the Python console-script wrappers in ``venv/bin``.
    """
    env = os.environ.copy()
    # absolute() — not resolve() — so uv-symlinked bin/python still yields venvs/<tool>/bin.
    parts: list[str] = []
    for d in extra_path_dirs or []:
        parts.append(str(d))
    parts.append(str(venv_bin_dir(py)))
    env["PATH"] = os.pathsep.join(parts) + os.pathsep + env.get("PATH", "")
    if root is not None:
        tmp = str(build_tmp_dir(root))
        env["TMPDIR"] = tmp
        env["TEMP"] = tmp
        env["TMP"] = tmp
    return env


def pip_cmake_native_bin_dir(py: Path) -> Path | None:
    """Locate the standalone CMake ELF from the pip ``cmake`` package (``cmake/data/bin``).

    The ``venv/bin/cmake`` console script imports the ``cmake`` Python package and breaks under
    pip build isolation (sitecustomize strips site-packages). The native binary does not.
    """
    code = "from cmake import CMAKE_BIN_DIR; print(CMAKE_BIN_DIR)"
    try:
        out = subprocess.check_output([str(py), "-c", code], text=True).strip()
    except (subprocess.CalledProcessError, FileNotFoundError):
        return None
    if not out:
        return None
    bin_dir = Path(out)
    if (bin_dir / "cmake").is_file():
        return bin_dir
    return None


def _pip(py: Path, *args: str, root: Path | None = None, env: dict[str, str] | None = None) -> None:
    run_env = env if env is not None else install_env(py, root)
    _run([str(py), "-m", "pip", "install", "-U", "pip", "wheel"], env=run_env)
    if args:
        _run([str(py), "-m", "pip", "install", *args], env=run_env)


def _pip_no_isolation(
    py: Path, *args: str, root: Path | None = None, env: dict[str, str] | None = None
) -> None:
    """Install a local/CUDA extension the way TRELLIS.2 setup.sh does (needs torch in-env)."""
    run_env = env if env is not None else install_env(py, root)
    _run([str(py), "-m", "pip", "install", "-U", "pip", "wheel"], env=run_env)
    _run([str(py), "-m", "pip", "install", "--no-build-isolation", *args], env=run_env)


def _pip_git(
    py: Path,
    repo: str,
    commit: str,
    *,
    no_build_isolation: bool = False,
    root: Path | None = None,
) -> None:
    url = repo.rstrip("/").removesuffix(".git")
    spec = f"git+{url}@{commit}"
    if no_build_isolation:
        _pip_no_isolation(py, spec, root=root)
    else:
        _pip(py, spec, root=root)


def _ensure_cuda_build_deps(py: Path, root: Path | None = None) -> None:
    _pip(py, *CUDA_BUILD_DEPS, root=root)


def _ensure_cmake_tools(py: Path, root: Path) -> Path:
    """Install cmake+ninja via pip and return the native CMake ``data/bin`` directory (no sudo)."""
    _pip(py, *CMAKE_BUILD_TOOLS, root=root)
    native = pip_cmake_native_bin_dir(py)
    if native is None:
        raise RuntimeError(
            "pip cmake is installed but cmake/data/bin/cmake was not found; "
            "cannot put a build-isolation-safe CMake on PATH"
        )
    return native


def _torch_wheel_tags(py: Path, env: dict[str, str]) -> tuple[str, str, str] | None:
    """Return (torch_minor, cuda_tag, cp_tag) for Dao-AILab flash-attn release wheels."""
    code = """
import sys
import torch
tv = ".".join(torch.__version__.split(".")[:2])
cuda = torch.version.cuda or ""
cu = "cu" + cuda.replace(".", "") if cuda else ""
py = f"cp{sys.version_info.major}{sys.version_info.minor}"
print(tv, cu, py)
"""
    try:
        out = subprocess.check_output([str(py), "-c", code], env=env, text=True).strip()
    except (subprocess.CalledProcessError, FileNotFoundError):
        return None
    parts = out.split()
    if len(parts) != 3 or not parts[1].startswith("cu"):
        return None
    return parts[0], parts[1], parts[2]


def flash_attn_cuda_wheel_tags(cu_tag: str) -> list[str]:
    """Dao-AILab release wheels use ``cu12``; torch reports ``cu124`` for CUDA 12.4."""
    tags: list[str] = []
    if cu_tag and cu_tag not in tags:
        tags.append(cu_tag)
    suffix = cu_tag.removeprefix("cu")
    if suffix.isdigit() and len(suffix) >= 1:
        major_digits = suffix[:2] if len(suffix) >= 2 else suffix
        short = f"cu{major_digits}"
        if short not in tags:
            tags.append(short)
    return tags


def flash_attn_release_wheel_urls(
    version: str, torch_minor: str, cu_tag: str, cp_tag: str
) -> list[str]:
    base = f"https://github.com/Dao-AILab/flash-attention/releases/download/v{version}"
    urls: list[str] = []
    for cuda in flash_attn_cuda_wheel_tags(cu_tag):
        for abi in ("FALSE", "TRUE"):
            name = (
                f"flash_attn-{version}+{cuda}torch{torch_minor}cxx11abi{abi}-"
                f"{cp_tag}-{cp_tag}-linux_x86_64.whl"
            )
            urls.append(f"{base}/{name}")
    return urls


def _flash_attn_release_wheel_urls(version: str, py: Path, env: dict[str, str]) -> list[str]:
    tags = _torch_wheel_tags(py, env)
    if tags is None:
        return []
    torch_minor, cu_tag, cp_tag = tags
    return flash_attn_release_wheel_urls(version, torch_minor, cu_tag, cp_tag)


def install_flash_attn(py: Path, version: str, root: Path, *, required: bool) -> list[str]:
    """Prefer a prebuilt wheel; fall back to source build with TMPDIR on the install-root FS."""
    warnings: list[str] = []
    _ensure_cuda_build_deps(py, root)
    env = install_env(py, root)
    _run([str(py), "-m", "pip", "install", "-U", "pip", "wheel"], env=env)
    pin = f"flash-attn=={version}"
    # Fast path: PyPI only-binary, then official GitHub release wheels (common on RTX + torch 2.6).
    try:
        _run([str(py), "-m", "pip", "install", pin, "--only-binary=:all:"], env=env)
        return warnings
    except subprocess.CalledProcessError:
        pass
    for url in _flash_attn_release_wheel_urls(version, py, env):
        try:
            _run([str(py), "-m", "pip", "install", url], env=env)
            warnings.append(f"installed flash-attn from release wheel {url.rsplit('/', 1)[-1]}")
            return warnings
        except subprocess.CalledProcessError:
            continue
    warnings.append(
        f"no prebuilt {pin} wheel for this torch/CUDA/Python; "
        f"building from source under {build_tmp_dir(root)} (not /tmp)"
    )
    try:
        _run([str(py), "-m", "pip", "install", "--no-build-isolation", pin], env=env)
    except subprocess.CalledProcessError as err:
        msg = f"flash-attn=={version} install failed"
        if required:
            raise RuntimeError(f"SkinTokens requires flash-attn; {msg}") from err
        warnings.append(f"{msg} (optional on this host)")
    return warnings


def ensure_trellis2_package(py: Path, trellis_src: Path, root: Path) -> None:
    """Register ``import trellis2`` via a venv ``.pth`` (upstream repo has no packaging metadata)."""
    if not (trellis_src / "trellis2" / "__init__.py").is_file():
        return
    pkg_root = trellis_src.resolve()
    code = "import site; print(site.getsitepackages()[0])"
    try:
        site_dir = Path(
            subprocess.check_output([str(py), "-c", code], text=True, encoding="utf-8").strip()
        )
    except (subprocess.CalledProcessError, FileNotFoundError, IndexError):
        return
    pth = site_dir / "ogs_trellis2_path.pth"
    line = f"{pkg_root}\n"
    if pth.is_file() and pth.read_text(encoding="utf-8") == line:
        return
    pth.write_text(line, encoding="utf-8")


def checkout_repo(url: str, dest: Path, commit: str, *, recursive: bool = False) -> str:
    force = os.environ.get("OGS_INSTALL_FORCE") == "1"
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_dir() and (dest / ".git").is_dir():
        dirty = subprocess.check_output(["git", "-C", str(dest), "status", "--porcelain"], text=True).strip()
        if dirty and not force:
            raise RuntimeError(
                f"Refusing to modify dirty checkout at {dest} (commit local changes or set OGS_INSTALL_FORCE=1)"
            )
        head = subprocess.check_output(["git", "-C", str(dest), "rev-parse", "HEAD"], text=True).strip()
        if head == commit and not force:
            return head
        _run(["git", "-C", str(dest), "fetch", "origin", commit, "--depth", "1"])
        _run(["git", "-C", str(dest), "checkout", commit])
    else:
        if dest.exists():
            raise RuntimeError(f"Cannot clone into existing non-git path {dest}")
        args = ["git", "clone", "--filter=blob:none", "--no-checkout"]
        if recursive:
            args.append("--recursive")
        args.extend([url, str(dest)])
        _run(args)
        _run(["git", "-C", str(dest), "checkout", commit])
    if recursive:
        _run(["git", "-C", str(dest), "submodule", "update", "--init", "--recursive", "--depth", "1"])
    return subprocess.check_output(["git", "-C", str(dest), "rev-parse", "HEAD"], text=True).strip()


def ensure_hf_bootstrap(root: Path, pins: dict[str, Any]) -> Path:
    ver = (pins.get("runtime_python") or {}).get("comfyui", "3.11")
    py_bin = resolve_python(str(ver), root)
    venv = root / "venvs" / "_bootstrap"
    py = create_venv(py_bin, venv)
    pin = (pins.get("hf_client") or {}).get("huggingface_hub", "0.36.2")
    bootstrap_hf_venv(py, hub_pin=f"huggingface_hub=={pin}")
    return py


def _install_comfy_assets(py: Path, pins: dict[str, Any], pack: str) -> None:
    spec = (pins.get("models") or {}).get(pack) or {}
    repo = spec["hf_repo"]
    rev = spec["revision"]
    for asset in spec.get("assets") or []:
        dest_dir = comfy_models_dir(asset["comfy_folder"])
        returned = download_file(py, repo, asset["hf_path"], dest_dir, revision=rev)
        target = dest_dir / asset["local_name"]
        install_hub_file(returned, target)


def install_comfyui(dest: Path, py: Path, pins: dict[str, Any], hf_py: Path) -> None:
    _pip(py, "-r", str(dest / "requirements.txt"))
    for pack in ("z_image_turbo", "flux2_klein"):
        _install_comfy_assets(hf_py, pins, pack)
    for folder in ("input", "output"):
        (dest / folder).mkdir(parents=True, exist_ok=True)


def _system_packages_report() -> list[str]:
    missing = []
    if not shutil.which("ninja"):
        # pip-installed ninja is enough for CUDA builds; PATH check is advisory only.
        missing.append("system ninja not on PATH (pip ninja in the venv is used for CUDA builds)")
    if not shutil.which("git"):
        missing.append("git")
    try:
        import ctypes.util

        if ctypes.util.find_library("jpeg") is None:
            missing.append("libjpeg-dev (optional; plain pillow used without pillow-simd)")
    except Exception:
        pass
    return missing


def _link_or_copy(src: Path, dest: Path) -> None:
    """Make ``dest`` available without deleting ``src`` (hardlink preferred, else copy)."""
    if dest.resolve() == src.resolve():
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file():
        return
    try:
        os.link(src, dest)
    except OSError:
        shutil.copy2(src, dest)


def _install_trellis_companion(hf_py: Path, pins: dict[str, Any], local: Path) -> list[str]:
    """Download companion sparse decoder into the runtime path TRELLIS.2 actually probes."""
    warnings: list[str] = []
    companion = (pins.get("models") or {}).get("trellis2", {}).get("companion") or {}
    if not companion.get("hf_repo"):
        return warnings
    prefix = companion.get("runtime_prefix") or companion.get("hf_repo") or ""
    # Download under the pipeline prefix so hf_hub_download(local_dir)/hf_path == runtime path.
    download_root = local.joinpath(*prefix.split("/")) if prefix else local
    for rel in companion.get("hf_paths") or []:
        runtime = trellis2_companion_runtime_path(pins, rel)
        legacy = trellis2_companion_legacy_path(pins, rel)
        if runtime.is_file():
            continue
        if legacy.is_file():
            _link_or_copy(legacy, runtime)
            warnings.append(f"linked existing companion {legacy.name} into runtime path {runtime}")
            continue
        returned = download_file(
            hf_py, companion["hf_repo"], rel, download_root, revision=companion["revision"]
        )
        install_hub_file(returned, runtime)
        # Also keep a copy under the legacy ckpts/ location if absent (no deletion).
        if not legacy.is_file():
            _link_or_copy(runtime, legacy)
    return warnings


def _install_trellis_extensions(py: Path, trellis_src: Path, root: Path, pins: dict[str, Any]) -> None:
    ext_root = extensions_dir()
    ext_root.mkdir(parents=True, exist_ok=True)
    _ensure_cuda_build_deps(py, root)
    specs = pins.get("trellis_extensions") or {}
    for name, meta in specs.items():
        if meta.get("from_trellis_subdir"):
            src = trellis_src / meta["from_trellis_subdir"]
            dest = ext_root / name.replace("-", "_")
            if dest.exists() and os.environ.get("OGS_INSTALL_FORCE") != "1":
                pass
            else:
                if dest.exists():
                    # Only replace our managed extension copy under extensions/, never user src/.
                    shutil.rmtree(dest)
                shutil.copytree(src, dest)
            _pip_no_isolation(py, str(dest), root=root)
            continue
        dest = ext_root / name
        checkout_repo(meta["url"], dest, meta["commit"], recursive=True)
        _pip_no_isolation(py, str(dest), root=root)

    # Match TRELLIS.2 setup.sh: clone into extensions/ and pip install --no-build-isolation.
    for dep_name in ("nvdiffrast", "nvdiffrec"):
        dep = (pins.get("nvidia_deps") or {}).get(dep_name) or {}
        if not (dep.get("repo") and dep.get("commit")):
            continue
        dest = ext_root / dep_name
        checkout_repo(dep["repo"], dest, dep["commit"], recursive=False)
        _pip_no_isolation(py, str(dest), root=root)


def install_trellis2(dest: Path, py: Path, root: Path, pins: dict[str, Any], hf_py: Path) -> list[str]:
    warnings: list[str] = []
    skip = os.environ.get("OGS_INSTALL_SKIP_CUDA_BUILD") == "1"
    warnings.extend(_system_packages_report())
    if skip:
        if (dest / "requirements.txt").is_file():
            _pip(py, "-r", str(dest / "requirements.txt"))
        ensure_trellis2_package(py, dest, root)
        try:
            warnings.extend(install_flash_attn(py, "2.7.3", root, required=False))
        except RuntimeError as err:
            warnings.append(str(err))
        warnings.extend(_install_trellis_companion(hf_py, pins, expected_model_dir(pins, "trellis2")))
        return warnings

    _pip(
        py,
        "torch==2.6.0",
        "torchvision==0.21.0",
        "--index-url",
        "https://download.pytorch.org/whl/cu124",
        root=root,
    )
    _ensure_cuda_build_deps(py, root)
    _pip(
        py,
        "imageio",
        "imageio-ffmpeg",
        "tqdm",
        "easydict",
        "opencv-python-headless",
        "trimesh",
        "transformers==5.27.1",
        "tensorboard",
        "pandas",
        "lpips",
        "zstandard",
        "kornia",
        "timm",
        "gradio==6.0.1",
        root=root,
    )
    _pip_git(py, "https://github.com/EasternJournalist/utils3d.git", UTILS3D_COMMIT, root=root)
    try:
        _pip(py, "pillow-simd", root=root)
    except subprocess.CalledProcessError:
        _pip(py, "pillow", root=root)
        warnings.append("pillow-simd build failed; installed pillow (install libjpeg-dev for simd)")

    _install_trellis_extensions(py, dest, root, pins)
    ensure_trellis2_package(py, dest, root)

    warnings.extend(install_flash_attn(py, "2.7.3", root, required=True))

    spec = (pins.get("models") or {}).get("trellis2") or {}
    local = expected_model_dir(pins, "trellis2")
    snapshot_download(hf_py, spec["hf_repo"], local, revision=spec["revision"])
    warnings.extend(_install_trellis_companion(hf_py, pins, local))

    for gated in spec.get("gated_runtime") or []:
        try:
            snapshot_download(
                hf_py,
                gated["hf_repo"],
                model_tree("hf_hub", gated["hf_repo"].replace("/", "--")),
                revision=gated["revision"],
            )
        except subprocess.CalledProcessError:
            warnings.append(
                f"Gated model {gated['hf_repo']}: accept license at {gated.get('accept_url')} and set HF_TOKEN before install"
            )
    return warnings


def install_skintokens(dest: Path, py: Path, pins: dict[str, Any], hf_py: Path, root: Path) -> list[str]:
    warnings: list[str] = []
    _pip(
        py,
        "torch==2.7.0",
        "torchvision==0.22.0",
        "torchaudio==2.7.0",
        "--index-url",
        "https://download.pytorch.org/whl/cu128",
        root=root,
    )
    _ensure_cuda_build_deps(py, root)
    _pip(py, "-r", str(dest / "requirements.txt"), root=root)
    warnings.extend(install_flash_attn(py, "2.7.4.post1", root, required=True))
    _run([str(py), str(dest / "download.py"), "--model"], cwd=dest, env=install_env(py, root))
    weights = (pins.get("models") or {}).get("skintokens_weights") or {}
    if weights.get("hf_repo"):
        try:
            snapshot_download(
                hf_py,
                weights["hf_repo"],
                model_tree("skintokens", "hf_weights"),
                revision=weights["revision"],
            )
        except subprocess.CalledProcessError:
            warnings.append(
                f"SkinTokens weights {weights['hf_repo']} unavailable (check HF access); package install completed"
            )
    return warnings


def install_kimodo(py: Path, dest: Path, pins: dict[str, Any], hf_py: Path, root: Path) -> list[str]:
    warnings: list[str] = []
    # Kimodo's pyproject omits torch (NVIDIA container base supplies it); install CUDA torch first.
    _pip(
        py,
        "torch==2.5.1",
        "torchvision==0.20.1",
        "torchaudio==2.5.1",
        "--index-url",
        "https://download.pytorch.org/whl/cu124",
        root=root,
    )
    # Native cmake/data/bin on PATH (not venv/bin/cmake wrapper — broken under pip build isolation).
    cmake_bin = _ensure_cmake_tools(py, root)
    # setup.py builds MotionCorrection via CMakeExtension; needs setuptools + a C++17 toolchain.
    _pip(py, "setuptools>=61.0", "wheel", "pybind11", root=root)
    if not shutil.which("c++") and not shutil.which("g++"):
        warnings.append(
            "no c++/g++ on PATH; Kimodo MotionCorrection CMake build needs a system C++17 compiler "
            "(cannot install via pip without sudo)"
        )
    env = install_env(py, root, extra_path_dirs=[cmake_bin])
    # --no-build-isolation: keep site-packages visible; PATH still prefers the native cmake ELF.
    _pip_no_isolation(py, "-e", str(dest), root=root, env=env)
    km = (pins.get("models") or {}).get("kimodo") or {}
    try:
        snapshot_download(hf_py, km["hf_repo"], expected_model_dir(pins, "kimodo"), revision=km["revision"])
    except subprocess.CalledProcessError:
        warnings.append(
            f"Kimodo checkpoint {km.get('hf_repo')} unavailable (check HF access / licence); package install completed"
        )
    return warnings


def install_qwen3_tts(py: Path, dest: Path, pins: dict[str, Any], hf_py: Path) -> list[str]:
    warnings: list[str] = []
    _pip(
        py,
        "torch==2.6.0",
        "torchaudio==2.6.0",
        "--index-url",
        "https://download.pytorch.org/whl/cu124",
    )
    _pip(py, "-e", str(dest), "soundfile")
    m = (pins.get("models") or {}).get("qwen3_tts") or {}
    try:
        snapshot_download(hf_py, m["hf_repo"], expected_model_dir(pins, "qwen3_tts"), revision=m["revision"])
    except subprocess.CalledProcessError:
        warnings.append(
            f"Qwen3-TTS weights {m.get('hf_repo')} unavailable (check HF access); package install completed"
        )
    return warnings


def install_stable_audio(py: Path, dest: Path, pins: dict[str, Any], hf_py: Path) -> list[str]:
    warnings: list[str] = []
    # Pin CUDA torch before editable install so PyPI does not pull a CPU wheel.
    _pip(
        py,
        "torch==2.7.1",
        "torchaudio==2.7.1",
        "--index-url",
        "https://download.pytorch.org/whl/cu126",
    )
    _pip(py, "-e", str(dest))
    m = (pins.get("models") or {}).get("stable_audio_3_sfx") or {}
    try:
        snapshot_download(hf_py, m["hf_repo"], model_tree(*m["local_subdir"].split("/")), revision=m["revision"])
    except subprocess.CalledProcessError:
        warnings.append(
            f"Gated model {m.get('hf_repo')}: accept licence on Hugging Face and set HF_TOKEN; "
            "package install completed without weights"
        )
    return warnings


def install_tool(tool: str, pins: dict[str, Any], root: Path, hf_py: Path) -> dict[str, Any]:
    meta = (pins.get("repos") or {}).get(tool)
    if not meta or not meta.get("url"):
        raise KeyError(tool)
    dest = root / "src" / tool
    head = checkout_repo(meta["url"], dest, meta["commit"], recursive=(tool == "trellis2"))
    runtime = (pins.get("runtime_python") or {}).get(tool, "3.11")
    py = create_venv(resolve_python(str(runtime), root), root / "venvs" / tool)
    record: dict[str, Any] = {"tool": tool, "head": head, "venv_python": str(py), "warnings": [], "ok": True}

    warnings: list[str] = []
    if tool == "comfyui":
        install_comfyui(dest, py, pins, hf_py)
    elif tool == "trellis2":
        warnings = install_trellis2(dest, py, root, pins, hf_py)
    elif tool == "skintokens":
        warnings = install_skintokens(dest, py, pins, hf_py, root)
    elif tool == "kimodo":
        warnings = install_kimodo(py, dest, pins, hf_py, root)
    elif tool == "qwen3_tts":
        warnings = install_qwen3_tts(py, dest, pins, hf_py)
    elif tool == "stable_audio_3":
        warnings = install_stable_audio(py, dest, pins, hf_py)
    elif tool == "hunyuan3d_21":
        _pip(py, "-r", str(dest / "requirements.txt"))
        m = (pins.get("models") or {}).get("hunyuan3d_21") or {}
        if m.get("hf_repo") and m.get("revision") != "main":
            snapshot_download(
                hf_py, m["hf_repo"], model_tree(*m["local_subdir"].split("/")), revision=m["revision"]
            )

    record["warnings"] = warnings
    record["src"] = str(dest)
    return record


def plan_steps(tools: list[str], pins: dict[str, Any], root: Path) -> list[dict[str, Any]]:
    steps: list[dict[str, Any]] = []
    for tool in tools:
        meta = (pins.get("repos") or {}).get(tool) or {}
        steps.append(
            {
                "tool": tool,
                "action": "git_checkout",
                "commit": meta.get("commit"),
                "python": (pins.get("runtime_python") or {}).get(tool),
                "dest": str(root / "src" / tool),
            }
        )
        if tool == "trellis2":
            steps.append(
                {"tool": tool, "action": "trellis_rerunnable_install", "extensions_under": str(extensions_dir())}
            )
        mkey = {"stable_audio_3": "stable_audio_3_sfx", "kimodo": "kimodo", "trellis2": "trellis2"}.get(tool, tool)
        if (pins.get("models") or {}).get(mkey):
            steps.append({"tool": tool, "action": "download_models", "spec": pins["models"][mkey]})
        if tool == "comfyui":
            for pack in ("z_image_turbo", "flux2_klein"):
                steps.append(
                    {
                        "tool": tool,
                        "action": "comfy_assets",
                        "pack": pack,
                        "files": [str(p) for p in expected_comfy_assets(pins, pack)],
                    }
                )
    return steps


def write_manifest(root: Path, records: list[dict[str, Any]], pins: dict[str, Any]) -> None:
    manifest = {"install_root": str(root), "tools": records, "pins_review_date": pins.get("review_date")}
    (root / "install-manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")


def install_tools(tools: list[str], pins: dict[str, Any], root: Path) -> dict[str, Any]:
    os.environ.setdefault("OGS_LOCAL_GPU_ROOT", str(root))
    root.mkdir(parents=True, exist_ok=True)
    records: list[dict[str, Any]] = []
    failures: list[dict[str, str]] = []

    try:
        hf_py = ensure_hf_bootstrap(root, pins)
    except Exception as err:
        return {
            "ok": False,
            "install_root": str(root),
            "tools": [],
            "failed": [{"tool": "_bootstrap", "error": str(err)}],
            "error": f"bootstrap failed: {err}",
        }

    for tool in tools:
        if tool == "hunyuan3d_21" and os.environ.get("OGS_ALLOW_HUNYUAN3D") != "1":
            continue
        try:
            records.append(install_tool(tool, pins, root, hf_py))
        except Exception as err:
            tb = traceback.format_exc(limit=8)
            failures.append({"tool": tool, "error": str(err), "traceback": tb[-2000:]})
            records.append({"tool": tool, "ok": False, "error": str(err), "warnings": []})

    write_manifest(root, records, pins)
    ok = not failures
    result: dict[str, Any] = {
        "ok": ok,
        "install_root": str(root),
        "tools": [r["tool"] for r in records if r.get("ok", True) and "error" not in r],
        "installed": [r for r in records if r.get("ok", True) and "error" not in r],
        "failed": failures,
    }
    if failures:
        result["summary"] = (
            f"{len(failures)} tool(s) failed: "
            + ", ".join(f["tool"] for f in failures)
            + f"; {len(result['tools'])} succeeded"
        )
    return result


def _import_smoke(py: Path, stmt: str) -> tuple[bool, str]:
    proc = subprocess.run([str(py), "-c", stmt], capture_output=True, text=True)
    if proc.returncode == 0:
        return True, ""
    return False, (proc.stderr or proc.stdout)[-500:]


def diagnose(root: Path, pins: dict[str, Any]) -> dict[str, Any]:
    report: dict[str, Any] = {
        "install_root": str(root),
        "expected_install_root": str(install_root()),
        "ok": True,
        "tools": {},
        "models": {},
        "comfy_assets": {},
        "issues": [],
        "warnings": [],
    }

    if Path(report["install_root"]).resolve() != Path(report["expected_install_root"]).resolve():
        report["issues"].append(
            f"install_root mismatch: diagnose path {report['install_root']} != resolved {report['expected_install_root']}"
        )
        report["ok"] = False

    def issue(msg: str) -> None:
        report["issues"].append(msg)
        report["ok"] = False

    def warn(msg: str) -> None:
        report["warnings"].append(msg)

    hf_py = root / "venvs" / "_bootstrap" / "bin" / "python"
    if hf_py.is_file():
        try:
            subprocess.run([*hf_cli(hf_py), "--help"], capture_output=True, check=True)
            report["hf_cli"] = "hf"
        except (subprocess.CalledProcessError, RuntimeError) as err:
            issue(f"hf CLI missing: {err}")
    else:
        issue("bootstrap venv missing")

    for tool in TOOL_KEYS:
        if tool == "hunyuan3d_21" and os.environ.get("OGS_ALLOW_HUNYUAN3D") != "1":
            continue
        py = root / "venvs" / tool / "bin" / "python"
        src = root / "src" / tool
        entry: dict[str, Any] = {"venv": py.is_file(), "src": src.is_dir()}
        if src.is_dir():
            try:
                head = subprocess.check_output(["git", "-C", str(src), "rev-parse", "HEAD"], text=True).strip()
                entry["head"] = head
                expected = (pins.get("repos") or {}).get(tool, {}).get("commit")
                if expected and head != expected:
                    issue(f"{tool}: HEAD {head} != pin {expected}")
            except subprocess.CalledProcessError:
                issue(f"{tool}: cannot read git HEAD")
        else:
            # Missing checkout is only an issue when the tool was expected on disk;
            # diagnose reports absence without requiring every optional tool.
            entry["present"] = False
        if not py.is_file():
            entry["present"] = False
        else:
            needed = (pins.get("runtime_python") or {}).get(tool)
            if needed:
                try:
                    ver = subprocess.check_output(
                        [str(py), "-c", "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"],
                        text=True,
                    ).strip()
                    entry["python"] = ver
                    if ver != needed:
                        issue(f"{tool}: venv uses Python {ver}, pin requires {needed}")
                except subprocess.CalledProcessError:
                    issue(f"{tool}: cannot inspect venv python version")
        report["tools"][tool] = entry

    for pack in ("z_image_turbo", "flux2_klein"):
        paths = expected_comfy_assets(pins, pack)
        report["comfy_assets"][pack] = {str(p): p.is_file() for p in paths}
        for p in paths:
            if not p.is_file():
                # Comfy assets only fail hard when ComfyUI itself is present.
                if (root / "venvs" / "comfyui" / "bin" / "python").is_file():
                    issue(f"comfy asset missing: {p}")
                else:
                    warn(f"comfy asset missing: {p}")

    model_keys = {
        "trellis2": expected_model_dir(pins, "trellis2"),
        "qwen3_tts": expected_model_dir(pins, "qwen3_tts"),
        "stable_audio_3_sfx": model_tree("stable_audio_3", "small-sfx"),
        "kimodo": expected_model_dir(pins, "kimodo"),
    }
    for name, path in model_keys.items():
        ok = path.is_dir()
        report["models"][name] = {"path": str(path), "present": ok}
        tool_venv = {
            "trellis2": "trellis2",
            "qwen3_tts": "qwen3_tts",
            "stable_audio_3_sfx": "stable_audio_3",
            "kimodo": "kimodo",
        }[name]
        if not ok and (root / "venvs" / tool_venv / "bin" / "python").is_file():
            if name == "stable_audio_3_sfx":
                warn(f"model dir missing (often gated): {path}")
            else:
                issue(f"model dir missing: {path}")

    sa = model_tree("stable_audio_3", "small-sfx")
    for fname in ("model_config.json", "model.safetensors"):
        fpath = sa / fname
        if not fpath.is_file() and (root / "venvs" / "stable_audio_3" / "bin" / "python").is_file():
            warn(f"stable_audio_3 missing file {fpath} (gated model; requires HF licence + token)")

    if hf_py.is_file():
        access_specs: list[dict[str, Any]] = []
        for g in (pins.get("models") or {}).get("trellis2", {}).get("gated_runtime") or []:
            access_specs.append(
                {
                    "hf_repo": g["hf_repo"],
                    "revision": g["revision"],
                    "probe_file": g.get("probe_file", "config.json"),
                }
            )
        sa_spec = (pins.get("models") or {}).get("stable_audio_3_sfx") or {}
        if sa_spec.get("hf_repo"):
            access_specs.append(
                {
                    "hf_repo": sa_spec["hf_repo"],
                    "revision": sa_spec["revision"],
                    "probe_file": "model_config.json",
                }
            )
        try:
            report["gated_models"] = model_access_report(hf_py, access_specs)
            for row in report["gated_models"]:
                if not row.get("ok"):
                    # Gated absence must not fail diagnose / block other tools.
                    warn(row.get("action") or row.get("error") or f"gated model inaccessible: {row['hf_repo']}")
        except (subprocess.CalledProcessError, OSError) as err:
            warn(f"gated model probe skipped (bootstrap hub unavailable): {err}")

    if (root / "venvs" / "comfyui" / "bin" / "python").is_file() and not (comfyui_dir() / "main.py").is_file():
        issue(f"comfyui main.py missing under {comfyui_dir()}")

    tspec = (pins.get("models") or {}).get("trellis2") or {}
    companion = tspec.get("companion") or {}
    companion_report: dict[str, Any] = {}
    for rel in companion.get("hf_paths") or []:
        runtime = trellis2_companion_runtime_path(pins, rel)
        legacy = trellis2_companion_legacy_path(pins, rel)
        companion_report[rel] = {
            "runtime_path": str(runtime),
            "runtime_present": runtime.is_file(),
            "legacy_path": str(legacy),
            "legacy_present": legacy.is_file(),
        }
        if (root / "venvs" / "trellis2" / "bin" / "python").is_file() and not runtime.is_file():
            if legacy.is_file():
                warn(
                    f"trellis companion at legacy path only ({legacy}); "
                    f"runtime probe expects {runtime} — re-run installer to link"
                )
            else:
                issue(f"trellis companion weight missing at runtime path: {runtime}")
    report["trellis2_companion"] = companion_report

    return report


def access_probe_specs(pins: dict[str, Any]) -> list[dict[str, Any]]:
    specs: list[dict[str, Any]] = []
    for g in (pins.get("models") or {}).get("trellis2", {}).get("gated_runtime") or []:
        specs.append(
            {
                "hf_repo": g["hf_repo"],
                "revision": g["revision"],
                "probe_file": g.get("probe_file", "config.json"),
            }
        )
    sa = (pins.get("models") or {}).get("stable_audio_3_sfx") or {}
    if sa.get("hf_repo"):
        specs.append(
            {"hf_repo": sa["hf_repo"], "revision": sa["revision"], "probe_file": "model_config.json"}
        )
    return specs
