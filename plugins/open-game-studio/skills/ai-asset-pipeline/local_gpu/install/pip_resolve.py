"""Shared pip ``--dry-run --report`` resolution (scan + verify)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

from .hf_auth import strip_secret_env


def normalize_pkg(name: str) -> str:
    return name.lower().replace("_", "-").split("[", 1)[0]


@dataclass(frozen=True)
class PipDryRunResult:
    packages: tuple[tuple[str, str], ...]
    ok: bool
    error: str | None = None

    @property
    def package_list(self) -> list[tuple[str, str]]:
        return list(self.packages)


def pip_dry_run(
    specs: list[str],
    *,
    index_url: str | None = None,
    extra_index_url: str | None = None,
    requirements_text: str | None = None,
    requirements_label: str = "requirements",
) -> PipDryRunResult:
    """Resolve packages via pip dry-run; never silently substitute direct pins on failure."""
    if not specs and not requirements_text:
        return PipDryRunResult((), True, None)

    label = abs(hash((tuple(specs), requirements_text)))
    report_path = Path(tempfile.gettempdir()) / f"d20-pip-report-{label}.json"
    req_path: Path | None = None
    cmd = [sys.executable, "-m", "pip", "install", "--dry-run", "--report", str(report_path)]
    if specs:
        cmd.extend(specs)
    if requirements_text:
        req_path = Path(tempfile.gettempdir()) / f"d20-req-{requirements_label}-{label}.txt"
        req_path.write_text(requirements_text, encoding="utf-8")
        cmd.extend(["-r", str(req_path)])
    if index_url:
        cmd.extend(["--index-url", index_url])
        extra = extra_index_url or (
            None if index_url.rstrip("/").endswith("pypi.org/simple") else "https://pypi.org/simple"
        )
        if extra:
            cmd.extend(["--extra-index-url", extra])

    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=300,
            env=strip_secret_env(os.environ.copy(), keep_hf_auth=False),
        )
    except subprocess.TimeoutExpired as err:
        return PipDryRunResult((), False, f"pip dry-run timed out: {err}")
    finally:
        if req_path is not None:
            req_path.unlink(missing_ok=True)

    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "unknown pip error").strip()
        return PipDryRunResult((), False, detail[-4000:])

    if not report_path.is_file():
        return PipDryRunResult((), False, "pip dry-run succeeded but --report file was missing")

    data = json.loads(report_path.read_text(encoding="utf-8"))
    report_path.unlink(missing_ok=True)
    out: list[tuple[str, str]] = []
    for item in data.get("install") or []:
        meta = item.get("metadata") or {}
        name = meta.get("name")
        ver = meta.get("version")
        if name and ver:
            out.append((normalize_pkg(name), str(ver).split("+", 1)[0]))
    return PipDryRunResult(tuple(out), True, None)