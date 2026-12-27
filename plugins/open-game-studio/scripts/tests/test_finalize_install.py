"""finalize_tool_install pin verification (offline)."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills" / "ai-asset-pipeline"
sys.path.insert(0, str(SKILL))

from local_gpu.install import core  # noqa: E402


class FinalizeInstallTests(unittest.TestCase):
    def test_expected_pinned_versions_merge_stack_and_constraints(self) -> None:
        pins = {
            "kimodo_python_stack": {
                "torch": "2.14.1",
                "torchvision": "0.29.1",
                "transformers": "5.27.1",
            },
        }
        expected = core._expected_pinned_versions("kimodo", pins)
        self.assertEqual(expected["torch"], "2.14.1")
        self.assertEqual(expected["transformers"], "5.27.1")

    def test_finalize_raises_on_pin_mismatch(self) -> None:
        py = Path("/fake/venv/bin/python")
        with mock.patch.object(core, "apply_install_constraints"), mock.patch.object(
            core, "pytorch_stack", return_value={}
        ), mock.patch.object(
            core, "_expected_pinned_versions", return_value={"filelock": "4.7.0"}
        ), mock.patch.object(core, "_pip_show_version", return_value="4.6.1"), mock.patch(
            "subprocess.run", return_value=mock.Mock(returncode=0, stdout="", stderr="")
        ):
            with self.assertRaises(core.ToolFinalizeError):
                core.finalize_tool_install(py, "kimodo", {}, root=Path("/tmp/root"))


if __name__ == "__main__":
    unittest.main()