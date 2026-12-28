"""Runtime fixes for Qwen3-TTS on D20 pinned transformers/accelerate stacks."""

from __future__ import annotations

import functools
from typing import TYPE_CHECKING, Any, Optional

if TYPE_CHECKING:
    import torch
    from transformers import PretrainedConfig

_QWEN3_MIMI_ENCODER_MAPPING_REGISTERED = False
_QWEN3_ENCODER_DECODER_NULL_APPLIED = False
_QWEN3_CACHE_ALIAS_APPLIED = False


def _compute_default_rope_parameters(
    config: Optional["PretrainedConfig"] = None,
    device: Optional["torch.device"] = None,
    seq_len: Optional[int] = None,
    **kwargs: Any,
) -> tuple["torch.Tensor", float]:
    """
    Transformers 5.x dropped ``default`` RoPE for Qwen talker configs.

    Accepts either top-level ``rope_theta`` (Qwen) or ``rope_parameters`` /
    ``rope_scaling`` dicts (Mimi-style) so a global registration cannot break
    speech-tokenizer weight init.
    """
    import torch

    assert config is not None
    base = getattr(config, "rope_theta", None)
    if base is None:
        params = getattr(config, "rope_parameters", None) or getattr(config, "rope_scaling", None) or {}
        if isinstance(params, dict):
            base = params.get("rope_theta")
    if base is None:
        raise AttributeError(
            f"{type(config).__name__} has no rope_theta (checked rope_parameters/rope_scaling)"
        )

    partial_rotary_factor = getattr(config, "partial_rotary_factor", 1.0)
    head_dim = getattr(config, "head_dim", None)
    if head_dim is None:
        head_dim = config.hidden_size // config.num_attention_heads
    dim = int(head_dim * partial_rotary_factor)
    attention_factor = 1.0
    inv_freq = 1.0 / (
        base ** (torch.arange(0, dim, 2, dtype=torch.int64).to(device=device, dtype=torch.float) / dim)
    )
    return inv_freq, attention_factor


def apply_qwen3_transformers_rope_shim() -> bool:
    """Register ``default`` RoPE init removed from transformers 5.27.x (Mimi-safe)."""
    try:
        from transformers.modeling_rope_utils import ROPE_INIT_FUNCTIONS
    except ImportError:
        return False
    ROPE_INIT_FUNCTIONS["default"] = _compute_default_rope_parameters
    return True


def qwen3_tf4_mimi_encoder_key_mapping() -> list[Any]:
    """
    TF4 flat Mimi encoder keys → transformers 5.27 ``MimiEncoderModel`` nesting.

    Checkpoint (relative to ``Qwen3TTSTokenizerV2Encoder`` / ``MimiModel``)::

        encoder_transformer.*  → encoder.encoder_transformer.*
        encoder.layers*        → encoder.encoder_seanet.layers*
        downsample.*           → encoder.downsample.*

    Use ``encoder.layers`` (not ``encoder.``) so renames do not chain
    ``encoder_transformer`` into ``encoder_seanet``.
    """
    from transformers.conversion_mapping import WeightRenaming

    return [
        WeightRenaming(r"^encoder_transformer\.", "encoder.encoder_transformer."),
        WeightRenaming(r"^encoder\.layers", "encoder.encoder_seanet.layers"),
        WeightRenaming(r"^downsample\.", "encoder.downsample."),
    ]


def register_qwen3_mimi_encoder_weight_mapping() -> bool:
    """Register TF4→TF5 encoder key renames for ``Qwen3TTSTokenizerV2Encoder`` loads."""
    global _QWEN3_MIMI_ENCODER_MAPPING_REGISTERED
    if _QWEN3_MIMI_ENCODER_MAPPING_REGISTERED:
        return True
    try:
        from transformers.conversion_mapping import register_checkpoint_conversion_mapping
    except ImportError:
        return False
    register_checkpoint_conversion_mapping(
        "Qwen3TTSTokenizerV2Encoder",
        qwen3_tf4_mimi_encoder_key_mapping(),
        overwrite=True,
    )
    _QWEN3_MIMI_ENCODER_MAPPING_REGISTERED = True
    return True


def apply_qwen3_encoder_decoder_null() -> bool:
    """
    Ensure ``Qwen3TTSTokenizerV2Encoder`` drops TF5 Mimi decoder modules.

    Upstream nulled ``upsample`` / ``decoder_transformer`` / ``decoder``; on
    transformers 5.x only ``decoder`` remains assignable. Runtime patch covers
    installs that have not re-run the source installer patch yet.
    """
    global _QWEN3_ENCODER_DECODER_NULL_APPLIED
    if _QWEN3_ENCODER_DECODER_NULL_APPLIED:
        return True
    try:
        from transformers import MimiModel
        from qwen_tts.core.tokenizer_12hz.modeling_qwen3_tts_tokenizer_v2 import (
            Qwen3TTSTokenizerV2Encoder,
        )
    except ImportError:
        return False

    if getattr(Qwen3TTSTokenizerV2Encoder, "_ogs_decoder_null", False):
        _QWEN3_ENCODER_DECODER_NULL_APPLIED = True
        return True

    def _init(self, config):  # noqa: ANN001
        MimiModel.__init__(self, config)
        self.config = config
        self.decoder = None
        self.post_init()

    Qwen3TTSTokenizerV2Encoder.__init__ = _init  # type: ignore[method-assign]
    Qwen3TTSTokenizerV2Encoder._ogs_decoder_null = True  # type: ignore[attr-defined]
    _QWEN3_ENCODER_DECODER_NULL_APPLIED = True
    return True


def _iter_nn_module_roots(obj: Any) -> list[Any]:
    """Collect ``nn.Module`` roots from a Qwen3TTSModel wrapper or raw module."""
    roots: list[Any] = []
    seen: set[int] = set()

    def add(mod: Any) -> None:
        if mod is None or not hasattr(mod, "named_modules"):
            return
        mid = id(mod)
        if mid in seen:
            return
        seen.add(mid)
        roots.append(mod)

    add(obj)
    model = getattr(obj, "model", None)
    add(model)
    if model is not None:
        st = getattr(model, "speech_tokenizer", None)
        if st is not None:
            add(getattr(st, "model", None))
            add(st)
    return roots


def _recompute_rotary_inv_freq(mod: Any) -> tuple[Any, float] | None:
    """Return ``(inv_freq, attention_scaling)`` for a rotary module, or None."""
    import torch

    config = getattr(mod, "config", None)
    if config is None:
        return None

    device = None
    inv = getattr(mod, "inv_freq", None)
    if isinstance(inv, torch.Tensor):
        device = inv.device

    rope_init_fn = getattr(mod, "rope_init_fn", None)
    if callable(rope_init_fn):
        inv_freq, attention_scaling = rope_init_fn(config, device)
        return inv_freq, float(attention_scaling)

    compute = getattr(mod, "compute_default_rope_parameters", None)
    if callable(compute):
        inv_freq, attention_scaling = compute(config)
        return inv_freq, float(attention_scaling)

    # Last resort: global default RoPE (Qwen / Mimi-safe).
    inv_freq, attention_scaling = _compute_default_rope_parameters(config, device=device)
    return inv_freq, float(attention_scaling)


def reinit_qwen3_rotary_embeddings(obj: Any) -> int:
    """
    Recompute non-persistent ``inv_freq`` buffers after ``from_pretrained``.

    Transformers 5.27.1 materialization leaves ``register_buffer(..., persistent=False)``
    rotary buffers as zeros / NaN / garbage (CPU often NaN). Fresh ``rope_init_fn``
    values are correct. Without this, talker sampling collapses to a tiny
    text-independent codec sequence ("Thank you.").
    """
    import torch

    fixed = 0
    for root in _iter_nn_module_roots(obj):
        for _name, mod in root.named_modules():
            inv = getattr(mod, "inv_freq", None)
            if not isinstance(inv, torch.Tensor):
                continue
            recomputed = _recompute_rotary_inv_freq(mod)
            if recomputed is None:
                continue
            inv_freq, attention_scaling = recomputed
            inv_freq = inv_freq.to(device=inv.device, dtype=torch.float32)
            with torch.no_grad():
                if tuple(inv.shape) != tuple(inv_freq.shape):
                    mod.register_buffer("inv_freq", inv_freq, persistent=False)
                else:
                    mod.inv_freq.copy_(inv_freq.to(dtype=mod.inv_freq.dtype))
                original = getattr(mod, "original_inv_freq", None)
                if isinstance(original, torch.Tensor):
                    if tuple(original.shape) != tuple(inv_freq.shape):
                        if hasattr(mod, "register_buffer"):
                            mod.register_buffer("original_inv_freq", inv_freq.clone(), persistent=False)
                        else:
                            mod.original_inv_freq = inv_freq.clone()
                    else:
                        original.copy_(inv_freq.to(dtype=original.dtype))
                elif hasattr(mod, "original_inv_freq"):
                    mod.original_inv_freq = mod.inv_freq
            if hasattr(mod, "attention_scaling"):
                mod.attention_scaling = attention_scaling
            fixed += 1
    return fixed


def _alias_cache_kwarg_on_forward(cls: type) -> bool:
    """Wrap ``cls.forward`` so transformers 5 ``cache=`` maps to ``past_key_values``."""
    if getattr(cls, "_ogs_cache_alias", False):
        return False
    orig = cls.forward

    @functools.wraps(orig)
    def forward(self, *args: Any, **kwargs: Any):  # noqa: ANN001
        if "cache" in kwargs:
            cache = kwargs.pop("cache")
            if kwargs.get("past_key_values") is None:
                kwargs["past_key_values"] = cache
        return orig(self, *args, **kwargs)

    cls.forward = forward  # type: ignore[method-assign]
    cls._ogs_cache_alias = True  # type: ignore[attr-defined]
    return True


def apply_qwen3_transformers_cache_alias() -> int:
    """
    Alias transformers 5.27 ``cache=`` onto Qwen's ``past_key_values`` forwards.

    ``GenerationMixin.prepare_inputs_for_generation`` passes ``cache=DynamicCache``.
    Qwen3-TTS 0.1.1 still declares ``past_key_values`` only, so without this alias
    every decode step allocates an empty cache and generation ends in ~3–5 codec
    frames (~0.24s "Thank you.") regardless of input text.
    """
    global _QWEN3_CACHE_ALIAS_APPLIED
    if _QWEN3_CACHE_ALIAS_APPLIED:
        return 0
    try:
        from qwen_tts.core.models.modeling_qwen3_tts import (
            Qwen3TTSTalkerCodePredictorModel,
            Qwen3TTSTalkerCodePredictorModelForConditionalGeneration,
            Qwen3TTSTalkerForConditionalGeneration,
            Qwen3TTSTalkerModel,
        )
    except ImportError:
        return 0

    patched = 0
    for cls in (
        Qwen3TTSTalkerForConditionalGeneration,
        Qwen3TTSTalkerModel,
        Qwen3TTSTalkerCodePredictorModelForConditionalGeneration,
        Qwen3TTSTalkerCodePredictorModel,
    ):
        if _alias_cache_kwarg_on_forward(cls):
            patched += 1

    # Speech-tokenizer decoder also uses past_key_values-style forwards under TF5 generate.
    try:
        from qwen_tts.core.tokenizer_12hz.modeling_qwen3_tts_tokenizer_v2 import (
            Qwen3TTSTokenizerV2DecoderTransformerModel,
            Qwen3TTSTokenizerV2Model,
        )

        for cls in (Qwen3TTSTokenizerV2DecoderTransformerModel, Qwen3TTSTokenizerV2Model):
            if _alias_cache_kwarg_on_forward(cls):
                patched += 1
    except ImportError:
        pass

    _QWEN3_CACHE_ALIAS_APPLIED = patched > 0
    return patched


def prepare_qwen3_runtime() -> None:
    """Call before importing Qwen3 model classes or ``Qwen3TTSModel.from_pretrained``."""
    apply_qwen3_transformers_rope_shim()
    register_qwen3_mimi_encoder_weight_mapping()
    try:
        from .trellis2_runtime import apply_transformers_hf_local_snapshots

        apply_transformers_hf_local_snapshots()
    except ImportError:
        pass
    # Best-effort: succeeds when qwen_tts is already importable; CLI also calls after import.
    apply_qwen3_encoder_decoder_null()
    apply_qwen3_transformers_cache_alias()


def finalize_qwen3_runtime_after_import() -> None:
    """Call after ``import qwen_tts`` so encoder/cache shims apply to the live classes."""
    register_qwen3_mimi_encoder_weight_mapping()
    apply_qwen3_encoder_decoder_null()
    apply_qwen3_transformers_cache_alias()
