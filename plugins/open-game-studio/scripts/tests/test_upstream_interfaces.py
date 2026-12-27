import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills/ai-asset-pipeline"
sys.path.insert(0, str(SKILL))

from local_gpu.upstream import commands  # noqa: E402


class UpstreamCommandContractTests(unittest.TestCase):
    def test_trellis2_cli_contract(self):
        py = Path("/venv/trellis2/bin/python")
        cmd = commands.trellis2_image_to_3d(py, "in.png", "out.glb", 7)
        self.assertEqual(cmd[0], str(py))
        self.assertTrue(str(cmd[1]).endswith("trellis2_image_to_3d.py"))
        self.assertIn("--image", cmd)
        self.assertIn("in.png", cmd)

    def test_skintokens_matches_demo_cli(self):
        py = Path("/venv/skintokens/bin/python")
        demo = Path("/src/skintokens/demo.py")
        cmd = commands.skintokens_rig(py, demo, "a.glb", "b.glb")
        self.assertEqual(cmd[1], str(demo))
        self.assertEqual(cmd[2:6], ["--input", "a.glb", "--output", "b.glb"])
        self.assertIn("--use_transfer", cmd)

    def test_kimodo_generate_uses_module_cli(self):
        cmd = commands.kimodo_generate_bvh(Path("/py"), "walk cycle", "/tmp/motion", 3, "Kimodo-SOMA-RP-v1.2")
        self.assertIn("-m", cmd)
        self.assertIn("kimodo.scripts.generate", cmd)
        self.assertIn("--bvh", cmd)

    def test_pins_include_nvidia_deps(self):
        pins = json.loads((SKILL / "references/upstream-pins.json").read_text(encoding="utf-8"))
        self.assertIn("nvdiffrast", pins["nvidia_deps"])
        self.assertIn("commit", pins["nvidia_deps"]["nvdiffrast"])

    def test_pins_include_pytorch_stacks(self):
        pins = json.loads((SKILL / "references/upstream-pins.json").read_text(encoding="utf-8"))
        trellis = pins["trellis2_python_stack"]
        self.assertEqual(trellis["torch"], "2.14.1")
        self.assertEqual(trellis["flash_attn"], "2.8.3.post2")
        self.assertEqual(trellis["transformers"], "5.27.1")
        self.assertIn("pytorch_index", trellis)
        comfy = pins["comfyui_python_stack"]
        self.assertEqual(comfy["torch"], "2.16.0")
        self.assertNotEqual(comfy["torch"], "2.8.0")

    def test_repo_commits_are_full_shas(self):
        pins = json.loads((SKILL / "references/upstream-pins.json").read_text(encoding="utf-8"))
        for tool, meta in (pins.get("repos") or {}).items():
            if tool == "gltf_transform":
                continue
            commit = meta.get("commit")
            self.assertRegex(commit, r"^[0-9a-f]{40}$", msg=f"{tool} commit not 40-char sha: {commit}")

    def test_handoff_sets_visible_blender_on_zoto(self):
        import os
        from local_gpu.handoff import compile_batch_manifest

        handoff = {
            "version": 1,
            "phase": "production_handoff",
            "approved_design": {"brief_path": "design/brief.md", "approved_at": "2026-01-01T00:00:00Z"},
            "quality": {"preset": "prototype", "platforms": ["web"], "seed": 1},
            "asset_requests": [{"id": "hero", "kind": "character"}],
        }
        os.environ["OGS_STUDIO_PROFILE"] = "zoto"
        manifest = compile_batch_manifest(handoff, ROOT, SKILL)
        self.assertTrue((manifest.get("studio") or {}).get("visible_blender"))
        os.environ.pop("OGS_STUDIO_PROFILE", None)

    def test_install_dry_run_plan(self):
        proc = subprocess.run(
            [sys.executable, str(SKILL / "scripts/setup_local_gpu.py"), "--dry-run"],
            capture_output=True,
            text=True,
            cwd=str(ROOT),
        )
        self.assertEqual(proc.returncode, 0, msg=proc.stderr)
        plan = json.loads(proc.stdout)
        self.assertIn("steps", plan)
        self.assertTrue(any(s.get("action") == "trellis_rerunnable_install" for s in plan["steps"]))


class PinFetchTests(unittest.TestCase):
    @unittest.skipUnless(os.environ.get("OGS_VERIFY_PIN_FETCH") == "1", "set OGS_VERIFY_PIN_FETCH=1 to hit GitHub")
    def test_pinned_commits_exist_on_origin(self):
        pins = json.loads((SKILL / "references/upstream-pins.json").read_text(encoding="utf-8"))
        for tool, meta in (pins.get("repos") or {}).items():
            if tool == "gltf_transform":
                continue
            url = meta["url"].replace(".git", "")
            commit = meta["commit"]
            proc = subprocess.run(
                ["git", "ls-remote", url, commit],
                capture_output=True,
                text=True,
                timeout=60,
            )
            self.assertEqual(proc.returncode, 0, msg=f"{tool}: {proc.stderr}")
            line = proc.stdout.strip().splitlines()
            self.assertTrue(line, msg=f"{tool}: no ref for {commit}")
            self.assertTrue(line[0].startswith(commit), msg=line[0])


class McpManifestTests(unittest.TestCase):
    def test_root_mcp_json_plugin_root_args(self):
        mcp = json.loads((ROOT / "mcp.json").read_text(encoding="utf-8"))
        srv = mcp["mcpServers"]["d20-open-game-studio"]
        self.assertEqual(srv["command"], "python3")
        joined = " ".join(srv["args"])
        self.assertIn("${PLUGIN_ROOT}", joined)
        self.assertIn("d20_mcp_server.py", joined)
        self.assertNotIn("OGS_LOCAL_GPU_ROOT", srv.get("env") or {})


class McpNdjsonTests(unittest.TestCase):
    def test_initialize_roundtrip(self):
        mcp_path = SKILL / "mcp" / "d20_mcp_server.py"
        init = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
        proc = subprocess.run(
            [sys.executable, str(mcp_path)],
            input=init + "\n",
            capture_output=True,
            text=True,
            timeout=10,
            cwd=str(ROOT),
        )
        self.assertEqual(proc.returncode, 0, msg=proc.stderr)
        line = proc.stdout.strip().splitlines()[0]
        resp = json.loads(line)
        self.assertEqual(resp["id"], 1)
        self.assertIn("protocolVersion", resp["result"])


class BlenderPostprocessTest(unittest.TestCase):
    def test_blender_postprocess_if_available(self):
        if subprocess.run(["which", "blender"], capture_output=True).returncode != 0:
            self.skipTest("blender not installed")
        with tempfile.TemporaryDirectory() as tmp:
            tmp_p = Path(tmp)
            mock_glb = SKILL / "local_gpu/fixtures/mesh.glb"
            if not mock_glb.is_file():
                proc = subprocess.run(
                    [
                        sys.executable,
                        str(SKILL / "scripts/ogs_asset_batch.py"),
                        "--project",
                        tmp,
                        "--manifest",
                        str(SKILL / "examples/batch-demo.mock.json"),
                        "--mock",
                    ],
                    capture_output=True,
                    text=True,
                    cwd=str(ROOT),
                )
                self.assertEqual(proc.returncode, 0)
                summary = json.loads(proc.stdout)
                mock_glb = Path(summary["items"][0]["output"])
            out = tmp_p / "out.glb"
            script = SKILL / "local_gpu/blender_scripts/postprocess_glb.py"
            res = subprocess.run(
                ["blender", "-b", "--factory-startup", "-P", str(script), "--", str(mock_glb), str(out), "1.0", "30000", "[1.0,0.5]"],
                capture_output=True,
                text=True,
            )
            self.assertEqual(res.returncode, 0, msg=res.stderr[-500:])
            self.assertTrue(out.is_file())


if __name__ == "__main__":
    unittest.main()