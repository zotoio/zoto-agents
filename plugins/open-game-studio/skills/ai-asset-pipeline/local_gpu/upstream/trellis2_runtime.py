"""Runtime fixes for TRELLIS.2 inside the D20-managed install root (no upstream edits)."""

from __future__ import annotations

import os
import sys
from functools import wraps
from pathlib import Path
from typing import Any

from .paths import hf_home, install_root, model_tree


def trellis2_src_dir(install_root_path: str | Path | None = None) -> Path | None:
    raw = install_root_path or os.environ.get("OGS_LOCAL_GPU_ROOT")
    if not raw:
        return None
    src = Path(raw).expanduser() / "src" / "trellis2"
    return src if src.is_dir() else None


def ensure_trellis2_import_path(install_root_path: str | Path | None = None) -> Path | None:
    """Put the editable/checkout tree on sys.path so ``import trellis2`` works for older installs."""
    src = trellis2_src_dir(install_root_path)
    if src is None:
        return None
    src_s = str(src.resolve())
    if src_s not in sys.path:
        sys.path.insert(0, src_s)
    return src


def hf_hub_local_snapshot(repo_id: str) -> Path | None:
    """Return a local snapshot dir for ``org/name`` when the installer or user already cached weights."""
    root = install_root()
    safe = repo_id.replace("/", "--")
    candidates = [
        model_tree("hf_hub", safe),
        hf_home() / "hub" / f"models--{safe}",
    ]
    for cand in candidates:
        if (cand / "config.json").is_file():
            return cand
        snapshots = cand / "snapshots"
        if snapshots.is_dir():
            for child in sorted(snapshots.iterdir()):
                if (child / "config.json").is_file():
                    return child
    return None


def resolve_hf_hub_id(pretrained_model_name_or_path: Any) -> Any:
    """Map a gated Hub repo id to an on-disk snapshot when one exists under the install root."""
    name = str(pretrained_model_name_or_path)
    if "/" in name and not Path(name).exists():
        local = hf_hub_local_snapshot(name)
        if local is not None:
            os.environ.setdefault("HF_HUB_OFFLINE", "1")
            return str(local)
    return pretrained_model_name_or_path


def apply_transformers_hf_local_snapshots() -> bool:
    """
    Route gated Hub repo ids to on-disk snapshots.

    Patch:
    - ``PretrainedConfig.get_config_dict`` (AutoConfig JSON load)
    - ``PreTrainedModel.from_pretrained`` (weight load)
    - ``dynamic_module_utils.get_cached_module_file`` (trust_remote_code modules
      such as RMBG-2.0 ``BiRefNet_config.py``)

    Do **not** wrap Auto* ``from_pretrained`` — transformers 5.27 merges
    ``hub_kwargs["_from_auto"]=True`` with caller kwargs that may already contain
    ``_from_auto``, which double-binds if Auto entry points are rewrapped.
    """
    patched = False
    try:
        from transformers.configuration_utils import PretrainedConfig
    except ImportError:
        return False

    if not getattr(PretrainedConfig, "_ogs_hf_local_get_config_dict", False):
        original_gcd = PretrainedConfig.get_config_dict.__func__  # type: ignore[attr-defined]

        @classmethod  # type: ignore[misc]
        @wraps(original_gcd)
        def get_config_dict(cls: type, pretrained_model_name_or_path: Any, **kwargs: Any) -> Any:
            pretrained_model_name_or_path = resolve_hf_hub_id(pretrained_model_name_or_path)
            return original_gcd(cls, pretrained_model_name_or_path, **kwargs)

        PretrainedConfig.get_config_dict = get_config_dict  # type: ignore[method-assign]
        PretrainedConfig._ogs_hf_local_get_config_dict = True
        patched = True

    try:
        from transformers import dynamic_module_utils as dmu
    except ImportError:
        dmu = None  # type: ignore[assignment]
    if dmu is not None and not getattr(dmu, "_ogs_hf_local_cached_module", False):
        original_gcm = dmu.get_cached_module_file

        @wraps(original_gcm)
        def get_cached_module_file(
            pretrained_model_name_or_path: Any, module_file: str, *args: Any, **kwargs: Any
        ) -> Any:
            pretrained_model_name_or_path = resolve_hf_hub_id(pretrained_model_name_or_path)
            return original_gcm(pretrained_model_name_or_path, module_file, *args, **kwargs)

        dmu.get_cached_module_file = get_cached_module_file  # type: ignore[method-assign]
        dmu._ogs_hf_local_cached_module = True
        patched = True

    try:
        import torch  # noqa: F401
        from transformers import PreTrainedModel
    except ImportError:
        return patched

    if not getattr(PreTrainedModel, "_ogs_hf_local_snapshots", False):
        original = PreTrainedModel.from_pretrained.__func__  # type: ignore[attr-defined]

        @classmethod  # type: ignore[misc]
        @wraps(original)
        def from_pretrained(cls: type, pretrained_model_name_or_path: Any, *args: Any, **kwargs: Any) -> Any:
            pretrained_model_name_or_path = resolve_hf_hub_id(pretrained_model_name_or_path)
            return original(cls, pretrained_model_name_or_path, *args, **kwargs)

        PreTrainedModel.from_pretrained = from_pretrained  # type: ignore[method-assign]
        PreTrainedModel._ogs_hf_local_snapshots = True
        patched = True

    return patched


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

    if not getattr(DINOv3ViTModel, "_ogs_rope_shim", False):

        @property  # type: ignore[misc]
        def _rope_embeddings(self):  # noqa: ANN001
            return self.rotary_emb

        DINOv3ViTModel.rope_embeddings = _rope_embeddings  # type: ignore[assignment]
        DINOv3ViTModel._ogs_rope_shim = True

    DINOv3ViTModel._ogs_layer_shim = True
    return True


def _flash_attn_importable() -> bool:
    """True only for a real flash-attn install (not D20's SDPA-only site-packages shim)."""
    try:
        import flash_attn
    except ImportError:
        return False
    if getattr(flash_attn, "_OGS_SDPA_SHIM", False):
        return False
    if hasattr(flash_attn, "flash_attn_qkvpacked_func"):
        return True
    try:
        from flash_attn.flash_attn_interface import flash_attn_qkvpacked_func  # noqa: F401

        return True
    except ImportError:
        return False


def _xformers_fmha_usable() -> bool:
    """xformers 0.0.36 + empty ``mslk`` stub lacks ``xformers.ops.fmha`` needed by TRELLIS sparse."""
    try:
        import xformers.ops as xops

        return hasattr(xops, "fmha")
    except ImportError:
        return False


def configure_trellis2_attention_backends() -> dict[str, str]:
    """
    Set dense (``ATTN_BACKEND``) and sparse (``SPARSE_ATTN_BACKEND``) before trellis2 config imports.

    Dense defaults to SDPA without flash-attn. Sparse defaults to native SDPA when flash-attn is
    missing or xformers FMHA is broken — do not couple the two via a single ``ATTN_BACKEND``.
    """
    dense = os.environ.get("ATTN_BACKEND")
    sparse = os.environ.get("SPARSE_ATTN_BACKEND")

    if not dense:
        if _flash_attn_importable():
            dense_default = "flash_attn"
        else:
            dense_default = os.environ.get("OGS_TRELLIS2_DENSE_ATTN", "sdpa")
        os.environ.setdefault("ATTN_BACKEND", dense_default)
        dense = os.environ["ATTN_BACKEND"]

    if not sparse:
        if _flash_attn_importable():
            sparse_default = "flash_attn"
        elif _xformers_fmha_usable():
            sparse_default = "xformers"
        else:
            sparse_default = os.environ.get("OGS_TRELLIS2_SPARSE_ATTN", "sdpa")
        os.environ.setdefault("SPARSE_ATTN_BACKEND", sparse_default)
        sparse = os.environ["SPARSE_ATTN_BACKEND"]

    return {"dense": dense, "sparse": sparse}


def prepare_trellis2_runtime() -> None:
    """Call once at process start before importing trellis2 or loading gated HF encoders."""
    configure_trellis2_attention_backends()
    apply_transformers_hf_local_snapshots()
    apply_transformers_dinov3_layer_shim()
