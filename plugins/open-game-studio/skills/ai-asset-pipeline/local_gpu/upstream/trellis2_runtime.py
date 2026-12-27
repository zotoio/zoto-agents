"""Runtime fixes for TRELLIS.2 inside the D20-managed install root (no upstream edits)."""

from __future__ import annotations

import os
import sys
from pathlib import Path


def trellis2_src_dir(install_root: str | Path | None = None) -> Path | None:
    raw = install_root or os.environ.get("OGS_LOCAL_GPU_ROOT")
    if not raw:
        return None
    src = Path(raw).expanduser() / "src" / "trellis2"
    return src if src.is_dir() else None


def ensure_trellis2_import_path(install_root: str | Path | None = None) -> Path | None:
    """Put the editable/checkout tree on sys.path so ``import trellis2`` works for older installs."""
    src = trellis2_src_dir(install_root)
    if src is None:
        return None
    src_s = str(src.resolve())
    if src_s not in sys.path:
        sys.path.insert(0, src_s)
    return src


def apply_transformers_dinov3_layer_shim() -> bool:
    """Transformers 5.x exposes ViT blocks on ``model.model.layer``; TRELLIS.2 reads ``model.layer``."""
    try:
        from transformers.models.dinov3_vit.modeling_dinov3_vit import DINOv3ViTModel
    except ImportError:
        return False
    if getattr(DINOv3ViTModel, "_ogs_layer_shim", False):
        return True

    @property  # type: ignore[misc]
    def _layer(self):  # noqa: ANN001
        inner = getattr(self, "model", None)
        if inner is None:
            raise AttributeError("layer")
        return inner.layer

    DINOv3ViTModel.layer = _layer  # type: ignore[assignment]
    DINOv3ViTModel._ogs_layer_shim = True
    return True