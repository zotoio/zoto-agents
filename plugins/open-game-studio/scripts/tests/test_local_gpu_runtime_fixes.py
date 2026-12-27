"""Regression tests for TRELLIS.2 / Stable Audio 3 / HF auth runtime fixes."""

from __future__ import annotations

import os
import struct
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills/ai-asset-pipeline"
sys.path.insert(0, str(SKILL))

from local_gpu.install import core  # noqa: E402
from local_gpu.install.hf_auth import augment_hf_env, inference_env, resolve_hf_token_path  # noqa: E402
from local_gpu.studio import blender_argv  # noqa: E402
from local_gpu.upstream.stable_audio_util import stable_audio_sample_rate  # noqa: E402
from local_gpu.upstream.trellis2_runtime import (  # noqa: E402
    ensure_trellis2_import_path,
    trellis2_src_dir,
)
from local_gpu.validators import validate_wav_loudness  # noqa: E402


class HfAuthTests(unittest.TestCase):
    def test_augment_hf_env_preserves_explicit_hf_home(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            custom = str(Path(tmp) / "my_hf_home")
            env = augment_hf_env(
                {"OGS_LOCAL_GPU_ROOT": str(Path(tmp) / "ogs"), "HF_HOME": custom}
            )
            self.assertEqual(env["HF_HOME"], custom)

    def test_augment_hf_env_points_at_login_token_without_copy(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            token = Path(tmp) / "token"
            token.write_text("hf_fake_token_for_test", encoding="utf-8")
            ogs_root = Path(tmp) / "ogs"
            base = {
                "OGS_LOCAL_GPU_ROOT": str(ogs_root),
                "HF_TOKEN_PATH": str(token),
            }
            with mock.patch.dict(os.environ, {"HF_TOKEN": "must-not-leak"}, clear=False):
                env = augment_hf_env(base)
            self.assertEqual(env["HF_TOKEN_PATH"], str(token))
            self.assertNotIn("HF_TOKEN", env)
            hf_home = Path(env["HF_HOME"])
            self.assertTrue(str(hf_home).endswith("models/hf_home"))
            self.assertFalse((hf_home / "token").exists())

    def test_augment_hf_env_sets_token_path_from_login_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            login = Path(tmp) / "hf_token"
            login.write_text("hf_x", encoding="utf-8")
            with mock.patch(
                "local_gpu.install.hf_auth.default_hf_token_paths",
                return_value=(login,),
            ), mock.patch.dict(os.environ, {}, clear=True):
                env = augment_hf_env({"OGS_LOCAL_GPU_ROOT": str(Path(tmp) / "ogs")})
            self.assertEqual(env["HF_TOKEN_PATH"], str(login))

    def test_default_token_path_discovery(self) -> None:
        with mock.patch(
            "local_gpu.install.hf_auth.default_hf_token_paths",
            return_value=(Path("/nope"), Path("/also-nope")),
        ):
            self.assertIsNone(resolve_hf_token_path())

    def test_inference_env_does_not_inherit_hf_token(self) -> None:
        with mock.patch.dict(os.environ, {"HF_TOKEN": "must-not-leak", "PATH": "/usr/bin"}, clear=False):
            env = inference_env({"OGS_LOCAL_GPU_ROOT": "/tmp/ogs"})
        self.assertNotIn("HF_TOKEN", env)
        self.assertNotIn("HF_TOKEN_PATH", env)


class FlashAttnWheelTests(unittest.TestCase):
    def test_cu124_maps_to_cu12_release_wheel(self) -> None:
        urls = core.flash_attn_release_wheel_urls("2.8.3.post2", "2.8", "cu126", "cp310")
        self.assertTrue(any("2.8.3.post2" in u and "+cu12torch2.8" in u for u in urls))
        legacy = core.flash_attn_release_wheel_urls("2.8.3.post2", "2.6", "cu124", "cp310")
        self.assertTrue(any("+cu12torch2.6" in u for u in legacy))
        self.assertTrue(any("+cu124torch2.6" in u for u in legacy))

    def test_skintokens_wheel_version_uses_same_cuda_tags(self) -> None:
        urls = core.flash_attn_release_wheel_urls("2.8.3.post2", "2.8", "cu128", "cp311")
        self.assertTrue(any("2.8.3.post2" in u and "+cu12torch2.8" in u for u in urls))


class BlenderStudioTests(unittest.TestCase):
    def test_startup_script_lives_under_blender_user_scripts_root(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            from local_gpu.studio import blender_user_scripts_dir, write_blender_startup_no_splash

            scripts = blender_user_scripts_dir(root)
            write_blender_startup_no_splash(scripts)
            expected = scripts / "startup" / "ogs_studio_startup.py"
            self.assertTrue(expected.is_file())
            self.assertFalse((scripts / "scripts" / "startup").exists())
            text = expected.read_text(encoding="utf-8")
            self.assertIn("show_splash = False", text)
            self.assertIn("_ogs_disable_splash()", text)
            self.assertNotIn("refresh_devices", text)
            self.assertNotIn("compute_device_type", text)
            self.assertNotIn("cycles", text.lower())

    def test_postprocess_disables_splash_after_factory_reset(self) -> None:
        text = (SKILL / "local_gpu/blender_scripts/postprocess_glb.py").read_text(encoding="utf-8")
        reset_pos = text.index("read_factory_settings")
        splash_pos = text.index("_ogs_disable_splash()", reset_pos)
        self.assertGreater(splash_pos, reset_pos)
        self.assertIn("show_splash = False", text)

    def test_mesh_blender_scripts_skip_cycles_device_enumeration(self) -> None:
        """Mesh I/O must not call refresh_devices — segfaults via Level Zero on zoto."""
        for rel in (
            "local_gpu/blender_scripts/postprocess_glb.py",
            "local_gpu/blender_scripts/retarget_bvh_to_glb.py",
        ):
            text = (SKILL / rel).read_text(encoding="utf-8")
            self.assertNotIn("refresh_devices", text, msg=rel)
            self.assertNotIn("compute_device_type", text, msg=rel)
        with tempfile.TemporaryDirectory() as tmp:
            from local_gpu.studio import blender_user_scripts_dir, write_blender_startup_no_splash

            scripts = blender_user_scripts_dir(Path(tmp))
            write_blender_startup_no_splash(scripts)
            startup = (scripts / "startup" / "ogs_studio_startup.py").read_text(encoding="utf-8")
            self.assertNotIn("refresh_devices", startup)
            self.assertNotIn("compute_device_type", startup)

    def test_wmctrl_id_normalizes_decimal_xdotool_ids(self) -> None:
        from local_gpu.studio import wmctrl_window_id

        self.assertEqual(wmctrl_window_id("12345678"), hex(12345678))

    def test_visible_mode_skips_factory_startup(self) -> None:
        script = Path("/tmp/post.py")
        vis = blender_argv("blender", headless=False, script=script, script_args=["a"])
        self.assertNotIn("--factory-startup", vis)
        self.assertNotIn("-b", vis)

    def test_headless_mode_uses_factory_startup(self) -> None:
        script = Path("/tmp/post.py")
        head = blender_argv("blender", headless=True, script=script, script_args=["a"])
        self.assertIn("-b", head)
        self.assertIn("--factory-startup", head)

    def test_spawn_blender_visible_schedules_refocus_when_wmctrl_present(self) -> None:
        from local_gpu import studio

        with mock.patch.object(studio.shutil, "which", side_effect=lambda n: "/usr/bin/wmctrl" if n == "wmctrl" else None), mock.patch.object(
            studio, "get_active_window_id", return_value="12345"
        ), mock.patch.object(studio, "_schedule_refocus_previous") as refocus, mock.patch.object(
            studio.subprocess, "Popen", return_value=mock.MagicMock()
        ):
            studio.spawn_blender_visible("blender", ["blender", "-P", "x.py"])
            refocus.assert_called_once_with("12345")


class Trellis2RuntimeTests(unittest.TestCase):
    def tearDown(self) -> None:
        os.environ.pop("OGS_LOCAL_GPU_ROOT", None)

    def test_src_dir_under_install_root(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root / "src" / "trellis2"
            src.mkdir(parents=True)
            os.environ["OGS_LOCAL_GPU_ROOT"] = str(root)
            self.assertEqual(trellis2_src_dir(), src)
            ensure_trellis2_import_path()
            self.assertIn(str(src.resolve()), [str(Path(p).resolve()) for p in sys.path])

    def test_ensure_trellis2_package_writes_pth(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            trellis = root / "src" / "trellis2"
            (trellis / "trellis2").mkdir(parents=True)
            (trellis / "trellis2" / "__init__.py").write_text("", encoding="utf-8")
            venv = root / "venvs" / "trellis2" / "bin" / "python"
            site = root / "site-packages"
            site.mkdir(parents=True)
            venv.parent.mkdir(parents=True, exist_ok=True)
            venv.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
            venv.chmod(0o755)
            with mock.patch.object(
                core.subprocess,
                "check_output",
                return_value=str(site),
            ):
                core.ensure_trellis2_package(venv, trellis, root)
            pth = site / "ogs_trellis2_path.pth"
            self.assertTrue(pth.is_file())
            self.assertEqual(pth.read_text(encoding="utf-8").strip(), str(trellis.resolve()))


class StableAudioUtilTests(unittest.TestCase):
    def test_sample_rate_from_inner_model(self) -> None:
        class Inner:
            sample_rate = 44100

        class Wrapper:
            model = Inner()

        self.assertEqual(stable_audio_sample_rate(Wrapper()), 44100)

    def test_pcm16_wav_passes_validator(self) -> None:
        try:
            import torch
        except ImportError:
            self.skipTest("torch not installed")
        from local_gpu.upstream.stable_audio_util import audio_tensor_for_save, write_pcm16_wav

        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sfx.wav"
            tensor = audio_tensor_for_save(torch.zeros(1, 1600))
            tensor[0, ::2] = 0.5
            write_pcm16_wav(path, tensor, 16000)
            with wave.open(str(path), "rb") as wf:
                self.assertEqual(wf.getsampwidth(), 2)
            self.assertEqual(validate_wav_loudness(path, -14.0), [])

    def test_pcm32_integer_passes_validator(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "wide.wav"
            with wave.open(str(path), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(4)
                wf.setframerate(16000)
                wf.writeframes(struct.pack("<i", 200_000_000) * 400)
            self.assertEqual(validate_wav_loudness(path, -14.0), [])


class PostprocessBudgetTests(unittest.TestCase):
    def test_triangle_budget_decimate_ratio(self) -> None:
        total_faces = 99460
        max_tris = 30000
        ratio = max(0.05, min(1.0, max_tris / total_faces))
        self.assertAlmostEqual(ratio, 30000 / 99460, places=5)
        legacy = max(0.05, min(1.0, (max_tris / 2) / total_faces))
        self.assertGreater(ratio, legacy)


if __name__ == "__main__":
    unittest.main()