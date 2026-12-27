"""CRUX memories scaffolding tests for the D20 repository."""

from __future__ import annotations

import json
import subprocess
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
INDEX_SCRIPT = Path(
    "/home/ubuntu/.cursor/plugins/cache/zoto-agents/82949307/"
    "5cae606e6b51471a941a1a783dd9b320c01b5e6b/skills/"
    "crux-skill-memory-index/scripts/memory-index.py"
)


class TestCruxMemories(unittest.TestCase):
    def setUp(self) -> None:
        self.assertTrue(REPO.is_dir())

    def test_crux_version_pin(self) -> None:
        data = json.loads((REPO / ".crux" / "crux.json").read_text(encoding="utf-8"))
        self.assertEqual(data.get("version"), "2.11.8")

    def test_memories_enabled(self) -> None:
        raw = json.loads((REPO / ".crux" / "crux-memories.json").read_text(encoding="utf-8"))
        flags = {k: v for block in raw.get("flags", []) for k, v in block.items()}
        self.assertEqual(flags.get("enableMemories"), "true")

    def test_seeded_memory_files(self) -> None:
        cases = [
            (
                REPO / "memories" / "core" / "d20-inception-spec-handoff.memory.md",
                'id: "1ffb7b9"',
            ),
            (
                REPO
                / "memories"
                / "learning"
                / "d20-dependency-security-gpu-stack.memory.md",
                'id: "8e010c7"',
            ),
        ]
        for path, mem_id in cases:
            text = path.read_text(encoding="utf-8")
            self.assertTrue(text.startswith("---\n"), path.name)
            self.assertIn(mem_id, text)

    def test_memory_index_lists_seeded_memories(self) -> None:
        committed_index = (REPO / ".crux" / "memory-index.yml").read_text(encoding="utf-8")
        self.assertIn("d20-inception-spec-handoff", committed_index)
        self.assertIn("d20-dependency-security-gpu-stack", committed_index)

        if not INDEX_SCRIPT.is_file():
            self.skipTest("CRUX plugin memory-index script not available in this environment")

        cfg = json.loads((REPO / ".crux" / "crux-memories.json").read_text(encoding="utf-8"))
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            tmp_index = tmp_path / "memory-index.yml"
            tmp_cfg = tmp_path / "crux-memories.json"
            cfg["cruxMemories"]["storage"]["indexFile"] = str(tmp_index)
            tmp_cfg.write_text(json.dumps(cfg, indent=2), encoding="utf-8")

            subprocess.run(
                ["/usr/bin/python3", str(INDEX_SCRIPT), "--config", str(tmp_cfg)],
                cwd=REPO,
                check=True,
                capture_output=True,
                text=True,
            )
            index_text = tmp_index.read_text(encoding="utf-8")
            self.assertIn("d20-inception-spec-handoff", index_text)
            self.assertIn("d20-dependency-security-gpu-stack", index_text)
            self.assertIn("Zoto Spec System", index_text)
            self.assertIn("PyTorch", index_text)

    def test_crux_spec_present(self) -> None:
        crux = REPO / "CRUX.md"
        self.assertTrue(crux.is_file())
        self.assertIn("version: 2.11.8", crux.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()