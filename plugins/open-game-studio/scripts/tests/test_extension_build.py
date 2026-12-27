"""CUDA extension C++ standard patching."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills" / "ai-asset-pipeline"
sys.path.insert(0, str(SKILL))

from local_gpu.install.extension_build import patch_extension_tree_for_torch  # noqa: E402


class ExtensionBuildPatchTests(unittest.TestCase):
    def test_patches_cxx17_to_cxx20_in_setup_py(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            setup = root / "setup.py"
            setup.write_text('cxx_flags += ["-std=c++17"]\n', encoding="utf-8")
            patch_extension_tree_for_torch(root, "2.14.1")
            self.assertIn("c++20", setup.read_text(encoding="utf-8"))
            self.assertNotIn("c++17", setup.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()