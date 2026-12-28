"""Offline/mockable unit tests for Jev visual-QA gate, Hero Asset Build CLI, and D20 MCP tools."""

from __future__ import annotations

import http.server
import importlib.util
import json
import os
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import zlib
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills" / "ai-asset-pipeline"
sys.path.insert(0, str(SKILL))

from local_gpu.hero_asset import (  # noqa: E402
    render_glb_turntable,
    run_hero_asset_build,
    turntable_marker_path,
    turntable_wayland_salvageable,
)
from local_gpu.install.hf_auth import inference_env, strip_secret_env  # noqa: E402
from local_gpu.studio import blender_env_for_studio  # noqa: E402
from local_gpu.visual_qa import (  # noqa: E402
    JEV_VISION_PIN,
    build_systemone_request,
    default_mock_systemone_response,
    discover_gameplay_frames,
    evaluate_systemone_response,
    redact_secrets,
    resolve_base_url,
    resolve_jev_api_key,
    resolve_vision_model,
    run_visual_qa,
)


def _make_png(width: int = 32, height: int = 32, color: tuple[int, int, int] = (140, 110, 80)) -> bytes:
    r, g, b = color
    raw = bytearray()
    for _y in range(height):
        raw.append(0)
        for _x in range(width):
            raw.extend((r, g, b, 255))

    def chunk(tag: bytes, payload: bytes) -> bytes:
        crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw))) + chunk(b"IEND", b"")


def _write_glb_with_tris(path: Path, triangle_count: int) -> None:
    """Write a minimal valid GLB declaring triangle_count triangles via accessor count."""
    doc = {
        "asset": {"version": "2.0"},
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1, "mode": 4}]}],
        "accessors": [
            {"count": max(3, triangle_count), "componentType": 5126, "type": "VEC3"},
            {"count": triangle_count * 3, "componentType": 5125, "type": "SCALAR"},
        ],
    }
    json_bytes = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    json_bytes += b" " * ((4 - (len(json_bytes) % 4)) % 4)
    total = 12 + 8 + len(json_bytes)
    path.write_bytes(
        b"glTF"
        + struct.pack("<II", 2, total)
        + struct.pack("<II", len(json_bytes), 0x4E4F534A)
        + json_bytes
    )


def _valid_safetensors_lora() -> dict:
    return {
        "name": "styles/highland_felt_v1.safetensors",
        "base_model": "flux2_klein",
        "loader": "LoraLoaderModelOnly",
        "strength_model": 0.75,
        "trigger_words": ["highland_felt_v1"],
        "provenance": {
            "source": "huggingface",
            "hf_repo": "zotoio/highland-felt-lora",
            "revision": "a" * 40,
            "base_model_version": "FLUX.2-klein-4B (Apache-2.0)",
            "license": "Apache-2.0",
        },
    }


def _load_mcp_module():
    path = SKILL / "mcp" / "d20_mcp_server.py"
    spec = importlib.util.spec_from_file_location("d20_mcp_server_vqa_test", path)
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


class JevVisualQaCoreTests(unittest.TestCase):
    def test_api_key_resolution_prefers_jev_and_never_leaks_to_child_env(self) -> None:
        key = resolve_jev_api_key({"TYPESAFE_API_KEY": "ts_key", "JEV_API_KEY": "jev_primary"})
        self.assertEqual(key, ("JEV_API_KEY", "jev_primary"))
        fallback = resolve_jev_api_key({"TYPESAFE_API_KEY": "ts_only"})
        self.assertEqual(fallback, ("TYPESAFE_API_KEY", "ts_only"))
        self.assertIsNone(resolve_jev_api_key({}))

        dirty = {"PATH": "/usr/bin", "JEV_API_KEY": "secret_jev_val", "TYPESAFE_API_KEY": "secret_ts_val"}
        for stripped in (
            strip_secret_env(dirty),
            inference_env(dirty),
            blender_env_for_studio(dirty),
        ):
            self.assertNotIn("JEV_API_KEY", stripped)
            self.assertNotIn("TYPESAFE_API_KEY", stripped)
            self.assertEqual(stripped["PATH"], "/usr/bin")

    def test_vision_model_pin_and_base_url_validation(self) -> None:
        self.assertEqual(resolve_vision_model("jev-latest"), JEV_VISION_PIN)
        self.assertEqual(resolve_vision_model(None, env={}), JEV_VISION_PIN)
        self.assertEqual(resolve_base_url("https://api.typesafe.ai/"), "https://api.typesafe.ai")
        self.assertEqual(resolve_base_url("http://127.0.0.1:9999"), "http://127.0.0.1:9999")
        with self.assertRaises(ValueError):
            resolve_base_url("http://evil.example.com")

    def test_redact_secrets_strips_bearer_and_explicit_tokens(self) -> None:
        raw = "HTTP 401 Authorization: Bearer super_secret_tok_999 failed for super_secret_tok_999"
        cleaned = redact_secrets(raw, ("super_secret_tok_999",))
        self.assertNotIn("super_secret_tok_999", cleaned)
        self.assertIn("Bearer <redacted>", cleaned)

    def test_asset_mode_dry_run_and_mock_pass_fail(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            style_ref = root / "org1.jpg"
            style_ref.write_bytes(b"\xff\xd8\xff\xe0MOCKJPEGDATA")
            sheet = root / "hero_turntable.png"
            sheet.write_bytes(_make_png(64, 64))
            good_glb = root / "hero_ok.glb"
            _write_glb_with_tris(good_glb, 18500)
            heavy_glb = root / "hero_heavy.glb"
            _write_glb_with_tris(heavy_glb, 31000)

            dry = run_visual_qa(
                mode="asset",
                candidates={"turntable": sheet},
                style_ref=style_ref,
                glb_path=good_glb,
                dry_run=True,
            )
            self.assertTrue(dry["ok"])
            self.assertTrue(dry["pass"])
            self.assertEqual(dry["source"], "dry_run")
            self.assertEqual(dry["request_preview"]["headers"]["TypeSafe-Danger-Zone-Images"], "true")
            self.assertEqual(dry["request_preview"]["headers"]["Authorization"], "Bearer <redacted>")
            self.assertEqual(dry["request_preview"]["asset_count"], 2)
            self.assertEqual(dry["budget_checks"]["glb"]["triangle_count"], 18500)

            passed = run_visual_qa(
                mode="asset",
                candidates={"turntable": sheet},
                style_ref=style_ref,
                glb_path=good_glb,
                mock=True,
                mock_verdict="pass",
            )
            self.assertTrue(passed["pass"])
            self.assertGreaterEqual(passed["score"], 0.75)
            self.assertEqual(passed["findings"], [])
            self.assertEqual(passed["fix_instructions"], [])

            failed = run_visual_qa(
                mode="asset",
                candidates={"turntable": sheet},
                style_ref=style_ref,
                glb_path=heavy_glb,
                mock=True,
                mock_verdict="fail",
            )
            self.assertFalse(failed["pass"])
            cats = {f["category"] for f in failed["findings"]}
            self.assertIn("mesh_decimation", cats)
            self.assertIn("texture_speckles", cats)
            self.assertIn("mesh_budget", cats)
            self.assertIsNotNone(failed["defect_box"])
            self.assertTrue(len(failed["fix_instructions"]) >= 3)

    def test_gameplay_mode_discovery_and_fps_report_gate(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            style_ref = root / "org1.jpg"
            style_ref.write_bytes(b"\xff\xd8\xff\xe0MOCKJPEG")
            kdir = root / "keyframes"
            kdir.mkdir()
            for slot in ("hero_closeup", "wide_shot", "action_frame", "hud_frame"):
                (kdir / f"{slot}.png").write_bytes(_make_png(32, 32))

            discovered = discover_gameplay_frames(kdir)
            self.assertEqual(set(discovered.keys()), {"hero_closeup", "wide_shot", "action_frame", "hud_frame"})

            fps_rep = root / "capture-report.json"
            fps_rep.write_text(
                json.dumps(
                    {
                        "fps": 60,
                        "consoleErrors": 0,
                        "pageErrors": 0,
                        "failedRequests": 0,
                        "softwareGpu": False,
                    }
                ),
                encoding="utf-8",
            )
            ok = run_visual_qa(
                mode="gameplay",
                candidates=discovered,
                style_ref=style_ref,
                fps_report_path=fps_rep,
                mock=True,
                mock_verdict="pass",
            )
            self.assertTrue(ok["pass"])
            self.assertIn("tilt_shift_wide_shots", ok["checks"])
            self.assertIn("ui_title_no_clipping", ok["checks"])
            self.assertIn("contact_shadows_grounded", ok["checks"])

            bad_rep = root / "capture-bad.json"
            bad_rep.write_text(
                json.dumps(
                    {
                        "fps": 30,
                        "consoleErrors": 2,
                        "pageErrors": 0,
                        "failedRequests": 1,
                        "softwareGpu": True,
                    }
                ),
                encoding="utf-8",
            )
            fail = run_visual_qa(
                mode="gameplay",
                candidates=discovered,
                style_ref=style_ref,
                fps_report_path=bad_rep,
                mock=True,
                mock_verdict="pass",
            )
            self.assertFalse(fail["pass"])
            cats = {f["category"] for f in fail["findings"]}
            self.assertIn("performance_60fps", cats)
            self.assertIn("runtime_errors", cats)
            self.assertIn("gpu_hardware", cats)

    def test_live_http_loopback_mock_sends_danger_zone_header_and_bearer_auth(self) -> None:
        captured: dict[str, object] = {}

        class _Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self) -> None:  # noqa: N802
                length = int(self.headers.get("Content-Length", "0"))
                captured["path"] = self.path
                captured["auth"] = self.headers.get("Authorization")
                captured["images_hdr"] = self.headers.get("TypeSafe-Danger-Zone-Images")
                captured["body"] = json.loads(self.rfile.read(length).decode("utf-8"))
                resp = default_mock_systemone_response("asset", verdict="pass")
                payload = json.dumps(resp).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, format: str, *args: object) -> None:  # noqa: A002
                return

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with tempfile.TemporaryDirectory() as tmp:
                sheet = Path(tmp) / "turn.png"
                sheet.write_bytes(_make_png(24, 24))
                secret = "jev_live_mock_secret_value"
                out = run_visual_qa(
                    mode="asset",
                    candidates={"turntable": sheet},
                    base_url=f"http://127.0.0.1:{port}",
                    env={"JEV_API_KEY": secret},
                )
                self.assertTrue(out["pass"])
                self.assertEqual(out["source"], "live")
                self.assertEqual(captured["path"], "/v1/systemone")
                self.assertEqual(captured["auth"], f"Bearer {secret}")
                self.assertEqual(captured["images_hdr"], "true")
                self.assertNotIn(secret, json.dumps(out))
        finally:
            server.shutdown()
            server.server_close()

    def test_visual_qa_cli_exit_codes_and_output_file(self) -> None:
        cli = SKILL / "scripts" / "visual_qa_jev.py"
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sheet = root / "sheet.png"
            sheet.write_bytes(_make_png(32, 32))
            out_json = root / "report.json"

            # Mock pass -> exit 0
            res_ok = subprocess.run(
                [sys.executable, str(cli), "--mode", "asset", "--candidate", str(sheet), "--mock", "--out", str(out_json)],
                capture_output=True,
                text=True,
                cwd=str(ROOT),
            )
            self.assertEqual(res_ok.returncode, 0, msg=res_ok.stderr)
            self.assertTrue(json.loads(res_ok.stdout)["pass"])
            self.assertTrue(out_json.is_file())

            # Mock fail -> exit 1
            res_fail = subprocess.run(
                [sys.executable, str(cli), "--mode", "asset", "--candidate", str(sheet), "--mock", "--mock-verdict", "fail"],
                capture_output=True,
                text=True,
                cwd=str(ROOT),
            )
            self.assertEqual(res_fail.returncode, 1)
            fail_doc = json.loads(res_fail.stdout)
            self.assertFalse(fail_doc["pass"])
            self.assertTrue(fail_doc["fix_instructions"])

            # Live without JEV_API_KEY -> exit 2
            res_nokey = subprocess.run(
                [sys.executable, str(cli), "--mode", "asset", "--candidate", str(sheet)],
                capture_output=True,
                text=True,
                env={"PATH": os.environ.get("PATH", "")},
                cwd=str(ROOT),
            )
            self.assertEqual(res_nokey.returncode, 2)
            self.assertIn("JEV_API_KEY", res_nokey.stderr)


class HeroAssetBuildTests(unittest.TestCase):
    def test_hero_asset_cli_mock_with_safetensors_lora_and_qa(self) -> None:
        cli = SKILL / "scripts" / "hero_asset_build.py"
        with tempfile.TemporaryDirectory() as tmp:
            proj = Path(tmp)
            style_ref = proj / "org1.jpg"
            style_ref.write_bytes(b"\xff\xd8\xff\xe0MOCKJPEG")
            loras_file = proj / "loras.json"
            loras_file.write_text(json.dumps([_valid_safetensors_lora()]), encoding="utf-8")

            res = subprocess.run(
                [
                    sys.executable,
                    str(cli),
                    "--project",
                    str(proj),
                    "--id",
                    "highland_hero",
                    "--prompt",
                    "stylized highland warrior turnaround",
                    "--loras",
                    str(loras_file),
                    "--lora-preset",
                    "wool_felt_diorama",
                    "--max-tris",
                    "24500",
                    "--style-ref",
                    str(style_ref),
                    "--run-qa",
                    "--mock",
                ],
                capture_output=True,
                text=True,
                cwd=str(ROOT),
            )
            self.assertEqual(res.returncode, 0, msg=res.stderr + res.stdout)
            doc = json.loads(res.stdout)
            self.assertTrue(doc["ok"])
            self.assertTrue(doc["visible_blender"])
            self.assertTrue(Path(doc["glb"]).is_file())
            self.assertTrue(Path(doc["turntable_sheet"]).is_file())
            self.assertEqual(len(doc["lora_provenance"]), 1)
            self.assertTrue(doc["visual_qa"]["pass"])

    def test_hero_asset_rejects_pickle_lora_and_over_25k_budget(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            proj = Path(tmp)
            bad_lora = _valid_safetensors_lora()
            bad_lora["name"] = "evil/legacy.ckpt"
            with self.assertRaises(ValueError):
                run_hero_asset_build(
                    project_root=proj,
                    asset_id="hero_bad",
                    skill_dir=SKILL,
                    prompt="test",
                    loras=[bad_lora],
                    dry_run=True,
                )
            with self.assertRaises(ValueError):
                run_hero_asset_build(
                    project_root=proj,
                    asset_id="hero_over",
                    skill_dir=SKILL,
                    prompt="test",
                    max_tris=25000,
                    dry_run=True,
                )

    def test_render_turntable_preserves_blender_521_invariants(self) -> None:
        text = (SKILL / "local_gpu/blender_scripts/render_turntable.py").read_text(encoding="utf-8")
        reset_pos = text.index("read_factory_settings")
        splash_pos = text.index("_ogs_disable_splash()", reset_pos)
        self.assertGreater(splash_pos, reset_pos)
        self.assertIn("temp_override", text)
        self.assertIn("active_object", text)
        self.assertIn("window_manager.windows", text)
        self.assertIn('override["window"]', text)
        self.assertIn('override["screen"]', text)
        self.assertIn("turntable.ogs_done.json", text)
        self.assertIn("quit_blender", text)
        self.assertNotIn("refresh_devices", text)
        self.assertNotIn("compute_device_type", text)
        self.assertNotIn("CYCLES", text)

    def test_turntable_wayland_sigsegv_salvage(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            vdir = Path(tmp) / "views"
            vdir.mkdir()
            outs: list[str] = []
            for i in range(4):
                vp = vdir / f"view_{i:02d}.png"
                vp.write_bytes(_make_png(32, 32))
                outs.append(str(vp.resolve()))
            run_id = "turnrun123"
            turntable_marker_path(vdir).write_text(
                json.dumps({"ok": True, "run_id": run_id, "outputs": outs}),
                encoding="utf-8",
            )
            ok, issues, meta = turntable_wayland_salvageable(
                views_dir=vdir,
                expected_views=4,
                run_id=run_id,
                started_at=time.time() - 1.0,
            )
            self.assertTrue(ok, msg=issues)
            self.assertTrue(meta.get("salvaged_segfault_exit"))

            bad_ok, bad_issues, _ = turntable_wayland_salvageable(
                views_dir=vdir,
                expected_views=4,
                run_id="wrong_run",
                started_at=time.time() - 1.0,
            )
            self.assertFalse(bad_ok)
            self.assertIn("completion_marker_mismatch", bad_issues)


class McpVisualQaAndWorkflowTests(unittest.TestCase):
    def test_mcp_lists_new_tools(self) -> None:
        mod = _load_mcp_module()
        names = {t["name"] for t in mod._tools_list()}
        self.assertIn("d20_visual_qa", names)
        self.assertIn("d20_hero_asset_build", names)
        self.assertIn("d20_capture_webgl", names)

    def test_mcp_visual_qa_dispatch_and_path_confinement(self) -> None:
        mod = _load_mcp_module()
        server = mod.D20McpServer()
        with tempfile.TemporaryDirectory() as tmp:
            proj = Path(tmp)
            sheet = proj / "sheet.png"
            sheet.write_bytes(_make_png(32, 32))
            ref = proj / "org1.jpg"
            ref.write_bytes(b"\xff\xd8\xff\xe0MOCKJPEG")

            res = server._call_tool(
                "d20_visual_qa",
                {
                    "project_root": str(proj),
                    "mode": "asset",
                    "style_ref": "org1.jpg",
                    "candidates": {"turntable": "sheet.png"},
                    "out_path": "artifacts/vqa.json",
                    "mock": True,
                },
            )
            self.assertTrue(res["pass"])
            self.assertTrue((proj / "artifacts/vqa.json").is_file())

            # Path outside project_root must be refused
            with self.assertRaises(PermissionError):
                server._call_tool(
                    "d20_visual_qa",
                    {
                        "project_root": str(proj),
                        "mode": "asset",
                        "candidates": ["../escape.png"],
                        "mock": True,
                    },
                )

    def test_mcp_hero_asset_build_and_capture_webgl_mock_and_security(self) -> None:
        mod = _load_mcp_module()
        server = mod.D20McpServer()
        with tempfile.TemporaryDirectory() as tmp:
            proj = Path(tmp)
            ref = proj / "org1.jpg"
            ref.write_bytes(b"\xff\xd8\xff\xe0MOCKJPEG")

            hero = server._call_tool(
                "d20_hero_asset_build",
                {
                    "project_root": str(proj),
                    "asset_id": "mcp_hero",
                    "prompt": "stylized hero",
                    "style_ref": "org1.jpg",
                    "run_qa": True,
                    "mock": True,
                },
            )
            self.assertTrue(hero["ok"])
            self.assertTrue(hero["visual_qa"]["pass"])

            # Non-loopback URL must be rejected
            with self.assertRaises(PermissionError):
                server._call_tool(
                    "d20_capture_webgl",
                    {
                        "project_root": str(proj),
                        "url": "https://example.com",
                        "mock": True,
                    },
                )

            # Loopback capture in mock mode + chained in-process QA, ensuring secrets stripped from child env
            seen_child_env: dict[str, str] = {}
            real_run = subprocess.run

            def spy_run(cmd, *args, **kwargs):
                if isinstance(kwargs.get("env"), dict):
                    seen_child_env.update(kwargs["env"])
                return real_run(cmd, *args, **kwargs)

            with mock.patch.dict(os.environ, {"JEV_API_KEY": "must_not_reach_child"}, clear=False), mock.patch.object(
                mod.subprocess, "run", side_effect=spy_run
            ):
                cap = server._call_tool(
                    "d20_capture_webgl",
                    {
                        "project_root": str(proj),
                        "url": "http://127.0.0.1:5188",
                        "out_dir": "artifacts/cap",
                        "frames": 10,
                        "tilt_shift": True,
                        "style_ref": "org1.jpg",
                        "run_qa": True,
                        "mock": True,
                    },
                )
            self.assertTrue(cap["ok"], msg=cap)
            self.assertTrue(cap["visualQa"]["pass"])
            self.assertNotIn("JEV_API_KEY", seen_child_env)
            for slot in ("hero_closeup", "wide_shot", "action_frame", "hud_frame"):
                self.assertTrue(Path(cap["keyframes"][slot]).is_file())


if __name__ == "__main__":
    unittest.main()
