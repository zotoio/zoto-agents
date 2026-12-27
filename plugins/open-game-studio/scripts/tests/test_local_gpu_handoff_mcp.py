import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills/ai-asset-pipeline"
sys.path.insert(0, str(SKILL))

from local_gpu.handoff import compile_batch_manifest, validate_handoff  # noqa: E402
from local_gpu.presets import resolve_budgets  # noqa: E402
from local_gpu.compose import compose_workflow, check_external_skill  # noqa: E402


class HandoffPresetTests(unittest.TestCase):
    def test_prototype_web_cap_30k(self):
        b = resolve_budgets(SKILL, preset_name="prototype", platforms=["web"])
        self.assertLessEqual(b["character_max_tris"], 30000)

    def test_uhd_desktop_exceeds_prototype_cap(self):
        b = resolve_budgets(SKILL, preset_name="uhd_production", platforms=["desktop_uhd", "web"])
        self.assertGreater(b["character_max_tris"], 30000)
        self.assertTrue(b["generate_lods"])

    def test_handoff_requires_brief(self):
        with tempfile.TemporaryDirectory() as tmp:
            proj = Path(tmp)
            (proj / "design").mkdir()
            brief = proj / "design/game-brief.md"
            brief.write_text("# brief\n", encoding="utf-8")
            handoff = json.loads((SKILL / "examples/production-handoff.mock.json").read_text(encoding="utf-8"))
            handoff["approved_design"]["brief_path"] = "design/game-brief.md"
            issues = validate_handoff(handoff, proj)
            self.assertEqual(issues, [])
            manifest = compile_batch_manifest(handoff, proj, SKILL)
            self.assertEqual(manifest["quality_preset"], "uhd_production")
            self.assertIn("desktop_uhd", manifest["platforms"])


class McpToolTests(unittest.TestCase):
    def test_compose_uhd_phase(self):
        out = compose_workflow("uhd_production", "uhd_production")
        self.assertTrue(out["ok"])
        ids = [s["skill"] for s in out["skills"]]
        self.assertIn("ai-asset-pipeline", ids)

    def test_external_skill_denied_by_default(self):
        out = check_external_skill("unknown-skill", "https://example.com/x", "deadbeef")
        self.assertFalse(out["admitted"])

    def test_batch_mock_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            proj = Path(tmp)
            manifest = proj / "batch.json"
            manifest.write_text((SKILL / "examples/batch-demo.mock.json").read_text(encoding="utf-8"), encoding="utf-8")
            script = SKILL / "scripts/ogs_asset_batch.py"
            res = subprocess.run(
                [sys.executable, str(script), "--project", str(proj), "--manifest", str(manifest), "--mock"],
                capture_output=True,
                text=True,
                cwd=str(ROOT),
            )
            self.assertEqual(res.returncode, 0, msg=res.stderr)
            summary = json.loads(res.stdout)
            self.assertTrue(summary.get("ok"))

    def test_mcp_server_tool_dispatch(self):
        import importlib.util

        path = SKILL / "mcp" / "d20_mcp_server.py"
        spec = importlib.util.spec_from_file_location("d20_mcp_server", path)
        mod = importlib.util.module_from_spec(spec)
        assert spec.loader is not None
        spec.loader.exec_module(mod)
        server = mod.D20McpServer()
        out = server._call_tool("d20_workflow_compose", {"phase": "scaffold", "preset": "prototype"})
        self.assertTrue(out["ok"])


if __name__ == "__main__":
    unittest.main()