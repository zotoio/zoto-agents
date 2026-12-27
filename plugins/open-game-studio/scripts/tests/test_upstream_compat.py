"""Reproducible upstream patches for OSV-clean stacks (offline)."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills" / "ai-asset-pipeline"
sys.path.insert(0, str(SKILL))

from local_gpu.install.upstream_compat import (  # noqa: E402
    patch_kimodo_repo,
    patch_qwen3_tts_repo,
    patch_stable_audio3_repo,
)


class UpstreamCompatTests(unittest.TestCase):
    def test_qwen_check_model_inputs_decorator(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            model_dir = root / "qwen_tts" / "core" / "tokenizer_12hz"
            model_dir.mkdir(parents=True)
            model_py = model_dir / "modeling_qwen3_tts_tokenizer_v2.py"
            model_py.write_text("    @check_model_inputs()\n    def forward(self):\n        pass\n")
            (root / "pyproject.toml").write_text('dependencies = ["transformers==4.57.3"]\n')
            patch_qwen3_tts_repo(root)
            self.assertIn("@check_model_inputs\n", model_py.read_text())
            self.assertIn("transformers>=5.27.1", (root / "pyproject.toml").read_text())

    def test_stable_audio_torch_pins_relaxed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            pyproject = root / "pyproject.toml"
            pyproject.write_text(
                'dependencies = ["torch==2.7.1", "torchaudio==2.7.1"]\n',
                encoding="utf-8",
            )
            patch_stable_audio3_repo(root)
            text = pyproject.read_text()
            self.assertIn("torch>=2.14.1", text)
            self.assertIn("torchaudio>=2.11.0", text)

    def test_kimodo_transformers_metadata(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "pyproject.toml").write_text('dependencies = ["transformers==5.1.0"]\n')
            patch_kimodo_repo(root)
            self.assertIn("transformers>=5.27.1", (root / "pyproject.toml").read_text())


if __name__ == "__main__":
    unittest.main()