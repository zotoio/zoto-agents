"""Smoke tests for local-GPU OSV scan helper."""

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
SCAN = ROOT / "skills" / "ai-asset-pipeline" / "scripts" / "scan_local_gpu_deps.py"
SKILL = ROOT / "skills" / "ai-asset-pipeline"
sys.path.insert(0, str(SKILL))

import importlib.util

_spec = importlib.util.spec_from_file_location("scan_local_gpu_deps", SCAN)
assert _spec and _spec.loader
scan_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(scan_mod)


class LocalGpuSecurityScanTests(unittest.TestCase):
    @unittest.skipUnless(os.environ.get("OGS_VERIFY_OSV_SCAN") == "1", "set OGS_VERIFY_OSV_SCAN=1 for live OSV scan")
    def test_scan_script_runs_live(self) -> None:
        proc = subprocess.run(
            [
                sys.executable,
                str(SCAN),
                "--out",
                "/tmp/d20-osv-scan-test.json",
                "--skip-pip-resolve",
            ],
            capture_output=True,
            text=True,
            cwd=str(ROOT),
            timeout=180,
        )
        self.assertEqual(proc.returncode, 0, msg=proc.stderr)
        report = json.loads(Path("/tmp/d20-osv-scan-test.json").read_text(encoding="utf-8"))
        self.assertIn("summary", report)
        self.assertIn("distinct_vulnerabilities", report["installed"])
        self.assertIn("osv_vuln_records", report["installed"])
        self.assertGreater(report["installed"]["package_rows"], 10)

    def test_minimum_version_not_scanned_as_installed(self) -> None:
        text = "numpy>=1.26.0\nrequests==2.32.0\n"
        parsed = scan_mod.parse_requirements_text(text)
        self.assertEqual(parsed[0][2], ">=")
        upstream_rows = [
            (n, v, op)
            for n, v, op in parsed
            if op == "=="
        ]
        self.assertEqual(len(upstream_rows), 1)
        self.assertEqual(upstream_rows[0][0], "requests")

    def test_vulnerability_canonical_id_prefers_cve(self) -> None:
        vuln = {
            "id": "GHSA-xxxx-yyyy-zzzz",
            "aliases": ["CVE-2026-12345", "PYSEC-2026-1"],
        }
        self.assertEqual(scan_mod.vulnerability_canonical_id(vuln), "CVE-2026-12345")

    def test_osv_report_fanout_shared_package_to_all_tools(self) -> None:
        packages = [
            ("comfyui", "torch", "2.14.1", "stack:comfyui"),
            ("trellis2", "torch", "2.14.1", "stack:trellis2"),
        ]
        vuln = {"id": "GHSA-test-shared-torch", "summary": "example", "aliases": []}
        with mock.patch.object(scan_mod, "osv_query_batch", return_value=[{"vulns": [vuln]}]):
            _adv, by_tool, raw = scan_mod.osv_report(packages)
        self.assertEqual(raw, 2)
        self.assertIn("GHSA-test-shared-torch", by_tool.get("comfyui", []))
        self.assertIn("GHSA-test-shared-torch", by_tool.get("trellis2", []))

    def test_bundled_ace_step_excluded_without_venv(self) -> None:
        pins = json.loads((ROOT / "skills/ai-asset-pipeline/references/upstream-pins.json").read_text(encoding="utf-8"))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            rows = scan_mod.bundled_packages(pins, root)
            tools = {r[0] for r in rows}
            self.assertNotIn("ace_step", tools)

    def test_packages_from_installed_venvs_includes_bootstrap(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            boot = root / "venvs" / "_bootstrap" / "bin" / "python"
            boot.parent.mkdir(parents=True)
            boot.write_text("#!/bin/sh\nexit 0\n")
            boot.chmod(0o755)
            with mock.patch.object(subprocess, "check_output", return_value="setuptools==84.1.0\n"):
                rows = scan_mod.packages_from_installed_venvs(root, ("trellis2",))
            tools = {r[0] for r in rows}
            self.assertIn("_bootstrap", tools)

    def test_osv_report_passes_custom_ecosystem(self) -> None:
        captured: list[list[dict]] = []

        def fake_batch(queries):
            captured.append(list(queries))
            return [{"vulns": [{"id": "GHSA-p4f5-76q4-ffq7", "aliases": []}]}]

        with mock.patch.object(scan_mod, "osv_query_batch", side_effect=fake_batch):
            adv, _by_tool, raw = scan_mod.osv_report(
                [("mesh2motion", "vite", "8.3.6", "npm_dev_dependency")],
                ecosystem="npm",
            )
        self.assertEqual(captured[0][0]["package"]["ecosystem"], "npm")
        self.assertEqual(raw, 1)
        self.assertIn("GHSA-p4f5-76q4-ffq7", adv)


if __name__ == "__main__":
    unittest.main()