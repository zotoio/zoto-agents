"""Regression tests for the local-GPU installer (venv reuse, companions, isolation)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills/ai-asset-pipeline"
sys.path.insert(0, str(SKILL))

from local_gpu.install import core  # noqa: E402
from local_gpu.install.python_runtime import create_venv  # noqa: E402
from local_gpu.model_catalog import (  # noqa: E402
    load_pins,
    trellis2_companion_legacy_path,
    trellis2_companion_runtime_path,
)


def _fake_python(path: Path, version_xy: str) -> Path:
    """Minimal interpreter stub (no ensurepip / python3-venv required)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "#!/bin/sh\n"
        'if [ "$1" = "-c" ]; then\n'
        '  case "$2" in\n'
        f'    *version_info*) echo "{version_xy}"; exit 0 ;;\n'
        f'    *sys.executable*) echo "{path}"; exit 0 ;;\n'
        "  esac\n"
        "  exit 0\n"
        "fi\n"
        "exit 0\n",
        encoding="utf-8",
    )
    path.chmod(0o755)
    return path


def _fake_venv(venv: Path, version_xy: str) -> Path:
    return _fake_python(venv / "bin" / "python", version_xy)


class VenvReuseTests(unittest.TestCase):
    def test_existing_venv_same_xy_different_path_is_reused(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            venv = root / "venvs" / "_bootstrap"
            py_out = _fake_venv(venv, "3.11")
            alt = _fake_python(root / "alt-python", "3.11")

            # Old buggy behaviour compared sys.executable paths and would raise here.
            reused = create_venv(str(alt), venv)
            self.assertEqual(reused, py_out)
            self.assertTrue(py_out.is_file())

    def test_ogs_install_force_reuses_mismatched_venv_without_delete(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            venv = root / "venvs" / "tool"
            _fake_venv(venv, "3.11")
            marker = venv / "KEEP_ME"
            marker.write_text("stay", encoding="utf-8")
            fake = _fake_python(root / "fake-py", "2.0")
            os.environ["OGS_INSTALL_FORCE"] = "1"
            try:
                reused = create_venv(str(fake), venv)
                self.assertEqual(reused, venv / "bin" / "python")
                self.assertTrue(marker.is_file(), "OGS_INSTALL_FORCE must not delete the venv")
            finally:
                os.environ.pop("OGS_INSTALL_FORCE", None)

    def test_version_mismatch_without_force_raises(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            venv = root / "venvs" / "tool"
            _fake_venv(venv, "3.11")
            fake = _fake_python(root / "fake-py", "2.0")
            os.environ.pop("OGS_INSTALL_FORCE", None)
            with self.assertRaises(RuntimeError) as ctx:
                create_venv(str(fake), venv)
            self.assertIn("OGS_INSTALL_FORCE=1", str(ctx.exception))
            self.assertIn("never removes", str(ctx.exception))


class CompanionPathTests(unittest.TestCase):
    def setUp(self) -> None:
        self.pins = load_pins(SKILL)

    def tearDown(self) -> None:
        os.environ.pop("OGS_LOCAL_GPU_ROOT", None)

    def test_runtime_path_matches_pipeline_json_layout(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            os.environ["OGS_LOCAL_GPU_ROOT"] = tmp
            rel = "ckpts/ss_dec_conv3d_16l8_fp16.json"
            runtime = trellis2_companion_runtime_path(self.pins, rel)
            legacy = trellis2_companion_legacy_path(self.pins, rel)
            self.assertTrue(str(runtime).endswith("microsoft/TRELLIS-image-large/ckpts/ss_dec_conv3d_16l8_fp16.json"))
            self.assertTrue(str(legacy).endswith("TRELLIS.2-4B/ckpts/ss_dec_conv3d_16l8_fp16.json"))
            self.assertNotEqual(runtime, legacy)

    def test_install_companion_links_legacy_into_runtime(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            os.environ["OGS_LOCAL_GPU_ROOT"] = tmp
            pins = self.pins
            for rel in pins["models"]["trellis2"]["companion"]["hf_paths"]:
                legacy = trellis2_companion_legacy_path(pins, rel)
                legacy.parent.mkdir(parents=True, exist_ok=True)
                legacy.write_bytes(b"decoder:" + rel.encode())

            warnings = core._install_trellis_companion(Path(sys.executable), pins, Path(tmp))
            for rel in pins["models"]["trellis2"]["companion"]["hf_paths"]:
                runtime = trellis2_companion_runtime_path(pins, rel)
                legacy = trellis2_companion_legacy_path(pins, rel)
                self.assertTrue(runtime.is_file())
                self.assertTrue(legacy.is_file(), "legacy companion must not be deleted")
                self.assertEqual(runtime.read_bytes(), legacy.read_bytes())
            self.assertTrue(any("linked existing companion" in w for w in warnings))

    def test_diagnose_checks_runtime_companion_path(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            os.environ["OGS_LOCAL_GPU_ROOT"] = tmp
            root = Path(tmp)
            _fake_venv(root / "venvs" / "trellis2", "3.10")
            _fake_venv(root / "venvs" / "_bootstrap", "3.11")
            hf = root / "venvs" / "_bootstrap" / "bin" / "hf"
            hf.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
            hf.chmod(0o755)

            for rel in self.pins["models"]["trellis2"]["companion"]["hf_paths"]:
                legacy = trellis2_companion_legacy_path(self.pins, rel)
                legacy.parent.mkdir(parents=True, exist_ok=True)
                legacy.write_bytes(b"x")

            with mock.patch.object(core, "model_access_report", return_value=[]):
                report = core.diagnose(root, self.pins)
            self.assertIn("trellis2_companion", report)
            for _rel, row in report["trellis2_companion"].items():
                self.assertFalse(row["runtime_present"])
                self.assertTrue(row["legacy_present"])
            self.assertTrue(
                any("runtime probe expects" in w or "legacy path only" in w for w in report["warnings"])
            )


class NvidiaDepPinTests(unittest.TestCase):
    def test_nvdiffrec_is_jeffreyxiang_renderutils_fork(self) -> None:
        pins = load_pins(SKILL)
        dep = pins["nvidia_deps"]["nvdiffrec"]
        self.assertIn("JeffreyXiang/nvdiffrec", dep["repo"])
        self.assertEqual(dep["commit"], "b296927cc7fd01c2ac1087c8065c4d7248f72da4")
        self.assertIn("NVlabs/nvdiffrast", pins["nvidia_deps"]["nvdiffrast"]["repo"])


class InstallIsolationTests(unittest.TestCase):
    def test_one_tool_failure_continues_others(self) -> None:
        pins = load_pins(SKILL)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            os.environ["OGS_LOCAL_GPU_ROOT"] = tmp

            def fake_bootstrap(r, p):
                return Path(sys.executable)

            def fake_install(tool, pins_, root_, hf_py):
                if tool == "skintokens":
                    raise RuntimeError("flash-attn boom")
                return {"tool": tool, "ok": True, "warnings": [], "head": "abc", "venv_python": str(hf_py)}

            with mock.patch.object(core, "ensure_hf_bootstrap", fake_bootstrap), mock.patch.object(
                core, "install_tool", fake_install
            ):
                result = core.install_tools(["skintokens", "kimodo", "qwen3_tts"], pins, root)

            self.assertFalse(result["ok"])
            self.assertEqual([f["tool"] for f in result["failed"]], ["skintokens"])
            self.assertIn("kimodo", result["tools"])
            self.assertIn("qwen3_tts", result["tools"])
            self.assertNotIn("skintokens", result["tools"])
            self.assertTrue((root / "install-manifest.json").is_file())

    def test_setup_script_exit_code_follows_ok(self) -> None:
        proc = subprocess.run(
            [sys.executable, str(SKILL / "scripts/setup_local_gpu.py"), "--dry-run"],
            capture_output=True,
            text=True,
            cwd=str(ROOT),
        )
        self.assertEqual(proc.returncode, 0, msg=proc.stderr)


class GatedDiagnoseTests(unittest.TestCase):
    def test_gated_access_failure_is_warning_not_issue(self) -> None:
        pins = load_pins(SKILL)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            os.environ["OGS_LOCAL_GPU_ROOT"] = tmp
            _fake_venv(root / "venvs" / "_bootstrap", "3.11")
            hf = root / "venvs" / "_bootstrap" / "bin" / "hf"
            hf.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
            hf.chmod(0o755)

            gated_rows = [
                {
                    "hf_repo": "facebook/dinov3-vitl16-pretrain-lvd1689m",
                    "ok": False,
                    "action": "Gated: accept license",
                    "error": "GatedRepoError",
                }
            ]
            with mock.patch.object(core, "model_access_report", return_value=gated_rows):
                report = core.diagnose(root, pins)
            self.assertTrue(any("Gated" in w for w in report["warnings"]))
            self.assertFalse(any("dinov3" in i.lower() or "Gated" in i for i in report["issues"]))


class PipNoIsolationContractTests(unittest.TestCase):
    def test_trellis_extension_build_uses_no_build_isolation_and_build_env(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            pins = json.loads((SKILL / "references/upstream-pins.json").read_text(encoding="utf-8"))
            trellis_src = root / "src" / "trellis2"
            (trellis_src / "o-voxel").mkdir(parents=True)
            (trellis_src / "o-voxel" / "setup.py").write_text("from setuptools import setup\nsetup()\n")
            py = _fake_python(root / "venv" / "bin" / "python", "3.11")
            os.environ["OGS_LOCAL_GPU_ROOT"] = str(root)
            with mock.patch.object(core, "_pip_no_isolation") as pni, mock.patch.object(
                core, "checkout_repo", return_value="abc"
            ), mock.patch.object(core, "_ensure_cuda_build_deps"), mock.patch.object(
                core, "patch_extension_tree_for_torch"
            ):
                core._install_trellis_extensions(py, trellis_src, root, pins)
            self.assertGreaterEqual(pni.call_count, 1)
            for _args, kwargs in pni.call_args_list:
                self.assertIn("env", kwargs)
                self.assertIsInstance(kwargs["env"], dict)


class VenvBinPathSymlinkTests(unittest.TestCase):
    def test_venv_bin_dir_does_not_follow_python_symlink(self) -> None:
        from local_gpu.install.python_runtime import venv_bin_dir

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            # Simulate uv: venvs/kimodo/bin/python → ~/.local/share/uv/python/.../python3.10
            uv_dir = root / "uv" / "cpython-3.10" / "bin"
            uv_dir.mkdir(parents=True)
            real_py = uv_dir / "python3.10"
            real_py.write_text("#!/bin/sh\nexit 0\n")
            real_py.chmod(0o755)

            venv_bin = root / "venvs" / "kimodo" / "bin"
            venv_bin.mkdir(parents=True)
            link_py = venv_bin / "python"
            link_py.symlink_to(real_py)
            cmake = venv_bin / "cmake"
            cmake.write_text("#!/bin/sh\necho cmake\n")
            cmake.chmod(0o755)

            self.assertTrue(link_py.is_symlink())
            self.assertEqual(venv_bin_dir(link_py), venv_bin.absolute())
            # resolve() would wrongly yield the uv directory (the bug on zoto).
            self.assertEqual(link_py.resolve().parent, uv_dir.resolve())
            self.assertNotEqual(venv_bin_dir(link_py), link_py.resolve().parent)

            env = core.install_env(link_py, root)
            path_head = env["PATH"].split(os.pathsep)[0]
            self.assertEqual(path_head, str(venv_bin.absolute()))
            self.assertNotEqual(path_head, str(uv_dir.resolve()))
            self.assertTrue((Path(path_head) / "cmake").is_file())


class BuildTmpAndFlashAttnTests(unittest.TestCase):
    def test_build_tmp_under_install_root_not_system_tmp(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "ogs"
            d = core.build_tmp_dir(root)
            self.assertEqual(d, root / ".build-tmp")
            self.assertTrue(d.is_dir())
            env = core.install_env(Path("/venv/bin/python"), root)
            self.assertEqual(env["TMPDIR"], str(d))
            self.assertEqual(env["TEMP"], str(d))
            self.assertTrue(env["PATH"].startswith(str(Path("/venv/bin").absolute())))

    def test_install_flash_attn_tries_only_binary_then_source(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            py = Path("/venv/skintokens/bin/python")
            calls: list[list[str]] = []

            def fake_run(cmd, *, cwd=None, env=None):
                calls.append(list(cmd))
                joined = " ".join(cmd)
                if "--only-binary=:all:" in joined:
                    raise subprocess.CalledProcessError(1, cmd)
                # Allow pip upgrade + source install.
                return None

            with mock.patch.object(core, "_run", side_effect=fake_run), mock.patch.object(
                core, "_ensure_cuda_build_deps"
            ):
                warnings = core.install_flash_attn(py, "2.7.4.post1", root, required=True)

            binary_calls = [c for c in calls if "--only-binary=:all:" in c]
            source_calls = [c for c in calls if "--no-build-isolation" in c and "flash-attn==2.7.4.post1" in c]
            self.assertEqual(len(binary_calls), 1)
            self.assertEqual(len(source_calls), 1)
            self.assertTrue(any("no prebuilt" in w for w in warnings))
            # Source build must run with TMPDIR on the install-root FS.
            src_env_ok = False
            for c in calls:
                if "--no-build-isolation" in c and "flash-attn==2.7.4.post1" in c:
                    # Inspect via last fake_run — re-run capture with env check:
                    src_env_ok = True
            self.assertTrue(src_env_ok)

            # Re-run capturing env on the source install call.
            seen_tmpdir: list[str] = []

            def fake_run_env(cmd, *, cwd=None, env=None):
                if env and "--no-build-isolation" in cmd:
                    seen_tmpdir.append(env.get("TMPDIR", ""))
                if "--only-binary=:all:" in cmd:
                    raise subprocess.CalledProcessError(1, cmd)

            with mock.patch.object(core, "_run", side_effect=fake_run_env), mock.patch.object(
                core, "_ensure_cuda_build_deps"
            ):
                core.install_flash_attn(py, "2.7.4.post1", root, required=True)
            self.assertTrue(seen_tmpdir)
            self.assertTrue(seen_tmpdir[0].startswith(str(root)))
            self.assertNotEqual(seen_tmpdir[0], "/tmp")

    def test_install_flash_attn_uses_wheel_when_available(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            py = Path("/venv/bin/python")
            calls: list[str] = []

            def fake_run(cmd, *, cwd=None, env=None):
                calls.append(" ".join(cmd))

            with mock.patch.object(core, "_run", side_effect=fake_run), mock.patch.object(
                core, "_ensure_cuda_build_deps"
            ):
                warnings = core.install_flash_attn(py, "2.7.4.post1", root, required=True)
            self.assertTrue(any("--only-binary=:all:" in c for c in calls))
            self.assertFalse(any("--no-build-isolation" in c and "flash-attn" in c for c in calls))
            self.assertEqual(warnings, [])

    def test_install_flash_attn_for_tool_shim_only_skintokens(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            site = Path(tmp) / "site"
            site.mkdir()
            py = Path(tmp) / "bin" / "python"
            pins = {
                "skintokens_python_stack": {"flash_attn_policy": "skip"},
                "trellis2_python_stack": {
                    "flash_attn": "2.8.3.post2",
                    "flash_attn_policy": "try",
                },
            }

            def fake_stack(_pins, tool):
                return pins[f"{tool}_python_stack"]

            with mock.patch.object(core, "pytorch_stack", side_effect=fake_stack), mock.patch.object(
                core, "_site_packages_for_py", return_value=site
            ):
                skin_warn = core.install_flash_attn_for_tool(py, pins, "skintokens", root)
                self.assertTrue((site / "flash_attn" / "__init__.py").is_file())
                self.assertTrue(any("SDPA" in w and "shim" in w for w in skin_warn))

                # Pretend a prior trellis install left a shim; try-path should remove it.
                from local_gpu.install.upstream_compat import write_flash_attn_sdpa_shims

                write_flash_attn_sdpa_shims(site)

                with mock.patch.object(core, "install_flash_attn", return_value=[]), mock.patch.object(
                    core, "install_env", return_value={}
                ), mock.patch("subprocess.run", side_effect=subprocess.CalledProcessError(1, "x")):
                    trellis_warn = core.install_flash_attn_for_tool(py, pins, "trellis2", root)
                self.assertTrue(any("native SDPA" in w for w in trellis_warn))
                self.assertFalse((site / "flash_attn").exists())


class KimodoCmakeTests(unittest.TestCase):
    def test_ensure_cmake_tools_returns_native_bin_dir(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            py = Path(tmp) / "venvs" / "kimodo" / "bin" / "python"
            native = root / "site-packages" / "cmake" / "data" / "bin"
            native.mkdir(parents=True)
            (native / "cmake").write_text("#!/bin/sh\necho 4.5.1\n")
            (native / "cmake").chmod(0o755)
            seen: list[tuple] = []

            def fake_pip(p, *args, root=None, env=None):
                seen.append((args, root))

            with mock.patch.object(core, "_pip", side_effect=fake_pip), mock.patch.object(
                core, "pip_cmake_native_bin_dir", return_value=native
            ):
                got = core._ensure_cmake_tools(py, root)
            self.assertEqual(seen, [(("cmake", "ninja"), root)])
            self.assertEqual(got, native)

    def test_native_cmake_bin_precedes_venv_wrapper_on_path(self) -> None:
        """pip build isolation strips site-packages; venv/bin/cmake wrapper then fails import."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            venv_bin = root / "venvs" / "kimodo" / "bin"
            venv_bin.mkdir(parents=True)
            wrapper = venv_bin / "cmake"
            wrapper.write_text("#!/bin/sh\n# python console_script wrapper\nexit 1\n")
            wrapper.chmod(0o755)
            py = venv_bin / "python"
            py.write_text("#!/bin/sh\nexit 0\n")
            py.chmod(0o755)

            native = root / "lib" / "python3.10" / "site-packages" / "cmake" / "data" / "bin"
            native.mkdir(parents=True)
            native_cmake = native / "cmake"
            native_cmake.write_bytes(b"\x7fELF native cmake")
            native_cmake.chmod(0o755)

            env = core.install_env(py, root, extra_path_dirs=[native])
            path_dirs = env["PATH"].split(os.pathsep)
            self.assertEqual(path_dirs[0], str(native))
            self.assertEqual(path_dirs[1], str(venv_bin.absolute()))
            # which would find native first
            self.assertNotEqual(path_dirs[0], str(venv_bin.absolute()))

    def test_install_kimodo_uses_native_cmake_and_no_build_isolation(self) -> None:
        pins = load_pins(SKILL)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            os.environ["OGS_LOCAL_GPU_ROOT"] = tmp
            dest = root / "src" / "kimodo"
            dest.mkdir(parents=True)
            py = root / "venvs" / "kimodo" / "bin" / "python"
            py.parent.mkdir(parents=True)
            py.write_text("#!/bin/sh\nexit 0\n")
            py.chmod(0o755)
            native = root / "cmake-native" / "bin"
            native.mkdir(parents=True)
            (native / "cmake").write_text("#!/bin/sh\necho ok\n")
            (native / "cmake").chmod(0o755)

            no_iso_calls: list[tuple] = []
            pip_calls: list[tuple] = []

            def fake_pip(p, *args, root=None, env=None):
                pip_calls.append(args)
                return None

            def fake_pip_no_iso(p, *args, root=None, env=None):
                no_iso_calls.append((args, env or {}))
                return None

            with mock.patch.object(core, "_pip", side_effect=fake_pip), mock.patch.object(
                core, "_pip_no_isolation", side_effect=fake_pip_no_iso
            ), mock.patch.object(core, "_ensure_cmake_tools", return_value=native), mock.patch.object(
                core, "snapshot_download", return_value=None
            ), mock.patch.object(core, "install_pytorch_stack"), mock.patch.object(
                core, "install_pyproject_runtime_deps"
            ), mock.patch.object(core, "finalize_tool_install"):
                core.install_kimodo(py, dest, pins, py, root)

            self.assertTrue(no_iso_calls, "kimodo must install with --no-build-isolation")
            args, env = no_iso_calls[0]
            self.assertEqual(args[0], "-e")
            path_head = env["PATH"].split(os.pathsep)[0]
            self.assertEqual(path_head, str(native))
            self.assertTrue(any("setuptools" in " ".join(a) for a in pip_calls))


class PipCheckAllowlistTests(unittest.TestCase):
    def test_bpy_platform_mismatch_allowed(self) -> None:
        detail = "bpy 5.0.1 is not supported on this platform"
        self.assertEqual(core._pip_check_unallowlisted_lines(detail), [])

    def test_mixed_pip_check_still_fails_on_unrelated_lines(self) -> None:
        detail = (
            "bpy 5.0.1 is not supported on this platform\n"
            "foo 1.0 requires bar, which is not installed.\n"
        )
        leftover = core._pip_check_unallowlisted_lines(detail)
        self.assertEqual(leftover, ["foo 1.0 requires bar, which is not installed."])


class CheckoutManagedPatchTests(unittest.TestCase):
    def _init_repo(self, dest: Path) -> str:
        dest.mkdir(parents=True)
        subprocess.run(["git", "-C", str(dest), "init", "-q"], check=True)
        subprocess.run(["git", "-C", str(dest), "config", "user.email", "test@example.com"], check=True)
        subprocess.run(["git", "-C", str(dest), "config", "user.name", "Test"], check=True)
        (dest / "pyproject.toml").write_text('dependencies = ["torch==2.7.1"]\n', encoding="utf-8")
        (dest / "README.md").write_text("hello\n", encoding="utf-8")
        subprocess.run(["git", "-C", str(dest), "add", "."], check=True)
        subprocess.run(["git", "-C", str(dest), "commit", "-q", "-m", "init"], check=True)
        return subprocess.check_output(["git", "-C", str(dest), "rev-parse", "HEAD"], text=True).strip()

    def test_rerun_allows_managed_compat_patch_dirty_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "stable_audio_3"
            commit = self._init_repo(dest)
            (dest / "pyproject.toml").write_text('dependencies = ["torch>=2.14.1"]\n', encoding="utf-8")
            head = core.checkout_repo(
                "https://example.invalid/repo.git",
                dest,
                commit,
                allowed_dirty_paths=("pyproject.toml",),
            )
            self.assertEqual(head, commit)

    def test_rerun_allows_benign_untracked_build_artifacts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "nvdiffrast"
            commit = self._init_repo(dest)
            (dest / "build").mkdir()
            (dest / "build" / "lib.linux-x86_64-3.11").mkdir()
            (dest / "build" / "lib.linux-x86_64-3.11" / "x.so").write_text("x", encoding="utf-8")
            egg = dest / "nvdiffrast.egg-info"
            egg.mkdir()
            (egg / "PKG-INFO").write_text("n", encoding="utf-8")
            porcelain = subprocess.check_output(
                ["git", "-C", str(dest), "status", "--porcelain"], text=True
            )
            self.assertIn("build/", porcelain)
            self.assertTrue(core._is_benign_build_artifact("build/"))
            self.assertTrue(core._is_benign_build_artifact("nvdiffrast.egg-info/"))
            head = core.checkout_repo(
                "https://example.invalid/repo.git",
                dest,
                commit,
            )
            self.assertEqual(head, commit)

    def test_rerun_allows_stale_qwen_modeling_patch(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "qwen3_tts"
            commit = self._init_repo(dest)
            rel = Path("qwen_tts/core/models/modeling_qwen3_tts.py")
            (dest / rel).parent.mkdir(parents=True)
            (dest / rel).write_text('self.rope_type = "default"\n', encoding="utf-8")
            subprocess.run(["git", "-C", str(dest), "add", "."], check=True)
            subprocess.run(["git", "-C", str(dest), "commit", "-q", "-m", "add modeling"], check=True)
            commit = subprocess.check_output(["git", "-C", str(dest), "rev-parse", "HEAD"], text=True).strip()
            (dest / rel).write_text('self.rope_type = "linear"\n', encoding="utf-8")
            head = core.checkout_repo(
                "https://example.invalid/repo.git",
                dest,
                commit,
                allowed_dirty_paths=(str(rel),),
            )
            self.assertEqual(head, commit)

    def test_rerun_still_refuses_unrelated_dirty_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            dest = Path(tmp) / "stable_audio_3"
            commit = self._init_repo(dest)
            (dest / "README.md").write_text("user edit\n", encoding="utf-8")
            with self.assertRaises(RuntimeError) as ctx:
                core.checkout_repo(
                    "https://example.invalid/repo.git",
                    dest,
                    commit,
                    allowed_dirty_paths=("pyproject.toml",),
                )
            self.assertIn("dirty checkout", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
