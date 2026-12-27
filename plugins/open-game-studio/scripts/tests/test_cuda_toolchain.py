"""CUDA host compiler and C++ standard selection."""

from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills" / "ai-asset-pipeline"
sys.path.insert(0, str(SKILL))

from local_gpu.install import core, cuda_toolchain  # noqa: E402


class CudaToolchainTests(unittest.TestCase):
    def test_cpp20_for_torch_2_14(self) -> None:
        self.assertEqual(cuda_toolchain.cpp_standard_for_torch("2.14.1"), 20)
        self.assertEqual(cuda_toolchain.cpp_standard_for_torch("2.13.0"), 17)

    def test_select_prefers_gcc_13_when_default_too_new(self) -> None:
        with mock.patch("shutil.which") as which:
            which.side_effect = lambda name: {
                "gcc": "/usr/bin/gcc",
                "g++": "/usr/bin/g++",
                "gcc-13": "/usr/bin/gcc-13",
                "g++-13": "/usr/bin/g++-13",
            }.get(name)
            with mock.patch("local_gpu.install.cuda_toolchain._gcc_major", return_value=15):
                picked = cuda_toolchain.select_cuda_host_compiler()
        self.assertEqual(picked, ("/usr/bin/gcc-13", "/usr/bin/g++-13"))

    def test_augment_env_sets_cxx_standard(self) -> None:
        env = cuda_toolchain.augment_cuda_build_env({"PATH": "/bin"}, {"torch": "2.14.1"})
        self.assertIn("-std=c++20", env["CXXFLAGS"])
        self.assertEqual(env["CMAKE_CXX_STANDARD"], "20")

    def test_dao_flash_unsupported_for_torch_2_14(self) -> None:
        py = Path("/venv/bin/python")
        with mock.patch.object(core, "_torch_wheel_tags", return_value=("2.14", "cu124", "cp311")):
            self.assertFalse(core._dao_flash_attn_wheel_torch_supported(py, {}))


class PinResolveSmokeTests(unittest.TestCase):
    @unittest.skipUnless(
        os.environ.get("OGS_VERIFY_PIN_RESOLVE") == "1",
        "set OGS_VERIFY_PIN_RESOLVE=1 for live pip dry-run verification",
    )
    def test_verify_pin_resolve_script_ok(self) -> None:
        script = SKILL / "scripts" / "verify_local_gpu_pin_resolve.py"
        proc = __import__("subprocess").run(
            [sys.executable, str(script)],
            capture_output=True,
            text=True,
            cwd=str(ROOT),
            timeout=600,
        )
        self.assertEqual(proc.returncode, 0, msg=proc.stderr or proc.stdout)


if __name__ == "__main__":
    unittest.main()