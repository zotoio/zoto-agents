"""Lightweight artifact validation (deterministic, no LLM)."""

from __future__ import annotations

import array
import json
import struct
import wave
from pathlib import Path
from typing import Any


def _primitive_triangle_count(prim: dict[str, Any], accessors: list[dict[str, Any]]) -> int:
    """Count triangles for one glTF primitive, preferring the index accessor when present."""
    mode = int(prim.get("mode", 4))  # 4 = TRIANGLES (glTF default)
    if mode not in {4, 5, 6}:
        return 0

    if "indices" in prim:
        count = int(accessors[prim["indices"]].get("count", 0))
    else:
        attrs = prim.get("attributes") or {}
        if "POSITION" not in attrs:
            return 0
        count = int(accessors[attrs["POSITION"]].get("count", 0))

    if mode == 4:  # TRIANGLES
        return count // 3
    # TRIANGLE_STRIP / TRIANGLE_FAN
    return max(0, count - 2)


def glb_triangle_count(glb_path: Path) -> int | None:
    data = glb_path.read_bytes()
    if len(data) < 12 or data[:4] != b"glTF":
        return None
    off = 12
    json_len = struct.unpack_from("<I", data, off)[0]
    off += 8
    chunk = data[off : off + json_len]
    try:
        doc = json.loads(chunk.decode("utf-8"))
    except json.JSONDecodeError:
        return None
    accessors = doc.get("accessors") or []
    total = 0
    for mesh in doc.get("meshes") or []:
        for prim in mesh.get("primitives") or []:
            total += _primitive_triangle_count(prim, accessors)
    return total


def validate_glb_budget(glb_path: Path, max_tris: int) -> list[str]:
    issues: list[str] = []
    tris = glb_triangle_count(glb_path)
    if tris is None:
        issues.append("unreadable_glb")
        return issues
    if tris > max_tris:
        issues.append(f"tri_budget_exceeded:{tris}>{max_tris}")
    return issues


def _pcm_peak_normalized(frames: bytes, sample_width: int, n_channels: int) -> float:
    """Return peak amplitude in [0, 1] after decoding PCM sample width."""
    if not frames or sample_width < 1 or n_channels < 1:
        return 0.0

    if sample_width == 1:
        # WAV 8-bit PCM is unsigned; center at 128.
        peak = max(abs(b - 128) for b in frames) if frames else 0
        return peak / 127.0

    if sample_width == 2:
        samples = array.array("h")
        samples.frombytes(frames[: len(frames) - (len(frames) % 2)])
        if not samples:
            return 0.0
        return max(abs(s) for s in samples) / 32767.0

    if sample_width == 4:
        samples = array.array("i")
        samples.frombytes(frames[: len(frames) - (len(frames) % 4)])
        if not samples:
            return 0.0
        return max(abs(s) for s in samples) / 2147483647.0

    if sample_width == 3:
        peak = 0
        step = 3 * max(1, n_channels)
        for i in range(0, len(frames) - 2, step):
            # Little-endian signed 24-bit
            b0, b1, b2 = frames[i], frames[i + 1], frames[i + 2]
            val = b0 | (b1 << 8) | (b2 << 16)
            if val & 0x800000:
                val -= 0x1000000
            peak = max(peak, abs(val))
        return peak / 8388607.0

    return 0.0


def validate_wav_loudness(wav_path: Path, target_lufs: float) -> list[str]:
    """Gate empty / near-silent WAVs. `target_lufs` reserved for future LUFS metering."""
    _ = target_lufs
    issues: list[str] = []
    try:
        with wave.open(str(wav_path), "rb") as wf:
            if wf.getcomptype() not in ("NONE",):
                issues.append("invalid_wav")
                return issues
            frames = wf.readframes(wf.getnframes())
            if not frames:
                issues.append("empty_audio")
                return issues
            peak = _pcm_peak_normalized(frames, wf.getsampwidth(), wf.getnchannels())
            # ~ -40 dBFS peak floor — rejects near-silent renders without false-failing normal SFX.
            if peak < 0.01:
                issues.append("audio_too_quiet")
    except wave.Error:
        issues.append("invalid_wav")
    return issues


def merge_issues(*groups: list[str]) -> list[str]:
    out: list[str] = []
    for g in groups:
        out.extend(g)
    return out


def validation_report(**sections: Any) -> dict[str, Any]:
    return {"validation": sections}
