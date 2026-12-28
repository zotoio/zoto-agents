"""Background batch jobs for MCP (no agent polling loops)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .install.hf_auth import strip_secret_env


@dataclass
class JobRecord:
    job_id: str
    state: str = "queued"
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)
    manifest_path: str = ""
    project_root: str = ""
    mock: bool = False
    exit_code: int | None = None
    summary: dict[str, Any] | None = None
    error: str | None = None


class JobRegistry:
    def __init__(self, root: Path) -> None:
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()

    def _path(self, job_id: str) -> Path:
        return self.root / f"{job_id}.json"

    def save(self, rec: JobRecord) -> None:
        rec.updated_at = time.time()
        with self._lock:
            self._path(rec.job_id).write_text(
                json.dumps(rec.__dict__, indent=2),
                encoding="utf-8",
            )

    def load(self, job_id: str) -> JobRecord | None:
        p = self._path(job_id)
        if not p.is_file():
            return None
        data = json.loads(p.read_text(encoding="utf-8"))
        return JobRecord(**data)

    def start_batch(
        self,
        *,
        project_root: Path,
        manifest_path: Path,
        batch_script: Path,
        mock: bool,
    ) -> JobRecord:
        job_id = uuid.uuid4().hex[:12]
        rec = JobRecord(
            job_id=job_id,
            state="running",
            manifest_path=str(manifest_path),
            project_root=str(project_root),
            mock=mock,
        )
        self.save(rec)

        def _worker() -> None:
            cmd = [
                sys.executable,
                str(batch_script),
                "--project",
                str(project_root),
                "--manifest",
                str(manifest_path),
            ]
            if mock:
                cmd.append("--mock")
            try:
                child_env = strip_secret_env(dict(os.environ), keep_hf_auth=False)
                proc = subprocess.run(cmd, capture_output=True, text=True, check=False, env=child_env)
                rec.exit_code = proc.returncode
                if proc.stdout.strip():
                    rec.summary = json.loads(proc.stdout)
                rec.state = "done" if proc.returncode == 0 else "failed"
                if proc.returncode != 0 and not rec.summary:
                    rec.error = proc.stderr[-800:] or "batch_failed"
            except Exception as exc:  # noqa: BLE001
                rec.state = "failed"
                rec.error = str(exc)
            self.save(rec)

        threading.Thread(target=_worker, daemon=True).start()
        return rec


def compact_summary(full: dict[str, Any] | None) -> dict[str, Any]:
    if not full:
        return {"ok": False}
    items = [
        {"id": i["id"], "ok": i.get("ok"), "output": i.get("output"), "issues": i.get("issues", [])[:3]}
        for i in full.get("items", [])
    ]
    return {
        "ok": full.get("ok"),
        "batch": full.get("batch"),
        "output_dir": full.get("output_dir"),
        "contact_sheet": full.get("contact_sheet"),
        "items": items,
        "escalate": full.get("escalate_to_agent_if", []),
    }


def await_job(registry: JobRegistry, job_id: str, timeout_s: float = 7200.0) -> dict[str, Any]:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        rec = registry.load(job_id)
        if not rec:
            return {"state": "missing", "job_id": job_id}
        if rec.state in {"done", "failed"}:
            return {
                "state": rec.state,
                "job_id": job_id,
                "exit_code": rec.exit_code,
                "summary": compact_summary(rec.summary),
                "error": rec.error,
            }
        time.sleep(2.0)
    rec = registry.load(job_id)
    prog = "running" if rec else "missing"
    return {"state": prog, "job_id": job_id, "timed_out": True}