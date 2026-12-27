"""Append-only pipeline telemetry for evolvable deterministic repairs."""

from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any


class TelemetryLog:
    def __init__(self, path: Path) -> None:
        self.path = path.resolve()
        self.path.parent.mkdir(parents=True, exist_ok=True)

    def record(self, event: str, **fields: Any) -> None:
        row = {"ts": time.time(), "event": event, **fields}
        with self.path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(row, sort_keys=True) + "\n")