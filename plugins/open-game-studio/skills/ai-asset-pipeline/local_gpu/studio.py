"""zoto studio host: visible Blender/terminals without focus stealing."""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path
from typing import Sequence

from .install.hf_auth import strip_secret_env


def find_blender(explicit: str | None) -> str | None:
    if explicit and Path(explicit).is_file():
        return explicit
    return shutil.which("blender")


def blender_argv(
    blender_bin: str,
    *,
    headless: bool,
    script: Path,
    script_args: Sequence[str],
    factory_startup: bool = True,
) -> list[str]:
    argv = [blender_bin]
    if headless:
        argv.append("-b")
        if factory_startup:
            argv.append("--factory-startup")
    # GUI mode intentionally omits --factory-startup so BLENDER_USER_SCRIPTS startup runs (no splash).
    # --python-exit-code 1: visible Blender otherwise stays open after a -P exception, and the
    # postprocess adapter waits on the process (studio.visible_blender).
    argv.extend(["--python-exit-code", "1", "-P", str(script), "--", *script_args])
    return argv


def blender_env_for_studio(
    base: dict[str, str] | None = None, *, user_scripts_dir: Path | None = None
) -> dict[str, str]:
    env = os.environ.copy() if base is None else dict(base)
    env = strip_secret_env(env, keep_hf_auth=False)
    if user_scripts_dir is not None:
        env["BLENDER_USER_SCRIPTS"] = str(user_scripts_dir)
    return env


def get_active_window_id() -> str | None:
    """Best-effort EWMH active window id (hex string) for refocus after spawning Blender."""
    if shutil.which("xdotool"):
        proc = subprocess.run(["xdotool", "getactivewindow"], capture_output=True, text=True, check=False)
        if proc.returncode == 0 and proc.stdout.strip().isdigit():
            return proc.stdout.strip()
    if shutil.which("xprop"):
        proc = subprocess.run(
            ["xprop", "-root", "_NET_ACTIVE_WINDOW"],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0:
            match = re.search(r"(0x[0-9a-fA-F]+)", proc.stdout)
            if match:
                return match.group(1)
    return None


def wmctrl_window_id(window_id: str) -> str:
    if window_id.startswith("0x"):
        return window_id
    try:
        return hex(int(window_id, 10))
    except ValueError:
        return window_id


def focus_window(window_id: str) -> None:
    if not window_id or not shutil.which("wmctrl"):
        return
    subprocess.run(
        ["wmctrl", "-i", "-a", wmctrl_window_id(window_id)],
        capture_output=True,
        check=False,
    )


def _schedule_refocus_previous(previous_window_id: str) -> None:
    """Return keyboard focus to the pre-Blender window (zoto studio / Andrew's terminal)."""

    def worker() -> None:
        for _ in range(60):
            time.sleep(0.1)
            focus_window(previous_window_id)

    threading.Thread(target=worker, name="ogs-blender-refocus", daemon=True).start()


def spawn_blender_visible(
    blender_bin: str, argv: list[str], *, user_scripts_dir: Path | None = None
) -> subprocess.Popen[str]:
    env = blender_env_for_studio(user_scripts_dir=user_scripts_dir)
    no_focus = os.environ.get("OGS_BLENDER_NO_FOCUS", "1") != "0"
    previous: str | None = None
    if no_focus and shutil.which("wmctrl"):
        env.setdefault("OGS_BLENDER_NO_FOCUS", "1")
        previous = get_active_window_id()
    pop = subprocess.Popen(argv, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if previous and no_focus and shutil.which("wmctrl"):
        _schedule_refocus_previous(previous)
    return pop


def blender_user_scripts_dir(install_root: Path) -> Path:
    return install_root / "blender_user_scripts"


def write_blender_startup_no_splash(user_config_dir: Path) -> None:
    """Studio hosts: disable splash only. Do not enumerate Cycles devices here.

    Mesh postprocess (import/scale/decimate/export) never needs CUDA/OneAPI device
    refresh; calling prefs.refresh_devices() after compute_device_type=CUDA segfaults
    through the Intel Level Zero loader on zoto (Blender 5.2.x). Leave Cycles alone
    until a real Cycles/EEVEE GPU render path needs it.
    """
    # BLENDER_USER_SCRIPTS points at the scripts root: …/startup/*.py (not scripts/startup).
    startup = user_config_dir / "startup"
    startup.mkdir(parents=True, exist_ok=True)
    py = startup / "ogs_studio_startup.py"
    # Blender 5.2.x treats scripts/startup/*.py as addons and warns without register().
    desired = """import bpy


def _ogs_disable_splash():
    try:
        bpy.context.preferences.view.show_splash = False
    except Exception:
        pass


def register():
    _ogs_disable_splash()


def unregister():
    pass
"""
    if py.is_file() and py.read_text(encoding="utf-8") == desired:
        return
    py.write_text(desired, encoding="utf-8")