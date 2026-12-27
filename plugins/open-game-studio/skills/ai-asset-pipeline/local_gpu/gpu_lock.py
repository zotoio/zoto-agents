"""Serialize GPU jobs (one at a time on studio hosts like zoto)."""

from __future__ import annotations

import json
import os
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator


class GpuLockError(RuntimeError):
    pass


@contextmanager
def gpu_lock(lock_path: Path, *, wait_s: float = 0.5, timeout_s: float = 86400) -> Iterator[None]:
    lock_path = lock_path.resolve()
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + timeout_s
    fd: int | None = None
    while True:
        try:
            fd = os.open(str(lock_path), os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            os.write(fd, json.dumps({"pid": os.getpid(), "ts": time.time()}).encode())
            break
        except FileExistsError:
            if time.monotonic() > deadline:
                raise GpuLockError(f"Timed out waiting for GPU lock at {lock_path}")
            time.sleep(wait_s)
    try:
        yield
    finally:
        if fd is not None:
            os.close(fd)
        try:
            lock_path.unlink(missing_ok=True)
        except OSError:
            pass