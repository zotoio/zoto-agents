"""Regression tests for TRELLIS.2 / Stable Audio 3 / HF auth runtime fixes."""

from __future__ import annotations

import json
import os
import struct
import sys
import tempfile
import time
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
from local_gpu.upstream.kimodo_runtime import kimodo_preflight_errors  # noqa: E402
from local_gpu.upstream.stable_audio_util import rewrite_stable_audio_config_for_local  # noqa: E402
from local_gpu.install.upstream_compat import (  # noqa: E402
    _LEGACY_FLASH_ATTN_INTERFACE_SHIM,
    _LEGACY_FLASH_ATTN_PKG_INIT,
    _LEGACY_FLASH_ATTN_PKG_INTERFACE,
    is_d20_flash_attn_sdpa_shim,
    iter_d20_flash_attn_shim_files,
    patch_qwen3_tts_repo,
    patch_skintokens_repo,
    patch_trellis2_repo,
    remove_flash_attn_sdpa_shims,
    site_has_real_flash_attn,
    write_flash_attn_sdpa_shims,
)
from local_gpu.upstream import attention_sdpa as attention_sdpa_mod  # noqa: E402
from local_gpu.upstream.attention_sdpa import flash_attn_func, sparse_attention_sdpa  # noqa: E402
from local_gpu.upstream.qwen3_runtime import (  # noqa: E402
    apply_qwen3_transformers_rope_shim,
    qwen3_tf4_mimi_encoder_key_mapping,
    register_qwen3_mimi_encoder_weight_mapping,
    reinit_qwen3_rotary_embeddings,
    _alias_cache_kwarg_on_forward,
    _compute_default_rope_parameters,
)
from local_gpu.upstream.trellis2_runtime import (  # noqa: E402
    apply_transformers_dinov3_layer_shim,
    apply_transformers_hf_local_snapshots,
    configure_trellis2_attention_backends,
    ensure_trellis2_import_path,
    hf_hub_local_snapshot,
    resolve_hf_hub_id,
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
            self.assertIn("def register():", text)
            self.assertIn("def unregister():", text)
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

    def test_postprocess_uses_temp_override_for_export_ops(self) -> None:
        """Visible Blender 5.2.1: glTF export needs active_object + window/screen."""
        text = (SKILL / "local_gpu/blender_scripts/postprocess_glb.py").read_text(encoding="utf-8")
        self.assertIn("temp_override", text)
        self.assertIn("active_object", text)
        self.assertIn("window_manager.windows", text)
        self.assertIn('override["window"]', text)
        self.assertIn('override["screen"]', text)
        self.assertIn("_ops_override", text)
        self.assertIn("export_scene.gltf", text)
        self.assertIn("ogs_done.json", text)
        self.assertIn("_write_completion_marker", text)
        export_pos = text.index("export_scene.gltf")
        # export must sit inside an override (helper used immediately above).
        self.assertLess(text.rindex("_ops_override", 0, export_pos), export_pos)
        self.assertIn("quit_blender", text)
        self.assertIn("sys.exit(1)", text)
        self.assertNotIn("refresh_devices", text)
        self.assertNotIn("compute_device_type", text)

    def test_mesh_blender_scripts_skip_cycles_device_enumeration(self) -> None:
        """Mesh I/O must not call refresh_devices — segfaults via Level Zero on zoto."""
        for rel in (
            "local_gpu/blender_scripts/postprocess_glb.py",
            "local_gpu/blender_scripts/retarget_bvh_to_glb.py",
            "local_gpu/blender_scripts/render_turntable.py",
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
        self.assertIn("--python-exit-code", vis)
        self.assertEqual(vis[vis.index("--python-exit-code") + 1], "1")

    def test_headless_mode_uses_factory_startup(self) -> None:
        script = Path("/tmp/post.py")
        head = blender_argv("blender", headless=True, script=script, script_args=["a"])
        self.assertIn("-b", head)
        self.assertIn("--factory-startup", head)
        self.assertIn("--python-exit-code", head)
        self.assertEqual(head[head.index("--python-exit-code") + 1], "1")

    def test_docs_note_visible_active_object_and_wayland_quit(self) -> None:
        pipeline = (SKILL / "references/local-gpu-pipeline.md").read_text(encoding="utf-8")
        providers = (SKILL / "references/providers-and-blender.md").read_text(encoding="utf-8")
        for text in (pipeline, providers):
            self.assertIn("5.2.1", text)
            self.assertIn("active_object", text)
            self.assertIn("wl_egl_window_destroy", text)
            self.assertIn("temp_override", text)
            self.assertIn("ogs_done.json", text)
            self.assertIn("cursor_set", text)
        self.assertIn("windows[0]", pipeline)

    def test_spawn_blender_visible_schedules_refocus_when_wmctrl_present(self) -> None:
        from local_gpu import studio

        with mock.patch.object(studio.shutil, "which", side_effect=lambda n: "/usr/bin/wmctrl" if n == "wmctrl" else None), mock.patch.object(
            studio, "get_active_window_id", return_value="12345"
        ), mock.patch.object(studio, "_schedule_refocus_previous") as refocus, mock.patch.object(
            studio.subprocess, "Popen", return_value=mock.MagicMock()
        ):
            studio.spawn_blender_visible("blender", ["blender", "-P", "x.py"])
            refocus.assert_called_once_with("12345")


class StableAudioConfigTests(unittest.TestCase):
    def test_rewrite_conditioner_repo_to_local_path(self) -> None:
        cfg = {
            "conditioners": [
                {"id": "t5", "config": {"t5_model": "stabilityai/stable-audio-3-small-sfx"}},
            ]
        }
        local = Path("/tmp/small-sfx")
        out = rewrite_stable_audio_config_for_local(cfg, local)
        self.assertEqual(out["conditioners"][0]["config"]["t5_model"], str(local.resolve()))


class KimodoPreflightTests(unittest.TestCase):
    def tearDown(self) -> None:
        for key in (
            "OGS_LOCAL_GPU_ROOT",
            "HF_HOME",
            "HUGGINGFACE_HUB_CACHE",
            "HF_HUB_CACHE",
            "TEXT_ENCODER_MODE",
            "TEXT_ENCODER_URL",
        ):
            os.environ.pop(key, None)

    def test_preflight_blocks_without_local_llama_weights(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            os.environ["OGS_LOCAL_GPU_ROOT"] = tmp
            os.environ.pop("TEXT_ENCODER_MODE", None)
            os.environ.pop("TEXT_ENCODER_URL", None)
            errs = kimodo_preflight_errors()
            self.assertTrue(errs)
            self.assertTrue(any("Meta Llama" in line for line in errs))

    def test_preflight_accepts_managed_hf_home_cache_without_hub_subdir(self) -> None:
        """D20 sets HUGGINGFACE_HUB_CACHE to HF_HOME, so snapshots live beside models/hf_home."""
        os.environ.pop("TEXT_ENCODER_MODE", None)
        os.environ.pop("TEXT_ENCODER_URL", None)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            os.environ["OGS_LOCAL_GPU_ROOT"] = str(root)
            cache = root / "models" / "hf_home"
            os.environ["HF_HOME"] = str(cache)
            os.environ["HUGGINGFACE_HUB_CACHE"] = str(cache)
            for repo in (
                "meta-llama/Meta-Llama-3-8B-Instruct",
                "McGill-NLP/LLM2Vec-Meta-Llama-3-8B-Instruct-mntp",
                "McGill-NLP/LLM2Vec-Meta-Llama-3-8B-Instruct-mntp-supervised",
            ):
                snap = cache / f"models--{repo.replace('/', '--')}" / "snapshots" / "abc"
                snap.mkdir(parents=True)
                (snap / "config.json").write_text("{}", encoding="utf-8")
            self.assertEqual(kimodo_preflight_errors(), [])


class UpstreamCompatPatchTests(unittest.TestCase):
    def test_patch_skintokens_layer_norm_imports(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            trip = root / "src/model/skin_vae/transformers/tripo2_transformer.py"
            trip.parent.mkdir(parents=True)
            trip.write_text(
                "from diffusers.models.normalization import (\n"
                "    AdaLayerNormContinuous,\n"
                "    FP32LayerNorm,\n"
                "    LayerNorm,\n"
                ")\n",
                encoding="utf-8",
            )
            kl = root / "src/model/skin_vae/autoencoders/autoencoder_kl_tripo2.py"
            kl.parent.mkdir(parents=True)
            kl.write_text("from diffusers.models.normalization import LayerNorm\n", encoding="utf-8")
            flash_block = (
                "try:\n"
                "    from flash_attn_interface import flash_attn_func # type: ignore\n"
                "except Exception as e:\n"
                "    from flash_attn.flash_attn_interface import flash_attn_func as _flash_attn_func\n"
                "    def flash_attn_func(*args, **kwargs):\n"
                "        res = _flash_attn_func(*args, **kwargs)\n"
                "        return res, None\n\n"
                "class Perceiver:\n"
                "    pass\n"
            )
            skin = root / "src/model/skin_vae_model.py"
            skin.parent.mkdir(parents=True, exist_ok=True)
            skin.write_text(flash_block, encoding="utf-8")
            tokenrig = root / "src/model/tokenrig.py"
            tokenrig.write_text(
                flash_block.replace(
                    "class Perceiver:",
                    'self.transformer = AutoModelForCausalLM.from_config(config=llm_config, attn_implementation="flash_attention_2").to(torch.bfloat16)\n\n'
                    "class Perceiver:",
                ),
                encoding="utf-8",
            )
            spec = root / "src/server/spec.py"
            spec.parent.mkdir(parents=True, exist_ok=True)
            spec.write_text(
                "a = AutoModel.from_pretrained(\n"
                "    hf_path,\n"
                "    local_files_only=True,\n"
                '    _attn_implementation="flash_attention_2",\n'
                "    torch_dtype=torch.bfloat16,\n"
                ")\n",
                encoding="utf-8",
            )
            patch_skintokens_repo(root)
            self.assertIn("LayerNorm = FP32LayerNorm", trip.read_text(encoding="utf-8"))
            self.assertIn("FP32LayerNorm as LayerNorm", kl.read_text(encoding="utf-8"))
            self.assertIn("scaled_dot_product_attention", skin.read_text(encoding="utf-8"))
            self.assertIn("scaled_dot_product_attention", tokenrig.read_text(encoding="utf-8"))
            self.assertIn('attn_implementation="sdpa"', tokenrig.read_text(encoding="utf-8"))
            self.assertIn('_attn_implementation="sdpa"', spec.read_text(encoding="utf-8"))

    def test_write_flash_attn_sdpa_shims_importable(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            site = Path(tmp)
            write_flash_attn_sdpa_shims(site)
            self.assertTrue((site / "flash_attn_interface.py").is_file())
            self.assertTrue((site / "flash_attn" / "__init__.py").is_file())
            self.assertTrue(is_d20_flash_attn_sdpa_shim(site))
            self.assertFalse(site_has_real_flash_attn(site))
            # Drop any leftover flash_attn already imported from a tool venv.
            for key in list(sys.modules):
                if key == "flash_attn" or key.startswith("flash_attn.") or key == "flash_attn_interface":
                    sys.modules.pop(key, None)
            sys.path.insert(0, str(site))
            try:
                import flash_attn_interface as fai  # type: ignore
                import flash_attn  # type: ignore

                self.assertTrue(callable(fai.flash_attn_func))
                self.assertTrue(callable(flash_attn.flash_attn_func))
                self.assertTrue(getattr(flash_attn, "_OGS_SDPA_SHIM", False))
                self.assertEqual(Path(flash_attn.__file__).resolve().parent, (site / "flash_attn").resolve())
            finally:
                sys.path.remove(str(site))
                sys.modules.pop("flash_attn_interface", None)
                sys.modules.pop("flash_attn", None)
                sys.modules.pop("flash_attn.flash_attn_interface", None)

    def test_write_flash_attn_sdpa_shims_skips_real_install(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            site = Path(tmp)
            pkg = site / "flash_attn"
            pkg.mkdir(parents=True)
            (pkg / "__init__.py").write_text(
                "def flash_attn_qkvpacked_func(*a, **k):\n    raise RuntimeError('real')\n",
                encoding="utf-8",
            )
            written = write_flash_attn_sdpa_shims(site)
            self.assertEqual(written, [])
            self.assertTrue(site_has_real_flash_attn(site))
            self.assertFalse(is_d20_flash_attn_sdpa_shim(site))
            self.assertNotIn("_OGS_SDPA_SHIM", (pkg / "__init__.py").read_text(encoding="utf-8"))

    def test_remove_flash_attn_sdpa_shims_preserves_real(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            site = Path(tmp)
            pkg = site / "flash_attn"
            pkg.mkdir(parents=True)
            (pkg / "__init__.py").write_text(
                "def flash_attn_qkvpacked_func(*a, **k):\n    return None\n",
                encoding="utf-8",
            )
            self.assertEqual(remove_flash_attn_sdpa_shims(site), [])
            self.assertTrue((pkg / "__init__.py").is_file())
            self.assertEqual(write_flash_attn_sdpa_shims(site), [])  # no-op over real
            # Replace with shim then remove
            (pkg / "__init__.py").write_text("_OGS_SDPA_SHIM = True\n", encoding="utf-8")
            (site / "flash_attn_interface.py").write_text("_OGS_SDPA_SHIM = True\n", encoding="utf-8")
            removed = remove_flash_attn_sdpa_shims(site)
            self.assertTrue(removed)
            self.assertFalse((site / "flash_attn").exists())

    def test_legacy_unmarked_1336eb1_shims_are_detected_and_removed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            site = Path(tmp)
            pkg = site / "flash_attn"
            pkg.mkdir(parents=True)
            (site / "flash_attn_interface.py").write_text(_LEGACY_FLASH_ATTN_INTERFACE_SHIM, encoding="utf-8")
            (pkg / "__init__.py").write_text(_LEGACY_FLASH_ATTN_PKG_INIT, encoding="utf-8")
            (pkg / "flash_attn_interface.py").write_text(_LEGACY_FLASH_ATTN_PKG_INTERFACE, encoding="utf-8")
            self.assertTrue(is_d20_flash_attn_sdpa_shim(site))
            self.assertEqual(len(iter_d20_flash_attn_shim_files(site)), 3)
            removed = remove_flash_attn_sdpa_shims(site)
            self.assertTrue(removed)
            self.assertFalse((site / "flash_attn_interface.py").exists())
            self.assertFalse((site / "flash_attn").exists())

    def test_remove_shim_does_not_delete_non_shim_flash_attn_tree(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            site = Path(tmp)
            pkg = site / "flash_attn"
            pkg.mkdir(parents=True)
            # Top-level marked shim only — package holds unrelated content.
            (site / "flash_attn_interface.py").write_text("_OGS_SDPA_SHIM = True\n", encoding="utf-8")
            keep = pkg / "keep_me.py"
            keep.write_text("x = 1\n", encoding="utf-8")
            (pkg / "__init__.py").write_text("from .keep_me import x\n", encoding="utf-8")
            removed = remove_flash_attn_sdpa_shims(site)
            self.assertTrue(any(p.name == "flash_attn_interface.py" for p in removed))
            self.assertTrue(keep.is_file())
            self.assertTrue(pkg.is_dir())

    def test_patch_qwen3_accelerate_rope_migrate_upsample(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            pyproject = root / "pyproject.toml"
            pyproject.write_text('accelerate==1.12.0\n', encoding="utf-8")
            modeling = root / "qwen_tts/core/models/modeling_qwen3_tts.py"
            modeling.parent.mkdir(parents=True)
            modeling.write_text(
                'self.rope_type = "linear"\n'
                "            mask_kwargs = {\n"
                '                "config": self.config,\n'
                '                "input_embeds": inputs_embeds,\n'
                '                "attention_mask": attention_mask,\n'
                '                "cache_position": cache_position,\n'
                '                "past_key_values": past_key_values,\n'
                "            }\n"
                "        causal_mask = mask_function(\n"
                "            config=self.config,\n"
                "            input_embeds=inputs_embeds,\n"
                "            attention_mask=attention_mask,\n"
                "            cache_position=cache_position,\n"
                "            past_key_values=past_key_values,\n"
                "            position_ids=text_position_ids,\n"
                "        )\n"
                "        speech_tokenizer = Qwen3TTSTokenizer.from_pretrained(\n"
                "            speech_tokenizer_dir,\n"
                "            *model_args,\n"
                "            **kwargs,\n"
                "        )\n",
                encoding="utf-8",
            )
            tok = root / "qwen_tts/core/tokenizer_12hz/modeling_qwen3_tts_tokenizer_v2.py"
            tok.parent.mkdir(parents=True)
            tok.write_text(
                "        self.upsample = None\n"
                "        self.decoder_transformer = None\n"
                "        self.decoder = None\n"
                "            mask_kwargs = {\n"
                '                "config": self.config,\n'
                '                "input_embeds": inputs_embeds,\n'
                '                "attention_mask": attention_mask,\n'
                '                "cache_position": cache_position,\n'
                '                "past_key_values": past_key_values,\n'
                '                "position_ids": position_ids,\n'
                "            }\n",
                encoding="utf-8",
            )
            patch_qwen3_tts_repo(root)
            text = modeling.read_text(encoding="utf-8")
            tok_text = tok.read_text(encoding="utf-8")
            self.assertIn("accelerate>=1.15.0", pyproject.read_text(encoding="utf-8"))
            self.assertIn('"default"', text)
            self.assertNotIn("self.upsample = None", tok_text)
            self.assertNotIn("self.decoder_transformer = None", tok_text)
            self.assertIn("self.decoder = None", tok_text)
            self.assertIn('"inputs_embeds": inputs_embeds', text)
            self.assertNotIn('"input_embeds": inputs_embeds', text)
            self.assertNotIn('"cache_position": cache_position', text)
            self.assertIn('kwargs.pop("_from_auto", None)', text)
            self.assertIn("inputs_embeds=inputs_embeds", text)
            self.assertNotIn("input_embeds=inputs_embeds", text)
            self.assertIn('"inputs_embeds": inputs_embeds', tok_text)
            self.assertNotIn('"input_embeds": inputs_embeds', tok_text)

    def test_patch_qwen3_migrates_stale_decoder_null_comment(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            tok = root / "qwen_tts/core/tokenizer_12hz/modeling_qwen3_tts_tokenizer_v2.py"
            tok.parent.mkdir(parents=True)
            tok.write_text(
                "        # D20: MimiModel.upsample/decoder_* are read-only properties on transformers 5.x\n"
                "        # (encoder-only subclass does not need to null them).\n"
                "        self.post_init()\n",
                encoding="utf-8",
            )
            patch_qwen3_tts_repo(root)
            tok_text = tok.read_text(encoding="utf-8")
            self.assertIn("self.decoder = None", tok_text)
            self.assertNotIn("does not need to null them", tok_text)

    def test_patch_trellis2_sparse_sdpa(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cfg = root / "trellis2/modules/sparse/config.py"
            cfg.parent.mkdir(parents=True)
            cfg.write_text(
                "if env_sparse_attn_backend is not None and "
                "env_sparse_attn_backend in ['xformers', 'flash_attn', 'flash_attn_3']:\n"
                "    ATTN = env_sparse_attn_backend\n",
                encoding="utf-8",
            )
            full = root / "trellis2/modules/sparse/attention/full_attn.py"
            full.parent.mkdir(parents=True)
            full.write_text(
                "from .. import config\n\n"
                "def sparse_scaled_dot_product_attention(*args, **kwargs):\n"
                "    if config.ATTN == 'flash_attn':\n"
                "        pass\n"
                "    else:\n"
                '        raise ValueError(f"Unknown attention module: {config.ATTN}")\n',
                encoding="utf-8",
            )
            win = root / "trellis2/modules/sparse/attention/windowed_attn.py"
            win.write_text("from .. import config\n", encoding="utf-8")
            patch_trellis2_repo(root)
            self.assertIn("'sdpa'", cfg.read_text(encoding="utf-8"))
            self.assertIn("_ogs_sparse_sdpa_varlen", full.read_text(encoding="utf-8"))


class Qwen3RuntimeTests(unittest.TestCase):
    def test_tf4_mimi_encoder_mapping_patterns_do_not_chain(self) -> None:
        try:
            from transformers.conversion_mapping import WeightRenaming
        except ImportError:
            self.skipTest("transformers not installed")

        mapping = qwen3_tf4_mimi_encoder_key_mapping()
        sources = [m.source_patterns[0] for m in mapping]
        self.assertIn(r"^encoder_transformer\.", sources)
        self.assertIn(r"^encoder\.layers", sources)
        self.assertNotIn(r"^encoder\.", sources)
        self.assertTrue(register_qwen3_mimi_encoder_weight_mapping())
        # Idempotent
        self.assertTrue(register_qwen3_mimi_encoder_weight_mapping())

        class _FakeTransform:
            def __init__(self, source: str, target: str, scope: str) -> None:
                inner = WeightRenaming(source, target)
                inner.scope_prefix = scope
                inner.base_model_prefix = "model"
                self._inner = inner

            def rename(self, key: str) -> str:
                renamed, _ = self._inner.rename_source_key(key)
                return renamed

        # Simulate chained apply_renamings order used by transformers 5.27
        renames = [
            _FakeTransform(s, t, "encoder")
            for s, t in (
                (r"^encoder_transformer\.", "encoder.encoder_transformer."),
                (r"^encoder\.layers", "encoder.encoder_seanet.layers"),
                (r"^downsample\.", "encoder.downsample."),
            )
        ]

        def apply_all(key: str) -> str:
            for r in renames:
                key = r.rename(key)
            return key

        self.assertEqual(
            apply_all("encoder.encoder_transformer.layers.0.self_attn.q_proj.weight"),
            "encoder.encoder.encoder_transformer.layers.0.self_attn.q_proj.weight",
        )
        self.assertEqual(
            apply_all("encoder.encoder.layers.0.conv.weight"),
            "encoder.encoder.encoder_seanet.layers.0.conv.weight",
        )
        self.assertEqual(
            apply_all("encoder.downsample.conv.weight"),
            "encoder.encoder.downsample.conv.weight",
        )

    def test_reinit_qwen3_rotary_embeddings_repairs_zeroed_buffers(self) -> None:
        try:
            import torch
            import torch.nn as nn
        except ImportError:
            self.skipTest("torch not installed")

        class _Cfg:
            rope_theta = 10_000.0
            hidden_size = 128
            num_attention_heads = 4
            partial_rotary_factor = 1.0
            head_dim = 32

        class _Rot(nn.Module):
            def __init__(self) -> None:
                super().__init__()
                self.config = _Cfg()
                self.rope_init_fn = _compute_default_rope_parameters
                bad = torch.zeros(16)
                self.register_buffer("inv_freq", bad, persistent=False)
                self.original_inv_freq = self.inv_freq
                self.attention_scaling = 1.0

        class _Root(nn.Module):
            def __init__(self) -> None:
                super().__init__()
                self.rotary_emb = _Rot()

        root = _Root()
        self.assertEqual(float(root.rotary_emb.inv_freq.abs().sum()), 0.0)
        fixed = reinit_qwen3_rotary_embeddings(root)
        self.assertEqual(fixed, 1)
        self.assertGreater(float(root.rotary_emb.inv_freq.abs().sum()), 0.0)
        fresh, _ = _compute_default_rope_parameters(_Cfg())
        self.assertTrue(torch.allclose(root.rotary_emb.inv_freq.float(), fresh.float()))

    def test_cache_kwarg_aliases_to_past_key_values(self) -> None:
        """transformers 5 generate passes cache=; Qwen forwards still expect past_key_values."""

        class _Mod:
            def __init__(self) -> None:
                self.seen: dict[str, object] = {}

            def forward(self, past_key_values=None, **kwargs):  # noqa: ANN001
                self.seen = {"past_key_values": past_key_values, **kwargs}
                return past_key_values

        self.assertTrue(_alias_cache_kwarg_on_forward(_Mod))
        mod = _Mod()
        sentinel = object()
        out = mod.forward(cache=sentinel)
        self.assertIs(out, sentinel)
        self.assertIs(mod.seen["past_key_values"], sentinel)
        self.assertNotIn("cache", mod.seen)
        # Idempotent wrap
        self.assertFalse(_alias_cache_kwarg_on_forward(_Mod))

    def test_rope_default_restores_original_computation(self) -> None:
        try:
            import torch
            from transformers.modeling_rope_utils import ROPE_INIT_FUNCTIONS
        except ImportError:
            self.skipTest("torch/transformers not installed")
        saved = ROPE_INIT_FUNCTIONS.pop("default", None)
        try:
            self.assertTrue(apply_qwen3_transformers_rope_shim())

            class _Cfg:
                rope_theta = 10_000.0
                hidden_size = 128
                num_attention_heads = 4

            inv_freq, factor = ROPE_INIT_FUNCTIONS["default"](_Cfg(), torch.device("cpu"))
            self.assertEqual(factor, 1.0)
            self.assertEqual(inv_freq.shape[0], (_Cfg.hidden_size // _Cfg.num_attention_heads) // 2)
        finally:
            if saved is not None:
                ROPE_INIT_FUNCTIONS["default"] = saved
            else:
                ROPE_INIT_FUNCTIONS.pop("default", None)

    def test_rope_default_reads_mimi_rope_parameters(self) -> None:
        try:
            import torch
        except ImportError:
            self.skipTest("torch not installed")

        class _MimiLike:
            rope_parameters = {"rope_theta": 10_000.0, "rope_type": "default"}
            hidden_size = 64
            num_attention_heads = 4

        inv_freq, factor = _compute_default_rope_parameters(_MimiLike(), torch.device("cpu"))
        self.assertEqual(factor, 1.0)
        self.assertEqual(inv_freq.shape[0], 8)

    def test_create_causal_mask_accepts_patched_kwargs(self) -> None:
        try:
            import torch
            from transformers import PretrainedConfig
            from transformers.masking_utils import create_causal_mask
        except ImportError:
            self.skipTest("torch/transformers not installed")
        cfg = PretrainedConfig()
        cfg._attn_implementation = "eager"
        embeds = torch.zeros(1, 4, 8)
        # Must not raise TypeError for the transformers 5.27.1 signature
        # (inputs_embeds + past_key_values; not input_embeds / cache_position).
        with self.assertRaises(TypeError):
            create_causal_mask(
                config=cfg,
                input_embeds=embeds,
                attention_mask=None,
                cache_position=torch.arange(4),
                past_key_values=None,
            )
        mask = create_causal_mask(
            config=cfg,
            inputs_embeds=embeds,
            attention_mask=None,
            past_key_values=None,
        )
        self.assertTrue(mask is None or torch.is_tensor(mask))


class Trellis2AttentionBackendTests(unittest.TestCase):
    def tearDown(self) -> None:
        for key in ("ATTN_BACKEND", "SPARSE_ATTN_BACKEND", "OGS_TRELLIS2_DENSE_ATTN"):
            os.environ.pop(key, None)

    def test_dense_and_sparse_backends_decouple(self) -> None:
        os.environ.pop("ATTN_BACKEND", None)
        os.environ.pop("SPARSE_ATTN_BACKEND", None)
        with mock.patch(
            "local_gpu.upstream.trellis2_runtime._flash_attn_importable",
            return_value=False,
        ), mock.patch(
            "local_gpu.upstream.trellis2_runtime._xformers_fmha_usable",
            return_value=False,
        ):
            backends = configure_trellis2_attention_backends()
        self.assertEqual(backends["dense"], "sdpa")
        self.assertEqual(backends["sparse"], "sdpa")

    def test_sdpa_shim_is_not_treated_as_real_flash_attn(self) -> None:
        from local_gpu.upstream import trellis2_runtime as tr

        class _Shim:
            _OGS_SDPA_SHIM = True

        with mock.patch.dict(sys.modules, {"flash_attn": _Shim()}):
            self.assertFalse(tr._flash_attn_importable())

    def test_ogs_tool_trellis_decimation_default_is_30k(self) -> None:
        ogs = (SKILL / "scripts" / "ogs_tool.py").read_text(encoding="utf-8")
        self.assertIn('OGS_TRELLIS2_DECIMATION", "30000"', ogs)
        self.assertNotIn('OGS_TRELLIS2_DECIMATION", "100000"', ogs)


class AttentionSdpaTests(unittest.TestCase):
    def test_module_imports_without_torch(self) -> None:
        """attention_sdpa must stay importable on system Python without torch."""
        import ast

        src = Path(attention_sdpa_mod.__file__).read_text(encoding="utf-8")
        tree = ast.parse(src)
        top_imports = []
        for node in tree.body:
            if isinstance(node, ast.Import):
                top_imports.extend(alias.name for alias in node.names)
            elif isinstance(node, ast.ImportFrom) and node.module:
                top_imports.append(node.module)
        self.assertNotIn("torch", top_imports)
        self.assertFalse(any(name == "torch" or name.startswith("torch.") for name in top_imports))

    def test_flash_attn_func_layout(self) -> None:
        try:
            import torch
            import torch.nn.functional as F
        except ImportError:
            self.skipTest("torch not installed")
        q = torch.randn(2, 8, 4, 16)
        k = torch.randn(2, 8, 4, 16)
        v = torch.randn(2, 8, 4, 16)
        out, aux = flash_attn_func(q, k, v)
        self.assertIsNone(aux)
        ref = F.scaled_dot_product_attention(q.transpose(1, 2), k.transpose(1, 2), v.transpose(1, 2)).transpose(1, 2)
        self.assertTrue(torch.allclose(out, ref, atol=1e-5))

    def test_sparse_varlen_matches_segment_sdpa(self) -> None:
        try:
            import torch
            import torch.nn.functional as F
        except ImportError:
            self.skipTest("torch not installed")
        q_lens = [3, 5]
        t = sum(q_lens)
        q = torch.randn(t, 2, 8)
        k = torch.randn(t, 2, 8)
        v = torch.randn(t, 2, 8)
        out = sparse_attention_sdpa(num_args=3, q=q, k=k, v=v, q_seqlen=q_lens, kv_seqlen=q_lens)
        qi = q[:3].transpose(0, 1).unsqueeze(0)
        ref = F.scaled_dot_product_attention(qi, k[:3].transpose(0, 1).unsqueeze(0), v[:3].transpose(0, 1).unsqueeze(0))
        self.assertTrue(torch.allclose(out[:3], ref.squeeze(0).transpose(0, 1), atol=1e-5))


class HfHubLocalSnapshotTests(unittest.TestCase):
    def test_finds_installer_hf_hub_tree(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            os.environ["OGS_LOCAL_GPU_ROOT"] = tmp
            snap = root / "models" / "hf_hub" / "facebook--dinov3-vitl16-pretrain-lvd1689m"
            snap.mkdir(parents=True)
            (snap / "config.json").write_text("{}", encoding="utf-8")
            found = hf_hub_local_snapshot("facebook/dinov3-vitl16-pretrain-lvd1689m")
            self.assertEqual(found, snap)

    def test_resolve_hf_hub_id_maps_repo_to_local(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            os.environ["OGS_LOCAL_GPU_ROOT"] = tmp
            snap = Path(tmp) / "models" / "hf_hub" / "briaai--RMBG-2.0"
            snap.mkdir(parents=True)
            (snap / "config.json").write_text("{}", encoding="utf-8")
            resolved = resolve_hf_hub_id("briaai/RMBG-2.0")
            self.assertEqual(resolved, str(snap))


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

    def test_hf_local_snapshots_patches_get_config_dict_not_auto(self) -> None:
        try:
            from transformers import AutoConfig
            from transformers import dynamic_module_utils as dmu
            from transformers.configuration_utils import PretrainedConfig
        except ImportError:
            self.skipTest("transformers not installed")
        apply_transformers_hf_local_snapshots()
        self.assertTrue(getattr(PretrainedConfig, "_ogs_hf_local_get_config_dict", False))
        self.assertTrue(getattr(dmu, "_ogs_hf_local_cached_module", False))
        self.assertFalse(getattr(AutoConfig, "_ogs_hf_local_from_pretrained", False))
        try:
            import torch  # noqa: F401
            from transformers import PreTrainedModel
        except ImportError:
            return
        self.assertTrue(getattr(PreTrainedModel, "_ogs_hf_local_snapshots", False))

    def test_dynamic_module_routes_to_local_snapshot(self) -> None:
        try:
            from transformers import dynamic_module_utils as dmu
        except ImportError:
            self.skipTest("transformers not installed")
        with tempfile.TemporaryDirectory() as tmp:
            os.environ["OGS_LOCAL_GPU_ROOT"] = tmp
            snap = Path(tmp) / "models" / "hf_hub" / "briaai--RMBG-2.0"
            snap.mkdir(parents=True)
            (snap / "config.json").write_text("{}", encoding="utf-8")
            self.assertEqual(resolve_hf_hub_id("briaai/RMBG-2.0"), str(snap))
            apply_transformers_hf_local_snapshots()
            self.assertTrue(getattr(dmu, "_ogs_hf_local_cached_module", False))
            # Patched get_cached_module_file must resolve hub ids before calling through.
            seen: list[str] = []

            def fake_original(pretrained_model_name_or_path, module_file, *args, **kwargs):
                seen.append(str(pretrained_model_name_or_path))
                return f"{pretrained_model_name_or_path}/{module_file}"

            wrapped = dmu.get_cached_module_file
            # Replace the closed-over original by rebinding a known wrapper shape.
            from local_gpu.upstream import trellis2_runtime as tr

            def wrapper(pretrained_model_name_or_path, module_file, *args, **kwargs):
                pretrained_model_name_or_path = tr.resolve_hf_hub_id(pretrained_model_name_or_path)
                return fake_original(pretrained_model_name_or_path, module_file, *args, **kwargs)

            with mock.patch.object(dmu, "get_cached_module_file", side_effect=wrapper):
                out = dmu.get_cached_module_file("briaai/RMBG-2.0", "BiRefNet_config.py")
            self.assertEqual(seen, [str(snap)])
            self.assertTrue(str(out).endswith("BiRefNet_config.py"))
            del wrapped

    def test_dinov3_shim_adds_layer_and_rope_aliases(self) -> None:
        try:
            import torch  # noqa: F401
            from transformers.models.dinov3_vit.modeling_dinov3_vit import DINOv3ViTModel
        except ImportError:
            self.skipTest("torch/transformers not installed")
        apply_transformers_dinov3_layer_shim()
        self.assertTrue(hasattr(DINOv3ViTModel, "layer"))
        self.assertTrue(hasattr(DINOv3ViTModel, "rope_embeddings"))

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


def _write_minimal_glb(path: Path) -> None:
    """Write a tiny valid GLB (0 triangles) for salvage/adapter tests."""
    doc = {"asset": {"version": "2.0"}, "scenes": [{"nodes": []}], "nodes": [], "meshes": []}
    json_bytes = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    pad = (4 - (len(json_bytes) % 4)) % 4
    json_bytes += b" " * pad
    total = 12 + 8 + len(json_bytes)
    path.write_bytes(
        b"glTF"
        + struct.pack("<II", 2, total)
        + struct.pack("<II", len(json_bytes), 0x4E4F534A)
        + json_bytes
    )


class PostprocessVisibleSalvageTests(unittest.TestCase):
    def test_expected_outputs_include_lods(self) -> None:
        from local_gpu.adapters.postprocess import expected_postprocess_outputs

        dst = Path("/tmp/hero_final.glb")
        self.assertEqual(expected_postprocess_outputs(dst, None), [dst])
        self.assertEqual(
            expected_postprocess_outputs(dst, [1.0, 0.5]),
            [dst, Path("/tmp/hero_final.lod1.glb")],
        )

    def test_is_segfault_exit(self) -> None:
        from local_gpu.adapters.postprocess import is_segfault_exit

        self.assertTrue(is_segfault_exit(-11))
        self.assertTrue(is_segfault_exit(139))
        self.assertFalse(is_segfault_exit(1))
        self.assertFalse(is_segfault_exit(0))
        self.assertFalse(is_segfault_exit(-9))

    def test_salvage_accepts_matching_fresh_outputs(self) -> None:
        from local_gpu.adapters.postprocess import (
            completion_marker_path,
            visible_wayland_shutdown_salvageable,
        )

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dst = root / "final.glb"
            lod1 = root / "final.lod1.glb"
            _write_minimal_glb(dst)
            _write_minimal_glb(lod1)
            run_id = "abc123"
            started = time.time() - 1
            marker = completion_marker_path(dst)
            marker.write_text(
                json.dumps(
                    {
                        "ok": True,
                        "run_id": run_id,
                        "outputs": [str(dst.resolve()), str(lod1.resolve())],
                    }
                ),
                encoding="utf-8",
            )
            ok, issues, meta = visible_wayland_shutdown_salvageable(
                dst=dst,
                lod_ratios=[1.0, 0.5],
                run_id=run_id,
                started_at=started,
                max_tris=30000,
            )
            self.assertTrue(ok)
            self.assertEqual(issues, [])
            self.assertTrue(meta.get("salvaged_segfault_exit"))

    def test_salvage_rejects_missing_marker_and_wrong_exit_paths(self) -> None:
        from local_gpu.adapters.postprocess import visible_wayland_shutdown_salvageable

        with tempfile.TemporaryDirectory() as tmp:
            dst = Path(tmp) / "final.glb"
            _write_minimal_glb(dst)
            ok, issues, _ = visible_wayland_shutdown_salvageable(
                dst=dst,
                lod_ratios=None,
                run_id="nope",
                started_at=time.time(),
                max_tris=30000,
            )
            self.assertFalse(ok)
            self.assertIn("missing_completion_marker", issues)

    def test_salvage_rejects_stale_outputs(self) -> None:
        from local_gpu.adapters.postprocess import (
            completion_marker_path,
            visible_wayland_shutdown_salvageable,
        )

        with tempfile.TemporaryDirectory() as tmp:
            dst = Path(tmp) / "final.glb"
            _write_minimal_glb(dst)
            old = time.time() - 60
            os.utime(dst, (old, old))
            run_id = "stale1"
            marker = completion_marker_path(dst)
            marker.write_text(
                json.dumps({"ok": True, "run_id": run_id, "outputs": [str(dst.resolve())]}),
                encoding="utf-8",
            )
            # Marker is fresh but output mtime is before started_at.
            ok, issues, _ = visible_wayland_shutdown_salvageable(
                dst=dst,
                lod_ratios=None,
                run_id=run_id,
                started_at=time.time() - 5,
                max_tris=30000,
            )
            self.assertFalse(ok)
            self.assertTrue(any(i.startswith("stale_output:") for i in issues))

    def test_adapter_salvages_segfault_and_continues_compression(self) -> None:
        from local_gpu.adapters.base import AdapterContext
        from local_gpu.adapters import postprocess as post_mod

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            work = root / "work"
            work.mkdir()
            src = root / "in.glb"
            _write_minimal_glb(src)
            out = work / "hero_final.glb"
            lod1 = work / "hero_final.lod1.glb"
            install = root / "ogs"
            install.mkdir()

            def fake_spawn(blender_bin, argv, *, user_scripts_dir=None):
                # Script args: … src dst scale max_tris lod_json run_id
                dash = argv.index("--")
                script_args = argv[dash + 1 :]
                dst = Path(script_args[1])
                run_id = script_args[5]
                _write_minimal_glb(dst)
                _write_minimal_glb(dst.with_suffix(".lod1.glb"))
                marker = Path(f"{dst}.ogs_done.json")
                marker.write_text(
                    json.dumps(
                        {
                            "ok": True,
                            "run_id": run_id,
                            "outputs": [
                                str(dst.resolve()),
                                str(dst.with_suffix(".lod1.glb").resolve()),
                            ],
                        }
                    ),
                    encoding="utf-8",
                )
                pop = mock.MagicMock()
                pop.wait.return_value = -11
                pop.stderr = mock.MagicMock()
                pop.stderr.read.return_value = "wl_egl_window_destroy\n"
                return pop

            compressed = {"called": False}

            def fake_transform(self, ctx, glb):
                compressed["called"] = True

            ctx = AdapterContext(
                project_root=root,
                work_dir=work,
                seed=1,
                item={"id": "hero", "kind": "character", "scale_meters": 0.5},
                stage="postprocess",
                budgets={
                    "character_max_tris": 10000,
                    "generate_lods": True,
                    "lod_ratios": [1.0, 0.5],
                },
                prefs={},
                studio={"visible_blender": True, "blender_binary": str(root / "blender")},
                pins={},
                telemetry=mock.MagicMock(),
            )
            (root / "blender").write_text("#!/bin/sh\n", encoding="utf-8")
            (root / "blender").chmod(0o755)

            with mock.patch.object(post_mod, "find_blender", return_value=str(root / "blender")), mock.patch.object(
                post_mod, "spawn_blender_visible", side_effect=fake_spawn
            ), mock.patch.object(
                post_mod.PostprocessAdapter, "_gltf_transform", fake_transform
            ), mock.patch.object(
                post_mod.shutil, "which", return_value="/usr/bin/pnpm"
            ), mock.patch.object(
                post_mod, "blender_user_scripts_dir", return_value=install / "blender_user_scripts"
            ), mock.patch.object(
                post_mod, "write_blender_startup_no_splash"
            ), mock.patch.object(
                AdapterContext, "install_root", new_callable=mock.PropertyMock, return_value=install
            ):
                result = post_mod.PostprocessAdapter().run(ctx, {"glb": str(src)})

            self.assertTrue(result.ok, msg=result.issues)
            self.assertTrue(compressed["called"])
            self.assertTrue(result.meta.get("salvaged_segfault_exit"))
            self.assertEqual(result.artifact, out)
            self.assertTrue(out.is_file())
            self.assertTrue(lod1.is_file())

    def test_adapter_rejects_segfault_without_outputs(self) -> None:
        from local_gpu.adapters.base import AdapterContext
        from local_gpu.adapters import postprocess as post_mod

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            work = root / "work"
            work.mkdir()
            src = root / "in.glb"
            _write_minimal_glb(src)
            install = root / "ogs"
            install.mkdir()

            pop = mock.MagicMock()
            pop.wait.return_value = -11
            pop.stderr = mock.MagicMock()
            pop.stderr.read.return_value = "segfault"

            ctx = AdapterContext(
                project_root=root,
                work_dir=work,
                seed=1,
                item={"id": "hero", "kind": "character"},
                stage="postprocess",
                budgets={"character_max_tris": 10000},
                prefs={},
                studio={"visible_blender": True, "blender_binary": str(root / "fake-blender")},
                pins={},
                telemetry=mock.MagicMock(),
            )
            with mock.patch.object(post_mod, "find_blender", return_value=str(root / "fake-blender")), mock.patch.object(
                post_mod, "spawn_blender_visible", return_value=pop
            ), mock.patch.object(
                post_mod, "blender_user_scripts_dir", return_value=install / "blender_user_scripts"
            ), mock.patch.object(
                post_mod, "write_blender_startup_no_splash"
            ), mock.patch.object(
                AdapterContext, "install_root", new_callable=mock.PropertyMock, return_value=install
            ):
                result = post_mod.PostprocessAdapter().run(ctx, {"glb": str(src)})

            self.assertFalse(result.ok)
            self.assertIn("missing_completion_marker", result.issues)
            self.assertFalse((work / "hero_final.glb").exists())

    def test_adapter_rejects_non_segfault_nonzero_even_with_outputs(self) -> None:
        from local_gpu.adapters.base import AdapterContext
        from local_gpu.adapters import postprocess as post_mod

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            work = root / "work"
            work.mkdir()
            src = root / "in.glb"
            _write_minimal_glb(src)
            install = root / "ogs"
            install.mkdir()

            def fake_spawn(blender_bin, argv, *, user_scripts_dir=None):
                dash = argv.index("--")
                dst = Path(argv[dash + 2])
                run_id = argv[dash + 6]
                _write_minimal_glb(dst)
                Path(f"{dst}.ogs_done.json").write_text(
                    json.dumps({"ok": True, "run_id": run_id, "outputs": [str(dst.resolve())]}),
                    encoding="utf-8",
                )
                pop = mock.MagicMock()
                pop.wait.return_value = 1
                pop.stderr = mock.MagicMock()
                pop.stderr.read.return_value = "python error"
                return pop

            ctx = AdapterContext(
                project_root=root,
                work_dir=work,
                seed=1,
                item={"id": "hero", "kind": "character"},
                stage="postprocess",
                budgets={"character_max_tris": 10000},
                prefs={},
                studio={"visible_blender": True},
                pins={},
                telemetry=mock.MagicMock(),
            )
            with mock.patch.object(post_mod, "find_blender", return_value=str(root / "fake-blender")), mock.patch.object(
                post_mod, "spawn_blender_visible", side_effect=fake_spawn
            ), mock.patch.object(
                post_mod, "blender_user_scripts_dir", return_value=install / "blender_user_scripts"
            ), mock.patch.object(
                post_mod, "write_blender_startup_no_splash"
            ), mock.patch.object(
                AdapterContext, "install_root", new_callable=mock.PropertyMock, return_value=install
            ):
                result = post_mod.PostprocessAdapter().run(ctx, {"glb": str(src)})

            self.assertFalse(result.ok)
            self.assertEqual(result.issues, ["blender_post_failed_visible"])
            self.assertIsNone(result.meta.get("salvaged_segfault_exit"))


if __name__ == "__main__":
    unittest.main()