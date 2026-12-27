import json
import os
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills/ai-asset-pipeline"
sys_path = str(SKILL)
import sys

sys.path.insert(0, sys_path)

from local_gpu.install.hf import hub_path_with_local_dir, install_hub_file  # noqa: E402
from local_gpu.model_catalog import (  # noqa: E402
    comfy_asset_path,
    configured_hf_file_downloads,
    expected_comfy_assets,
    expected_model_dir,
    load_pins,
    runtime_lookup_paths,
    trellis2_companion_runtime_path,
)
from local_gpu.upstream.paths import comfy_models_dir, default_install_root, install_root  # noqa: E402


class InstallLayoutTests(unittest.TestCase):
    def setUp(self) -> None:
        self.pins = load_pins(SKILL)

    def tearDown(self) -> None:
        os.environ.pop("OGS_LOCAL_GPU_ROOT", None)
        os.environ.pop("PLUGIN_DATA", None)

    def test_mcp_json_matches_default_install_root(self) -> None:
        mcp = json.loads((ROOT / "mcp.json").read_text(encoding="utf-8"))
        srv = mcp["mcpServers"]["d20-open-game-studio"]
        env = srv.get("env") or {}
        self.assertNotIn("OGS_LOCAL_GPU_ROOT", env, "mcp.json must not override install root")
        self.assertEqual(install_root(), default_install_root())

    def test_ogs_local_gpu_root_override(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            os.environ["OGS_LOCAL_GPU_ROOT"] = tmp
            self.assertEqual(install_root(), Path(tmp).resolve())

    def test_comfy_assets_match_catalog(self) -> None:
        for pack in ("z_image_turbo", "flux2_klein"):
            spec = self.pins["models"][pack]
            for asset in spec["assets"]:
                path = comfy_asset_path(asset)
                self.assertEqual(path.parent, comfy_models_dir(asset["comfy_folder"]))
                self.assertEqual(path.name, asset["local_name"])
                self.assertTrue(asset["hf_path"].endswith(path.name))

    def test_hub_nested_path_moves_to_flat_comfy_dest(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            local_dir = Path(tmp) / "vae"
            hf_path = "split_files/vae/ae.safetensors"
            nested = hub_path_with_local_dir(local_dir, hf_path)
            nested.parent.mkdir(parents=True, exist_ok=True)
            nested.write_bytes(b"test")
            target = local_dir / "ae.safetensors"
            install_hub_file(nested, target)
            self.assertTrue(target.is_file())
            self.assertFalse(nested.is_file())

    def test_dry_run_plan_lists_comfy_files(self) -> None:
        from local_gpu.install.core import plan_steps

        with tempfile.TemporaryDirectory() as tmp:
            steps = plan_steps(["comfyui"], self.pins, Path(tmp))
            comfy_steps = [s for s in steps if s.get("action") == "comfy_assets"]
            self.assertEqual(len(comfy_steps), 2)
            by_pack = {s["pack"]: s for s in comfy_steps}
            z_paths = {Path(p).name for p in by_pack["z_image_turbo"]["files"]}
            self.assertIn("z_image_turbo_bf16.safetensors", z_paths)
            self.assertIn("qwen_3_4b.safetensors", z_paths)
            self.assertIn("ae.safetensors", z_paths)

    def test_runtime_lookups_under_install_root(self) -> None:
        os.environ["OGS_LOCAL_GPU_ROOT"] = "/tmp/ogs-test-root"
        lookups = runtime_lookup_paths(self.pins)
        root = Path("/tmp/ogs-test-root")
        self.assertEqual(lookups["install_root"], root.resolve())
        self.assertEqual(lookups["comfyui_output"], root / "src" / "comfyui" / "output")
        self.assertEqual(lookups["trellis2_weights"], expected_model_dir(self.pins, "trellis2"))

    def test_trellis_companion_runtime_under_pipeline_prefix(self) -> None:
        os.environ["OGS_LOCAL_GPU_ROOT"] = "/tmp/ogs-test-root"
        companion = self.pins["models"]["trellis2"]["companion"]
        self.assertEqual(companion.get("runtime_prefix"), "microsoft/TRELLIS-image-large")
        for rel in companion["hf_paths"]:
            path = trellis2_companion_runtime_path(self.pins, rel)
            self.assertIn("microsoft/TRELLIS-image-large", str(path))
            self.assertTrue(str(path).endswith(rel))

    def test_hf_revisions_are_commit_shas(self) -> None:
        for key, spec in (self.pins.get("models") or {}).items():
            rev = spec.get("revision")
            if not rev or key == "hunyuan3d_21":
                continue
            self.assertRegex(rev, r"^[0-9a-f]{40}$", msg=f"{key} revision must be HF commit sha, got {rev!r}")
        for row in configured_hf_file_downloads(self.pins):
            self.assertRegex(row["revision"], r"^[0-9a-f]{40}$")

    @unittest.skipUnless(os.environ.get("OGS_VERIFY_HF_PATHS") == "1", "set OGS_VERIFY_HF_PATHS=1 to hit Hugging Face")
    def test_configured_hf_paths_exist_at_pinned_revision(self) -> None:
        import urllib.error
        import urllib.request

        def tree_paths(repo: str, revision: str) -> set[str]:
            url = f"https://huggingface.co/api/models/{repo}/tree/{revision}?recursive=1"
            with urllib.request.urlopen(url, timeout=60) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            return {entry["path"] for entry in data if entry.get("type") == "file"}

        for row in configured_hf_file_downloads(self.pins):
            try:
                files = tree_paths(row["hf_repo"], row["revision"])
            except urllib.error.HTTPError as err:
                self.fail(f"{row['hf_repo']}@{row['revision'][:8]} tree failed: {err}")
            self.assertIn(
                row["hf_path"],
                files,
                msg=f"{row['hf_repo']}@{row['revision'][:8]} missing {row['hf_path']}",
            )


if __name__ == "__main__":
    unittest.main()