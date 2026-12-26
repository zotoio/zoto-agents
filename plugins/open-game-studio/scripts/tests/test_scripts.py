import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def make_test_png(width: int = 32, height: int = 32) -> bytes:
    """Create a valid RGBA PNG in memory using stdlib only."""
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        for x in range(width):
            raw.extend((x * 7 % 256, y * 7 % 256, 180, 255))

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw))) + chunk(b"IEND", b"")


class PluginScriptsTest(unittest.TestCase):
    def test_acestep_rejects_remote_http(self):
        script = ROOT / "skills/audio-and-music/scripts/acestep_client.py"
        res = subprocess.run(
            [sys.executable, str(script), "health"],
            env={"PATH": "", "ACESTEP_API_URL": "http://evil.example:8001"},
            capture_output=True,
            text=True,
        )
        self.assertNotEqual(res.returncode, 0)
        self.assertIn("non-loopback", res.stderr)

    def test_grid_slice_blocks_path_traversal(self):
        script = ROOT / "skills/ai-asset-pipeline/scripts/grid_slice.py"
        with tempfile.TemporaryDirectory() as tmp:
            src_png = Path(tmp) / "sheet.png"
            src_png.write_bytes(make_test_png(64, 64))
            res = subprocess.run(
                [
                    sys.executable,
                    str(script),
                    str(src_png),
                    "-o",
                    tmp,
                    "--grid",
                    "2x2",
                    "--names",
                    "a,../escape,c,d",
                ],
                capture_output=True,
                text=True,
            )
            self.assertNotEqual(res.returncode, 0)
            payload = json.loads(res.stdout)
            self.assertFalse(payload["ok"])
            self.assertIn("Unsafe cell name", payload["error"])

    def test_check_evidence_detects_run_id_mismatch_and_passes_valid(self):
        script = ROOT / "skills/game-director/scripts/check_evidence.py"
        with tempfile.TemporaryDirectory() as tmp:
            proj = Path(tmp)
            cap = proj / "artifacts/captures"
            cap.mkdir(parents=True)
            shot = cap / "desktop-active.png"
            shot.write_bytes(make_test_png(64, 64))
            rep = cap / "desktop-active.json"
            rep.write_text(
                json.dumps(
                    {
                        "id": "desktop-active",
                        "runId": "run-1",
                        "pass": True,
                        "blankCanvas": False,
                        "consoleErrors": 0,
                        "pageErrors": 0,
                    }
                ),
                encoding="utf-8",
            )
            manifest = proj / "artifacts/evidence.json"
            manifest.write_text(
                json.dumps(
                    {
                        "runId": "run-1",
                        "captures": [
                            {
                                "id": "desktop-active",
                                "screenshot": "artifacts/captures/desktop-active.png",
                                "report": "artifacts/captures/desktop-active.json",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            ok = subprocess.run(
                [sys.executable, str(script), str(proj), "--manifest", str(manifest)],
                capture_output=True,
                text=True,
            )
            self.assertEqual(ok.returncode, 0, ok.stderr)

            # Mutate manifest runId -> must fail
            manifest.write_text(
                manifest.read_text(encoding="utf-8").replace("run-1", "run-2"),
                encoding="utf-8",
            )
            bad = subprocess.run(
                [sys.executable, str(script), str(proj), "--manifest", str(manifest)],
                capture_output=True,
                text=True,
            )
            self.assertEqual(bad.returncode, 1)
            self.assertIn("runId", bad.stderr)

    def test_probe_credentials_never_leaks_secret_values(self):
        script = ROOT / "skills/game-director/scripts/probe_credentials.mjs"
        node_bin = shutil.which("node") or "node"
        secret = "sk-super-secret-value-987654321"
        res = subprocess.run(
            [node_bin, str(script)],
            env={"PATH": os.environ.get("PATH", ""), "OPENAI_API_KEY": secret},
            capture_output=True,
            text=True,
        )
        self.assertEqual(res.returncode, 0)
        self.assertIn("OPENAI_API_KEY=SET", res.stdout)
        self.assertIn("BUTLER_API_KEY=MISSING", res.stdout)
        self.assertNotIn(secret, res.stdout)
        self.assertNotIn(secret, res.stderr)


if __name__ == "__main__":
    unittest.main()
