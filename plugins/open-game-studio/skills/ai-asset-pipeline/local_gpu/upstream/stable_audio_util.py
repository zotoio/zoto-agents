"""Stable Audio 3 WAV export helpers (testable without loading the full model)."""

from __future__ import annotations

import wave
from typing import Any, TYPE_CHECKING

if TYPE_CHECKING:
    import torch


def stable_audio_sample_rate(model: Any, model_config: dict | None = None) -> int:
    """Resolve sample rate from StableAudioModel wrapper or inner diffusion model."""
    for obj in (model, getattr(model, "model", None)):
        if obj is None:
            continue
        sr = getattr(obj, "sample_rate", None)
        if sr is not None:
            return int(sr)
    if model_config:
        sr = model_config.get("sample_rate")
        if sr is not None:
            return int(sr)
    raise AttributeError("could not resolve Stable Audio sample_rate")


def audio_tensor_for_save(audio: Any) -> "torch.Tensor":
    import torch

    tensor = audio
    if isinstance(tensor, (list, tuple)):
        tensor = tensor[0]
    if hasattr(tensor, "detach"):
        tensor = tensor.detach()
    if hasattr(tensor, "cpu"):
        tensor = tensor.cpu()
    if not isinstance(tensor, torch.Tensor):
        raise TypeError(f"unexpected audio type: {type(tensor)!r}")
    if tensor.dim() == 3:
        tensor = tensor.squeeze(0)
    elif tensor.dim() == 1:
        tensor = tensor.unsqueeze(0)
    if tensor.dim() != 2:
        raise ValueError(f"expected 2D audio tensor (channels, samples), got shape {tuple(tensor.shape)}")
    return tensor.float()


def write_pcm16_wav(path: str | Any, tensor: "torch.Tensor", sample_rate: int) -> None:
    """Write a validator-friendly 16-bit PCM WAV (pipeline rejects float32 WAV)."""
    import torch
    from pathlib import Path

    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    clamped = tensor.clamp(-1.0, 1.0)
    if clamped.dim() != 2:
        raise ValueError("tensor must be (channels, samples)")
    channels, _n_frames = clamped.shape
    pcm = (clamped * 32767.0).round().to(torch.int16)
    interleaved = pcm.transpose(0, 1).contiguous().numpy().tobytes()
    with wave.open(str(out), "wb") as wf:
        wf.setnchannels(int(channels))
        wf.setsampwidth(2)
        wf.setframerate(int(sample_rate))
        wf.writeframes(interleaved)