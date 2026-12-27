from __future__ import annotations

import os
import subprocess
import time
import urllib.error
import urllib.request
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from .http_loopback import request_json
from .install.hf_auth import inference_env
from .upstream.paths import comfyui_dir, install_root, venv_python


def _base(host: str, port: int) -> str:
    return f"http://{host}:{port}"


def _wait_healthy(base: str, timeout_s: float = 120.0) -> None:
    deadline = time.monotonic() + timeout_s
    last_err: Exception | None = None
    while time.monotonic() < deadline:
        try:
            request_json(f"{base}/system_stats", method="GET")
            return
        except Exception as err:  # noqa: BLE001
            last_err = err
            time.sleep(1.0)
    raise TimeoutError(f"ComfyUI did not become ready at {base}: {last_err}")


@contextmanager
def comfyui_server(host: str = "127.0.0.1", port: int = 8188) -> Iterator[None]:
    """Start loopback-only ComfyUI for a stage block; stop when done."""
    base = _base(host, port)
    try:
        request_json(f"{base}/system_stats", method="GET")
        yield
        return
    except Exception:
        pass

    py = venv_python("comfyui")
    root = comfyui_dir()
    if not py.is_file() or not (root / "main.py").is_file():
        raise FileNotFoundError("ComfyUI venv or main.py missing — run setup_local_gpu.py --install comfyui")

    env = inference_env(install_root=install_root())
    env.setdefault("COMFYUI_HOST", host)
    env.setdefault("COMFYUI_PORT", str(port))
    log_path = root.parent.parent / "logs" / "comfyui.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    proc = subprocess.Popen(
        [str(py), "main.py", "--listen", host, "--port", str(port)],
        cwd=str(root),
        env=env,
        stdout=log_path.open("a", encoding="utf-8"),
        stderr=subprocess.STDOUT,
    )
    try:
        _wait_healthy(base)
        yield
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=30)
        except subprocess.TimeoutExpired:
            proc.kill()