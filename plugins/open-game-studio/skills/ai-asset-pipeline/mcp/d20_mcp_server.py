#!/usr/bin/env python3
"""D20 local MCP server (stdio). Orchestrates deterministic GPU batches and skill composition.

Vendor-neutral, loopback/stdio only. D20 security hooks still govern the parent agent;
this server never bypasses admission checks for external skills.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.parse
from pathlib import Path
from typing import Any, Callable

SKILL_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(SKILL_DIR))

from local_gpu.handoff import compile_batch_manifest, handoff_from_path, validate_handoff  # noqa: E402
from local_gpu.hero_asset import DEFAULT_HERO_MAX_TRIS, run_hero_asset_build  # noqa: E402
from local_gpu.install.hf_auth import strip_secret_env  # noqa: E402
from local_gpu.jobs import JobRegistry, await_job, compact_summary  # noqa: E402
from local_gpu.compose import compose_workflow, execute_workflow, check_external_skill  # noqa: E402
from local_gpu.visual_qa import (  # noqa: E402
    DEFAULT_ASSET_MAX_TRIS,
    DEFAULT_SCORE_THRESHOLD,
    JEV_VISION_PIN,
    discover_gameplay_frames,
    run_visual_qa,
)
MCP_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(MCP_DIR))
from security import assert_handoff_approved, assert_project_path  # noqa: E402

PROTOCOL_VERSION = "2024-11-05"
SERVER_NAME = "d20-open-game-studio"
SERVER_VERSION = "1.1.0"
_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})


def _read_messages() -> Any:
    """MCP stdio transport: newline-delimited JSON-RPC (one message per line)."""
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        yield json.loads(line)


def _send(msg: dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(msg, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def _tools_list() -> list[dict[str, Any]]:
    return [
        {
            "name": "d20_handoff_validate",
            "description": "Validate production handoff JSON (design approved → deterministic UHD). Returns compact issues list.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_root": {"type": "string"},
                    "handoff_path": {"type": "string"},
                },
                "required": ["project_root", "handoff_path"],
            },
        },
        {
            "name": "d20_handoff_compile",
            "description": "Compile handoff into batch manifest JSON path (no GPU).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_root": {"type": "string"},
                    "handoff_path": {"type": "string"},
                    "manifest_out": {"type": "string"},
                },
                "required": ["project_root", "handoff_path", "manifest_out"],
            },
        },
        {
            "name": "d20_batch_start",
            "description": "Start local-GPU batch job; returns job_id immediately.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_root": {"type": "string"},
                    "manifest_path": {"type": "string"},
                    "mock": {"type": "boolean", "default": False},
                },
                "required": ["project_root", "manifest_path"],
            },
        },
        {
            "name": "d20_batch_await",
            "description": "Block until batch completes (server-side wait, no agent poll loop). Compact summary.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "job_id": {"type": "string"},
                    "timeout_s": {"type": "number", "default": 7200},
                },
                "required": ["job_id"],
            },
        },
        {
            "name": "d20_workflow_execute",
            "description": "Run phase workflow: returns minimal skill excerpts for AI phases; runs handoff compile for uhd_production when handoff_path set.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "phase": {"type": "string"},
                    "preset": {"type": "string"},
                    "project_root": {"type": "string"},
                    "handoff_path": {"type": "string"},
                    "manifest_out": {"type": "string"},
                },
                "required": ["phase", "preset", "project_root"],
            },
        },
        {
            "name": "d20_workflow_compose",
            "description": "Ordered D20 + admitted external skill paths for a lifecycle phase and quality preset.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "phase": {
                        "type": "string",
                        "enum": ["scaffold", "vertical_slice", "uhd_production", "ship"],
                    },
                    "preset": {
                        "type": "string",
                        "enum": ["prototype", "standard", "uhd_production"],
                    },
                },
                "required": ["phase", "preset"],
            },
        },
        {
            "name": "d20_external_skill_check",
            "description": "Verify external skill id is admitted (pinned, reviewed). Untrusted until pass.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "skill_id": {"type": "string"},
                    "source": {"type": "string"},
                    "commit": {"type": "string"},
                },
                "required": ["skill_id", "source", "commit"],
            },
        },
        {
            "name": "d20_visual_qa",
            "description": (
                "Run cheap deterministic TypeSafe Jev vision visual-QA gate in 'asset' "
                "(turntable/contact sheet vs style ref + <25k GLB check) or 'gameplay' "
                "(WebGL hero/wide/action/HUD keyframes vs style ref + Ultra 60 fps rubric) mode. "
                "Reads JEV_API_KEY from environment only; supports dry_run and mock."
            ),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_root": {"type": "string"},
                    "mode": {"type": "string", "enum": ["asset", "gameplay"]},
                    "style_ref": {"type": "string"},
                    "candidates": {
                        "description": "List of image paths or map of {label: path} inside project_root",
                        "oneOf": [
                            {"type": "array", "items": {"type": "string"}},
                            {"type": "object", "additionalProperties": {"type": "string"}},
                        ],
                    },
                    "frames_dir": {"type": "string"},
                    "glb_path": {"type": "string"},
                    "max_tris": {"type": "integer", "default": DEFAULT_ASSET_MAX_TRIS},
                    "fps_report_path": {"type": "string"},
                    "min_fps": {"type": "number", "default": 60},
                    "threshold": {"type": "number", "default": DEFAULT_SCORE_THRESHOLD},
                    "model": {"type": "string", "default": JEV_VISION_PIN},
                    "include_box": {"type": "boolean", "default": True},
                    "out_path": {"type": "string"},
                    "dry_run": {"type": "boolean", "default": False},
                    "mock": {"type": "boolean", "default": False},
                    "mock_verdict": {"type": "string", "enum": ["pass", "fail"], "default": "pass"},
                    "mock_response_path": {"type": "string"},
                },
                "required": ["project_root", "mode"],
            },
        },
        {
            "name": "d20_hero_asset_build",
            "description": (
                "One-command hero asset build: ComfyUI (+ optional .safetensors LoRA) -> TRELLIS.2 -> "
                "Blender 5.2.1 visible postprocess (<25k-tri GLB + Wayland SIGSEGV salvage) -> "
                "turntable contact sheet -> optional Jev visual-QA gate."
            ),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_root": {"type": "string"},
                    "asset_id": {"type": "string"},
                    "prompt": {"type": "string"},
                    "negative_prompt": {"type": "string"},
                    "concept_image": {"type": "string"},
                    "loras": {"type": "array", "items": {"type": "object"}},
                    "loras_path": {"type": "string"},
                    "lora_preset": {"type": "string"},
                    "workflow_template": {"type": "string"},
                    "seed": {"type": "integer", "default": 42},
                    "max_tris": {"type": "integer", "default": DEFAULT_HERO_MAX_TRIS},
                    "scale_meters": {"type": "number", "default": 1.0},
                    "texture_size": {"type": "integer", "default": 1024},
                    "lod_ratios": {"type": "array", "items": {"type": "number"}},
                    "visible_blender": {"type": "boolean", "default": True},
                    "views": {"type": "integer", "default": 4},
                    "turntable_size": {"type": "integer", "default": 512},
                    "out_dir": {"type": "string"},
                    "style_ref": {"type": "string"},
                    "run_qa": {"type": "boolean", "default": False},
                    "qa_threshold": {"type": "number", "default": DEFAULT_SCORE_THRESHOLD},
                    "qa_mock_verdict": {"type": "string", "enum": ["pass", "fail"], "default": "pass"},
                    "mock": {"type": "boolean", "default": False},
                    "dry_run": {"type": "boolean", "default": False},
                },
                "required": ["project_root", "asset_id"],
            },
        },
        {
            "name": "d20_capture_webgl",
            "description": (
                "Deterministic 60 fps WebGL gameplay capture (Playwright real-GPU + ffmpeg 1080p60 MP4 + "
                "hero/wide/action/HUD keyframe extraction + optional tilt-shift/subtitles/audio mux + "
                "optional Jev visual-QA gate). Loopback URLs only; child processes never inherit secrets."
            ),
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project_root": {"type": "string"},
                    "url": {"type": "string"},
                    "out_dir": {"type": "string", "default": "artifacts/capture-60fps"},
                    "video_out": {"type": "string"},
                    "width": {"type": "integer", "default": 1920},
                    "height": {"type": "integer", "default": 1080},
                    "fps": {"type": "number", "default": 60},
                    "duration": {"type": "number", "default": 10},
                    "frames": {"type": "integer"},
                    "seed": {"type": "integer", "default": 42},
                    "state": {"type": "string"},
                    "headed": {"type": "boolean", "default": False},
                    "choreography_path": {"type": "string"},
                    "keyframe_map": {"type": "object", "additionalProperties": {"type": "integer"}},
                    "nvenc": {"type": "boolean", "default": False},
                    "tilt_shift": {"type": "boolean", "default": False},
                    "subtitles_path": {"type": "string"},
                    "subtitles_mode": {"type": "string", "enum": ["burn", "soft"], "default": "burn"},
                    "audio_path": {"type": "string"},
                    "loudnorm": {"type": "boolean", "default": False},
                    "skip_encode": {"type": "boolean", "default": False},
                    "style_ref": {"type": "string"},
                    "run_qa": {"type": "boolean", "default": False},
                    "qa_threshold": {"type": "number", "default": DEFAULT_SCORE_THRESHOLD},
                    "qa_mock_verdict": {"type": "string", "enum": ["pass", "fail"], "default": "pass"},
                    "mock": {"type": "boolean", "default": False},
                    "dry_run": {"type": "boolean", "default": False},
                },
                "required": ["project_root", "url"],
            },
        },
    ]


class D20McpServer:
    def __init__(self) -> None:
        self.registry = JobRegistry(REPO_ROOT / ".ogs-cache" / "jobs")
        self.batch_script = SKILL_DIR / "scripts" / "ogs_asset_batch.py"
        self.capture_script = REPO_ROOT / "skills" / "package-and-ship" / "scripts" / "capture_webgl_60fps.mjs"

    def handle(self, req: dict[str, Any]) -> None:
        rid = req.get("id")
        method = req.get("method")
        if method == "initialize":
            _send(
                {
                    "jsonrpc": "2.0",
                    "id": rid,
                    "result": {
                        "protocolVersion": PROTOCOL_VERSION,
                        "capabilities": {"tools": {}},
                        "serverInfo": {"name": SERVER_NAME, "version": SERVER_VERSION},
                    },
                }
            )
            return
        if method == "notifications/initialized":
            return
        if method == "tools/list":
            _send({"jsonrpc": "2.0", "id": rid, "result": {"tools": _tools_list()}})
            return
        if method == "tools/call":
            params = req.get("params") or {}
            name = params.get("name")
            args = params.get("arguments") or {}
            try:
                payload = self._call_tool(name, args)
                _send(
                    {
                        "jsonrpc": "2.0",
                        "id": rid,
                        "result": {
                            "content": [{"type": "text", "text": json.dumps(payload, separators=(",", ":"))}],
                            "isError": False,
                        },
                    }
                )
            except Exception as exc:  # noqa: BLE001
                _send(
                    {
                        "jsonrpc": "2.0",
                        "id": rid,
                        "result": {
                            "content": [{"type": "text", "text": json.dumps({"ok": False, "error": str(exc)})}],
                            "isError": True,
                        },
                    }
                )
            return
        if rid is not None:
            _send({"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"unknown method {method}"}})

    def _call_tool(self, name: str | None, args: dict[str, Any]) -> dict[str, Any]:
        handlers: dict[str, Callable[[dict[str, Any]], dict[str, Any]]] = {
            "d20_handoff_validate": self._handoff_validate,
            "d20_handoff_compile": self._handoff_compile,
            "d20_batch_start": self._batch_start,
            "d20_batch_await": self._batch_await,
            "d20_workflow_compose": self._workflow_compose,
            "d20_workflow_execute": self._workflow_execute,
            "d20_external_skill_check": self._external_check,
            "d20_visual_qa": self._visual_qa,
            "d20_hero_asset_build": self._hero_asset_build,
            "d20_capture_webgl": self._capture_webgl,
        }
        if name not in handlers:
            raise ValueError(f"unknown tool {name}")
        return handlers[name](args)

    def _handoff_validate(self, args: dict[str, Any]) -> dict[str, Any]:
        root = Path(args["project_root"]).resolve()
        hp = assert_project_path(root, args["handoff_path"])
        handoff = handoff_from_path(hp)
        assert_handoff_approved(handoff)
        issues = validate_handoff(handoff, root)
        return {"ok": not issues, "issues": issues}

    def _handoff_compile(self, args: dict[str, Any]) -> dict[str, Any]:
        root = Path(args["project_root"]).resolve()
        handoff_path = assert_project_path(root, args["handoff_path"])
        out = assert_project_path(root, args["manifest_out"])
        handoff = handoff_from_path(handoff_path)
        assert_handoff_approved(handoff)
        issues = validate_handoff(handoff, root)
        if issues:
            return {"ok": False, "issues": issues}
        manifest = compile_batch_manifest(handoff, root, SKILL_DIR)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        return {"ok": True, "manifest_path": str(out), "preset": manifest.get("quality_preset")}

    def _batch_start(self, args: dict[str, Any]) -> dict[str, Any]:
        root = Path(args["project_root"]).resolve()
        manifest = assert_project_path(root, args["manifest_path"])
        mock = bool(args.get("mock"))
        rec = self.registry.start_batch(
            project_root=root,
            manifest_path=manifest,
            batch_script=self.batch_script,
            mock=mock,
        )
        return {"ok": True, "job_id": rec.job_id, "state": rec.state}

    def _batch_await(self, args: dict[str, Any]) -> dict[str, Any]:
        job_id = args["job_id"]
        timeout = float(args.get("timeout_s", 7200))
        return await_job(self.registry, job_id, timeout_s=timeout)

    def _workflow_compose(self, args: dict[str, Any]) -> dict[str, Any]:
        return compose_workflow(args["phase"], args["preset"])

    def _workflow_execute(self, args: dict[str, Any]) -> dict[str, Any]:
        root = Path(args["project_root"]).resolve()
        phase = args["phase"]
        preset = args["preset"]
        handoff_path = args.get("handoff_path")
        manifest_out = args.get("manifest_out")
        if handoff_path:
            hp = assert_project_path(root, handoff_path)
            handoff = handoff_from_path(hp)
            assert_handoff_approved(handoff)
        return execute_workflow(
            REPO_ROOT,
            root,
            SKILL_DIR,
            phase=phase,
            preset=preset,
            handoff_path=handoff_path,
            manifest_out=manifest_out,
        )

    def _external_check(self, args: dict[str, Any]) -> dict[str, Any]:
        return check_external_skill(args["skill_id"], args["source"], args["commit"])

    def _visual_qa(self, args: dict[str, Any]) -> dict[str, Any]:
        root = Path(args["project_root"]).resolve()
        mode = str(args["mode"])
        candidates: dict[str, Path] = {}

        if args.get("frames_dir"):
            fdir = assert_project_path(root, str(args["frames_dir"]))
            for label, path in discover_gameplay_frames(fdir).items():
                candidates[label] = assert_project_path(root, str(path))

        raw_cands = args.get("candidates")
        if isinstance(raw_cands, dict):
            for label, rel in raw_cands.items():
                candidates[str(label)] = assert_project_path(root, str(rel))
        elif isinstance(raw_cands, list):
            for idx, rel in enumerate(raw_cands):
                resolved = assert_project_path(root, str(rel))
                label = resolved.stem or f"candidate_{idx}"
                if label in candidates:
                    label = f"{label}_{idx}"
                candidates[label] = resolved

        if not candidates:
            raise ValueError("Provide candidates (list or label->path map) or frames_dir")

        style_ref = assert_project_path(root, str(args["style_ref"])) if args.get("style_ref") else None
        glb_path = assert_project_path(root, str(args["glb_path"])) if args.get("glb_path") else None
        fps_report_path = (
            assert_project_path(root, str(args["fps_report_path"])) if args.get("fps_report_path") else None
        )
        mock_response_path = (
            assert_project_path(root, str(args["mock_response_path"])) if args.get("mock_response_path") else None
        )
        out_path = assert_project_path(root, str(args["out_path"])) if args.get("out_path") else None

        report = run_visual_qa(
            mode=mode,
            candidates=candidates,
            style_ref=style_ref,
            glb_path=glb_path,
            max_tris=int(args.get("max_tris", DEFAULT_ASSET_MAX_TRIS)),
            fps_report_path=fps_report_path,
            min_fps=float(args.get("min_fps", 60.0)),
            threshold=float(args.get("threshold", DEFAULT_SCORE_THRESHOLD)),
            model=args.get("model"),
            include_box=bool(args.get("include_box", True)),
            dry_run=bool(args.get("dry_run", False)),
            mock=bool(args.get("mock", False)),
            mock_verdict=str(args.get("mock_verdict", "pass")),
            mock_response_path=mock_response_path,
        )
        if out_path is not None:
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
            report["report_path"] = str(out_path)
        return report

    def _hero_asset_build(self, args: dict[str, Any]) -> dict[str, Any]:
        root = Path(args["project_root"]).resolve()
        concept_image = assert_project_path(root, str(args["concept_image"])) if args.get("concept_image") else None
        out_dir = assert_project_path(root, str(args["out_dir"])) if args.get("out_dir") else None
        style_ref = assert_project_path(root, str(args["style_ref"])) if args.get("style_ref") else None

        loras: list[dict[str, Any]] = list(args.get("loras") or [])
        if args.get("loras_path"):
            lp = assert_project_path(root, str(args["loras_path"]))
            doc = json.loads(lp.read_text(encoding="utf-8"))
            if isinstance(doc, list):
                loras = doc
            elif isinstance(doc, dict) and isinstance(doc.get("loras"), list):
                loras = doc["loras"]
            else:
                raise ValueError("loras_path JSON must be a list or an object with a 'loras' array")

        return run_hero_asset_build(
            project_root=root,
            asset_id=str(args["asset_id"]),
            skill_dir=SKILL_DIR,
            prompt=args.get("prompt"),
            negative_prompt=str(args.get("negative_prompt", "blurry, watermark, text, noisy background")),
            concept_image=concept_image,
            loras=loras,
            lora_preset=args.get("lora_preset"),
            workflow_template=args.get("workflow_template"),
            seed=int(args.get("seed", 42)),
            max_tris=int(args.get("max_tris", DEFAULT_HERO_MAX_TRIS)),
            scale_meters=float(args.get("scale_meters", 1.0)),
            texture_size=int(args.get("texture_size", 1024)),
            lod_ratios=args.get("lod_ratios"),
            visible_blender=bool(args.get("visible_blender", True)),
            views=int(args.get("views", 4)),
            turntable_size=int(args.get("turntable_size", 512)),
            out_dir=out_dir,
            style_ref=style_ref,
            run_qa=bool(args.get("run_qa", False)),
            qa_threshold=float(args.get("qa_threshold", DEFAULT_SCORE_THRESHOLD)),
            qa_mock_verdict=str(args.get("qa_mock_verdict", "pass")),
            mock=bool(args.get("mock", False)),
            dry_run=bool(args.get("dry_run", False)),
        )

    def _capture_webgl(self, args: dict[str, Any]) -> dict[str, Any]:
        root = Path(args["project_root"]).resolve()
        raw_url = str(args["url"])
        parsed = urllib.parse.urlparse(raw_url)
        if parsed.scheme not in {"http", "https"} or (parsed.hostname or "").lower() not in _LOOPBACK_HOSTS:
            raise PermissionError("non_loopback_capture_url")

        out_dir = assert_project_path(root, str(args.get("out_dir") or "artifacts/capture-60fps"))
        video_out = assert_project_path(root, str(args["video_out"])) if args.get("video_out") else None
        choreography = (
            assert_project_path(root, str(args["choreography_path"])) if args.get("choreography_path") else None
        )
        subtitles = assert_project_path(root, str(args["subtitles_path"])) if args.get("subtitles_path") else None
        audio = assert_project_path(root, str(args["audio_path"])) if args.get("audio_path") else None
        style_ref = assert_project_path(root, str(args["style_ref"])) if args.get("style_ref") else None

        cmd: list[str] = [
            "node",
            str(self.capture_script),
            "--url",
            raw_url,
            "--out",
            str(out_dir),
            "--width",
            str(int(args.get("width", 1920))),
            "--height",
            str(int(args.get("height", 1080))),
            "--fps",
            str(args.get("fps", 60)),
            "--seed",
            str(int(args.get("seed", 42))),
        ]
        if args.get("frames") is not None:
            cmd.extend(["--frames", str(int(args["frames"]))])
        else:
            cmd.extend(["--duration", str(args.get("duration", 10))])
        if video_out is not None:
            cmd.extend(["--video-out", str(video_out)])
        if args.get("state"):
            cmd.extend(["--state", str(args["state"])])
        if args.get("headed"):
            cmd.append("--headed")
        if choreography is not None:
            cmd.extend(["--choreography", str(choreography)])
        if isinstance(args.get("keyframe_map"), dict) and args["keyframe_map"]:
            kmap = ",".join(f"{k}={int(v)}" for k, v in args["keyframe_map"].items())
            cmd.extend(["--keyframe-map", kmap])
        if args.get("nvenc"):
            cmd.append("--nvenc")
        if args.get("tilt_shift"):
            cmd.append("--tilt-shift")
        if subtitles is not None:
            cmd.extend(["--subtitles", str(subtitles), "--subtitles-mode", str(args.get("subtitles_mode", "burn"))])
        if audio is not None:
            cmd.extend(["--audio", str(audio)])
        if args.get("loudnorm"):
            cmd.append("--loudnorm")
        if args.get("skip_encode"):
            cmd.append("--skip-encode")
        if style_ref is not None:
            cmd.extend(["--style-ref", str(style_ref)])
        if args.get("dry_run"):
            cmd.append("--dry-run")
        if args.get("mock"):
            cmd.append("--mock")

        # Never pass host secrets (including JEV_API_KEY) into Playwright/ffmpeg child processes.
        child_env = strip_secret_env(dict(os.environ), keep_hf_auth=False)
        proc = subprocess.run(
            cmd,
            cwd=str(root),
            env=child_env,
            capture_output=True,
            text=True,
            check=False,
        )
        raw_out = (proc.stdout or "").strip() or (proc.stderr or "").strip()
        try:
            report = json.loads(raw_out) if raw_out else {"ok": False, "error": "empty_capture_output"}
        except json.JSONDecodeError:
            report = {"ok": False, "error": raw_out[:500], "returncode": proc.returncode}

        # Run optional Jev visual-QA in-process so JEV_API_KEY never enters child processes.
        if bool(args.get("run_qa")) and report.get("ok") and not bool(args.get("dry_run")):
            keyframes = report.get("keyframes") or {}
            cand_paths = {
                str(slot): assert_project_path(root, str(p))
                for slot, p in keyframes.items()
                if p and Path(p).is_file()
            }
            fps_report = assert_project_path(root, str(out_dir / "capture-report.json"))
            qa_report = run_visual_qa(
                mode="gameplay",
                candidates=cand_paths,
                style_ref=style_ref,
                fps_report_path=fps_report if fps_report.is_file() else None,
                min_fps=float(args.get("fps", 60.0)),
                threshold=float(args.get("qa_threshold", DEFAULT_SCORE_THRESHOLD)),
                mock=bool(args.get("mock", False)),
                mock_verdict=str(args.get("qa_mock_verdict", "pass")),
            )
            report["visualQa"] = qa_report
            if not qa_report.get("pass"):
                report["ok"] = False

        return report


def main() -> None:
    server = D20McpServer()
    for message in _read_messages():
        server.handle(message)


if __name__ == "__main__":
    main()