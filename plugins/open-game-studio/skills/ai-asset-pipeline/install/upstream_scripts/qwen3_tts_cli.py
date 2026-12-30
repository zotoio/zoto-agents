#!/usr/bin/env python3
"""Qwen3-TTS CustomVoice CLI (qwen_tts.Qwen3TTSModel.generate_custom_voice)."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

_SKILL_DIR = Path(__file__).resolve().parents[2]
if str(_SKILL_DIR) not in sys.path:
    sys.path.insert(0, str(_SKILL_DIR))

from local_gpu.upstream.qwen3_runtime import (  # noqa: E402
    finalize_qwen3_runtime_after_import,
    prepare_qwen3_runtime,
    reinit_qwen3_rotary_embeddings,
)

prepare_qwen3_runtime()

import soundfile as sf
import torch
from qwen_tts import Qwen3TTSModel

finalize_qwen3_runtime_after_import()


def _resolve_model(default: str) -> str:
    env = os.environ.get("OGS_QWEN3_MODEL")
    if env and os.path.isdir(os.path.expanduser(env)):
        return os.path.expanduser(env)
    root = os.environ.get("OGS_LOCAL_GPU_ROOT")
    if root:
        local = os.path.join(root, "models", "qwen3_tts", "Qwen3-TTS-12Hz-0.6B-CustomVoice")
        if os.path.isdir(local):
            return local
    return env or default


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--text", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--seed", type=int, default=0)
    p.add_argument("--speaker", default=os.environ.get("OGS_QWEN3_SPEAKER", "Ryan"))
    p.add_argument("--language", default=os.environ.get("OGS_QWEN3_LANGUAGE", "English"))
    p.add_argument("--model", default="auto")
    args = p.parse_args()

    torch.manual_seed(args.seed)
    model_id = _resolve_model("Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice") if args.model == "auto" else args.model
    if os.path.isdir(os.path.expanduser(model_id)):
        os.environ.setdefault("HF_HUB_OFFLINE", "1")
    device = os.environ.get("OGS_QWEN3_DEVICE", "cuda:0")
    dtype_name = os.environ.get("OGS_QWEN3_DTYPE", "bfloat16")
    dtype = getattr(torch, dtype_name, torch.bfloat16)
    tts = Qwen3TTSModel.from_pretrained(
        model_id,
        device_map=device,
        dtype=dtype,
        attn_implementation=os.environ.get("OGS_QWEN3_ATTN", "sdpa"),
    )
    # transformers 5.27: non-persistent rotary inv_freq lost/NaN after materialization;
    # finalize_qwen3_runtime_after_import also aliases generate's cache= → past_key_values.
    reinit_qwen3_rotary_embeddings(tts)
    wavs, sr = tts.generate_custom_voice(
        text=args.text,
        language=args.language,
        speaker=args.speaker,
        instruct="",
    )
    sf.write(args.output, wavs[0], sr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())