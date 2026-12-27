"""Prefer existing assets, procedural placeholders, and CC0 motion."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from ..manifest import resolve_existing
from .base import AdapterContext, StageOutput, StageAdapter


class NoOpAdapter:
    def __init__(self, stage: str) -> None:
        self.name = stage

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput:
        return StageOutput(ok=True, skipped=True, skip_reason=f"unknown_stage:{self.name}")


def try_existing_image(ctx: AdapterContext) -> StageOutput | None:
    if not ctx.prefs.get("prefer_existing_assets", True):
        return None
    existing = resolve_existing(ctx.project_root, ctx.item)
    if "image" in existing:
        return StageOutput(ok=True, artifact=existing["image"], skipped=True, skip_reason="existing_image")
    style = ctx.item.get("style_ref")
    if style:
        p = (ctx.project_root / style).resolve()
        if p.is_file():
            return StageOutput(ok=True, artifact=p, skipped=True, skip_reason="style_ref")
    return None


def try_existing_glb(ctx: AdapterContext) -> StageOutput | None:
    if not ctx.prefs.get("prefer_existing_assets", True):
        return None
    existing = resolve_existing(ctx.project_root, ctx.item)
    if "glb" in existing:
        return StageOutput(ok=True, artifact=existing["glb"], skipped=True, skip_reason="existing_glb")
    return None


def try_existing_audio(ctx: AdapterContext, key: str = "audio") -> StageOutput | None:
    if not ctx.prefs.get("prefer_existing_assets", True):
        return None
    existing = resolve_existing(ctx.project_root, ctx.item)
    if key in existing:
        return StageOutput(ok=True, artifact=existing[key], skipped=True, skip_reason=f"existing_{key}")
    return None


def try_mesh2motion_cc0(ctx: AdapterContext) -> StageOutput | None:
    if not ctx.prefs.get("prefer_mesh2motion_cc0_motion", True):
        return None
    existing = resolve_existing(ctx.project_root, ctx.item)
    if "animation_clip" in existing:
        return StageOutput(
            ok=True,
            artifact=existing["animation_clip"],
            skipped=True,
            skip_reason="mesh2motion_cc0_clip",
        )
    return None


def mock_fixture(ctx: AdapterContext, name: str, ext: str) -> Path:
    pkg = Path(__file__).resolve().parents[1]
    fix = pkg / "fixtures" / name
    if fix.is_file():
        return fix
    out = ctx.work_dir / f"{ctx.item['id']}_{ctx.stage}{ext}"
    if ext == ".png":
        out.write_bytes(_minimal_png())
    elif ext == ".glb":
        out.write_bytes(_minimal_glb())
    elif ext == ".wav":
        out.write_bytes(_minimal_wav())
    else:
        out.write_text("mock", encoding="utf-8")
    return out


def _minimal_png() -> bytes:
    import zlib
    import struct

    w, h = 8, 8
    raw = b"".join(b"\x00" + bytes([0, 128, 255, 255]) * w for _ in range(h))

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def _minimal_glb() -> bytes:
    import json
    import struct

    gltf = {
        "asset": {"version": "2.0"},
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [
            {
                "primitives": [
                    {
                        "attributes": {"POSITION": 0},
                        "indices": 1,
                    }
                ]
            }
        ],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3"},
            {"bufferView": 0, "componentType": 5123, "count": 3, "type": "SCALAR"},
        ],
        "bufferViews": [{"buffer": 0, "byteLength": 36}],
        "buffers": [{"byteLength": 36}],
    }
    j = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    j_pad = j + b" " * ((4 - len(j) % 4) % 4)
    bin_pad = b"\x00" * 36
    body = struct.pack("<I", len(j_pad)) + b"JSON" + j_pad + struct.pack("<I", len(bin_pad)) + b"BIN\x00" + bin_pad
    return struct.pack("<4sII", b"glTF", 2, 12 + len(body)) + body


def _minimal_wav() -> bytes:
    import struct
    import wave
    from io import BytesIO

    buf = BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(b"\x00\xf0" * 800)
    return buf.getvalue()