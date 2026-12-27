#!/usr/bin/env python3
"""D20 local MCP server (stdio). Orchestrates deterministic GPU batches and skill composition.

Vendor-neutral, loopback/stdio only. D20 security hooks still govern the parent agent;
this server never bypasses admission checks for external skills.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Callable

SKILL_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(SKILL_DIR))

from local_gpu.handoff import compile_batch_manifest, handoff_from_path, validate_handoff  # noqa: E402
from local_gpu.jobs import JobRegistry, await_job, compact_summary  # noqa: E402
from local_gpu.compose import compose_workflow, execute_workflow, check_external_skill  # noqa: E402
MCP_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(MCP_DIR))
from security import assert_handoff_approved, assert_project_path  # noqa: E402

PROTOCOL_VERSION = "2024-11-05"
SERVER_NAME = "d20-open-game-studio"
SERVER_VERSION = "1.0.0"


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
    ]


class D20McpServer:
    def __init__(self) -> None:
        self.registry = JobRegistry(REPO_ROOT / ".ogs-cache" / "jobs")
        self.batch_script = SKILL_DIR / "scripts" / "ogs_asset_batch.py"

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


def main() -> None:
    server = D20McpServer()
    for message in _read_messages():
        server.handle(message)


if __name__ == "__main__":
    main()