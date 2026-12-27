"""Unit tests for local-GPU validators, cache identity, and contact sheets."""

from __future__ import annotations

import json
import struct
import sys
import tempfile
import unittest
import wave
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills/ai-asset-pipeline"
sys.path.insert(0, str(SKILL))

from local_gpu.cache import StageCache, file_content_id, pin_fingerprint, stable_hash  # noqa: E402
from local_gpu.manifest import load_manifest
from local_gpu.paths import path_is_inside_root
from local_gpu.runner import build_contact_sheet, stage_cache_fingerprint  # noqa: E402
from local_gpu.validators import glb_triangle_count, validate_wav_loudness  # noqa: E402

MCP_DIR = SKILL / "mcp"
sys.path.insert(0, str(MCP_DIR))
from security import assert_project_path  # noqa: E402


def _write_png(path: Path, width: int, height: int, rgb: tuple[int, int, int]) -> None:
    raw = bytearray()
    r, g, b = rgb
    for _y in range(height):
        raw.append(0)
        for _x in range(width):
            raw.extend((r, g, b, 255))

    def chunk(tag: bytes, payload: bytes) -> bytes:
        crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw))) + chunk(b"IEND", b"")
    )


def _write_glb_indexed_quad(path: Path) -> None:
    """Minimal GLB: one indexed triangle mesh (quad = 2 tris, 4 positions, 6 indices)."""
    doc = {
        "asset": {"version": "2.0"},
        "buffers": [{"byteLength": 72}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": 48, "target": 34962},
            {"buffer": 0, "byteOffset": 48, "byteLength": 24, "target": 34963},
        ],
        "accessors": [
            {
                "bufferView": 0,
                "componentType": 5126,
                "count": 4,
                "type": "VEC3",
                "max": [1, 1, 0],
                "min": [0, 0, 0],
            },
            {"bufferView": 1, "componentType": 5123, "count": 6, "type": "SCALAR"},
        ],
        "meshes": [
            {
                "primitives": [
                    {"attributes": {"POSITION": 0}, "indices": 1, "mode": 4},
                ]
            }
        ],
    }
    json_bytes = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4:
        json_bytes += b" "
    # 4× VEC3 float32 + 6× uint16 indices (padded to 4)
    positions = struct.pack("<12f", 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0)
    indices = struct.pack("<6H", 0, 1, 2, 0, 2, 3)
    bin_chunk = positions + indices
    while len(bin_chunk) % 4:
        bin_chunk += b"\x00"
    doc["buffers"][0]["byteLength"] = len(bin_chunk)
    json_bytes = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4:
        json_bytes += b" "

    total = 12 + 8 + len(json_bytes) + 8 + len(bin_chunk)
    glb = bytearray()
    glb += b"glTF"
    glb += struct.pack("<I", 2)
    glb += struct.pack("<I", total)
    glb += struct.pack("<I", len(json_bytes))
    glb += b"JSON"
    glb += json_bytes
    glb += struct.pack("<I", len(bin_chunk))
    glb += b"BIN\x00"
    glb += bin_chunk
    path.write_bytes(glb)


class WavLoudnessTests(unittest.TestCase):
    def test_loud_pcm16_not_flagged(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "loud.wav"
            with wave.open(str(path), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(16000)
                # Near full-scale 16-bit tone samples
                frames = b"".join(struct.pack("<h", 20000 if i % 2 == 0 else -20000) for i in range(800))
                wf.writeframes(frames)
            self.assertEqual(validate_wav_loudness(path, -14.0), [])

    def test_silent_pcm16_flagged(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "quiet.wav"
            with wave.open(str(path), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(16000)
                wf.writeframes(b"\x00\x00" * 800)
            self.assertIn("audio_too_quiet", validate_wav_loudness(path, -14.0))


class GlbTriangleTests(unittest.TestCase):
    def test_indexed_quad_counts_two_triangles(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "quad.glb"
            _write_glb_indexed_quad(path)
            self.assertEqual(glb_triangle_count(path), 2)


class CacheFingerprintTests(unittest.TestCase):
    def _fp(self, *, item, **kwargs):
        defaults = {
            "project_root": Path("/workspace/game"),
            "batch_id": "b",
            "stage": "concept_art",
            "inputs": {},
            "manifest": {"seed": 1, "preferences": {}, "budgets": {}, "studio": {}},
            "pins": {"review_date": "2026-12-26", "tools": {"trellis2": {"commit": "abc"}}},
            "mock": False,
            "dry_run": False,
        }
        defaults.update(kwargs)
        defaults["item"] = item
        return stage_cache_fingerprint(**defaults)

    def test_prompt_change_invalidates_key(self):
        item_a = {"id": "hero", "kind": "concept", "prompts": {"concept": "red"}}
        item_b = {"id": "hero", "kind": "concept", "prompts": {"concept": "blue"}}
        self.assertNotEqual(stable_hash(self._fp(item=item_a)), stable_hash(self._fp(item=item_b)))

    def test_existing_replacement_invalidates_key(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "game"
            root.mkdir()
            audio_a = root / "a.wav"
            audio_b = root / "b.wav"
            audio_a.write_bytes(b"aaa")
            audio_b.write_bytes(b"bbb")
            item_a = {
                "id": "hero",
                "kind": "voice",
                "prompts": {},
                "existing": {"audio": "a.wav"},
            }
            item_b = {
                "id": "hero",
                "kind": "voice",
                "prompts": {},
                "existing": {"audio": "b.wav"},
            }
            self.assertNotEqual(
                stable_hash(self._fp(project_root=root, item=item_a, stage="voice")),
                stable_hash(self._fp(project_root=root, item=item_b, stage="voice")),
            )

    def test_mock_mode_separated_from_real(self):
        item = {"id": "hero", "kind": "concept", "prompts": {"concept": "red"}}
        pins = {"review_date": "2026-12-26"}
        self.assertNotEqual(
            stable_hash(self._fp(item=item, pins=pins, mock=True)),
            stable_hash(self._fp(item=item, pins=pins, mock=False)),
        )
        self.assertIn("review_date", pin_fingerprint(pins))

    def test_file_content_id_changes_with_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "a.bin"
            p.write_bytes(b"one")
            a = file_content_id(str(p))
            p.write_bytes(b"two")
            b = file_content_id(str(p))
            self.assertNotEqual(a["sha256_16"], b["sha256_16"])


class ProjectPathTests(unittest.TestCase):
    def test_sibling_directory_not_inside_prefix_trap(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "game"
            root.mkdir()
            sibling = Path(tmp) / "game-other" / "manifest.json"
            sibling.parent.mkdir()
            sibling.write_text("{}", encoding="utf-8")
            evil = f"../game-other/manifest.json"
            self.assertFalse(path_is_inside_root(sibling.resolve(), root.resolve()))
            with self.assertRaises(PermissionError):
                assert_project_path(root, evil)

    def test_manifest_rejects_output_outside_root(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "game"
            root.mkdir()
            manifest = root / "batch.json"
            manifest.write_text(
                json.dumps(
                    {
                        "version": 1,
                        "output_dir": "../game-other/out",
                        "items": [{"id": "hero", "kind": "concept"}],
                    }
                ),
                encoding="utf-8",
            )
            with self.assertRaises(ValueError):
                load_manifest(manifest, root)


class ContactSheetTests(unittest.TestCase):
    def test_composites_colored_pixels(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            red = root / "red.png"
            blue = root / "blue.png"
            _write_png(red, 8, 8, (255, 0, 0))
            _write_png(blue, 8, 8, (0, 0, 255))
            out = root / "sheet.png"
            build_contact_sheet([red, blue], out)
            data = out.read_bytes()
            self.assertTrue(data.startswith(b"\x89PNG"))
            # Decompress IDAT and ensure non-background red/blue appear.
            pos = 8
            idat = bytearray()
            while pos + 8 <= len(data):
                length = struct.unpack(">I", data[pos : pos + 4])[0]
                tag = data[pos + 4 : pos + 8]
                payload = data[pos + 8 : pos + 8 + length]
                pos += 12 + length
                if tag == b"IDAT":
                    idat.extend(payload)
                elif tag == b"IEND":
                    break
            raw = zlib.decompress(bytes(idat))
            self.assertIn(b"\xff\x00\x00\xff", raw)
            self.assertIn(b"\x00\x00\xff\xff", raw)


class StageCachePutGetTests(unittest.TestCase):
    def test_put_get_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache = StageCache(Path(tmp) / "cache")
            src = Path(tmp) / "art.png"
            _write_png(src, 4, 4, (10, 20, 30))
            key = cache.fingerprint_key({"x": 1})
            cache.put(key, src, {"mock": True})
            hit = cache.get(key)
            self.assertIsNotNone(hit)
            assert hit is not None
            self.assertEqual(hit.read_bytes(), src.read_bytes())


if __name__ == "__main__":
    unittest.main()
