"""Content-addressed stage cache with resumable artifacts."""

from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path
from typing import Any


def stable_hash(obj: Any) -> str:
    blob = json.dumps(obj, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(blob).hexdigest()[:16]


def file_content_id(path: str | None) -> dict[str, Any] | None:
    """Identity of an input file: path + size + short content hash (or missing)."""
    if not path:
        return None
    p = Path(path)
    if not p.is_file():
        return {"path": str(path), "missing": True}
    data = p.read_bytes()
    return {
        "path": str(p.resolve()),
        "size": len(data),
        "sha256_16": hashlib.sha256(data).hexdigest()[:16],
    }


def pin_fingerprint(pins: dict[str, Any] | None) -> dict[str, Any]:
    """Compact upstream identity so pin bumps invalidate cache."""
    if not pins:
        return {}
    tools: dict[str, Any] = {}
    for section in ("tools", "models", "nvidia_deps", "trellis_extensions"):
        block = pins.get(section)
        if not isinstance(block, dict):
            continue
        for name, meta in block.items():
            if isinstance(meta, dict):
                tools[f"{section}.{name}"] = meta.get("commit") or meta.get("revision") or meta.get("sha")
            else:
                tools[f"{section}.{name}"] = meta
    return {
        "review_date": pins.get("review_date"),
        "hf_client": (pins.get("hf_client") or {}).get("huggingface_hub"),
        "tools": tools,
    }


class StageCache:
    def __init__(self, root: Path) -> None:
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.index_path = self.root / "index.json"
        self._index: dict[str, dict[str, Any]] = {}
        if self.index_path.exists():
            self._index = json.loads(self.index_path.read_text(encoding="utf-8"))

    def _save_index(self) -> None:
        self.index_path.write_text(json.dumps(self._index, indent=2), encoding="utf-8")

    def key(self, batch_id: str, item_id: str, stage: str, inputs: dict[str, Any]) -> str:
        """Legacy helper — prefer `fingerprint_key` for production runs."""
        return stable_hash({"batch": batch_id, "item": item_id, "stage": stage, "in": inputs})

    def fingerprint_key(self, fingerprint: dict[str, Any]) -> str:
        return stable_hash(fingerprint)

    def get(self, cache_key: str) -> Path | None:
        entry = self._index.get(cache_key)
        if not entry:
            return None
        out = self.root / entry["artifact"]
        if out.is_file():
            return out
        return None

    def put(self, cache_key: str, source_file: Path, meta: dict[str, Any] | None = None) -> Path:
        source_file = source_file.resolve()
        dest_name = f"{cache_key}{source_file.suffix or '.bin'}"
        dest = self.root / dest_name
        shutil.copy2(source_file, dest)
        self._index[cache_key] = {"artifact": dest_name, "meta": meta or {}}
        self._save_index()
        return dest
