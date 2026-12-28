#!/usr/bin/env python3
"""D20 Jev Automated Visual-QA Gate CLI (d20-visual-qa).

Compares rendered 3D asset turntables (--mode asset) or live Playwright WebGL
gameplay frames (--mode gameplay) against a locked style reference using TypeSafe
Jev System One vision primitives (noul / score / box).

Reads JEV_API_KEY (or TYPESAFE_API_KEY) strictly from the environment — never via
CLI flags. Use --dry-run or --mock for zero-cost offline CI verification.

Exit codes:
  0  Visual QA gate passed (or --dry-run valid)
  1  Visual QA gate failed (inspect findings & fix_instructions in JSON output)
  2  Invalid usage, missing input file, or missing JEV_API_KEY in live mode
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPT_DIR.parent
sys.path.insert(0, str(SKILL_DIR))

from local_gpu.visual_qa import (  # noqa: E402
    DEFAULT_ASSET_MAX_TRIS,
    DEFAULT_SCORE_THRESHOLD,
    JEV_VISION_PIN,
    discover_gameplay_frames,
    run_visual_qa,
)


def _parse_candidate_arg(raw: str, index: int) -> tuple[str, Path]:
    if "=" in raw:
        label, path_str = raw.split("=", 1)
        label = label.strip() or f"candidate_{index}"
        return label, Path(path_str.strip())
    p = Path(raw)
    return p.stem or f"candidate_{index}", p


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="d20-visual-qa",
        description="Cheap deterministic TypeSafe Jev vision visual-QA gate for D20 asset and WebGL pipelines.",
    )
    p.add_argument("--mode", required=True, choices=["asset", "gameplay"], help="Visual QA gate mode")
    p.add_argument("--style-ref", type=Path, help="Locked style reference image (e.g. org1.jpg)")
    p.add_argument(
        "--candidate",
        action="append",
        default=[],
        help="Candidate image path, or label=path (repeatable)",
    )
    # Gameplay convenience slots
    p.add_argument("--hero-closeup", type=Path, help="[gameplay] Hero close-up frame")
    p.add_argument("--wide-shot", type=Path, help="[gameplay] Wide establishing shot frame")
    p.add_argument("--action-frame", type=Path, help="[gameplay] Peak action/impact frame")
    p.add_argument("--hud-frame", type=Path, help="[gameplay] HUD/title safe-area frame")
    p.add_argument("--frames-dir", type=Path, help="[gameplay] Directory of extracted keyframes")
    # Local deterministic budget checks
    p.add_argument("--glb", type=Path, help="[asset] Optional GLB path to verify <25k triangle budget")
    p.add_argument(
        "--max-tris",
        type=int,
        default=DEFAULT_ASSET_MAX_TRIS,
        help=f"[asset] Maximum allowed triangles (default: {DEFAULT_ASSET_MAX_TRIS}, strictly <25k)",
    )
    p.add_argument("--fps-report", type=Path, help="[gameplay] Optional capture-report.json for 60 fps + error checks")
    p.add_argument("--min-fps", type=float, default=60.0, help="[gameplay] Minimum capture FPS bar (default: 60)")
    # Gate tuning
    p.add_argument(
        "--threshold",
        type=float,
        default=DEFAULT_SCORE_THRESHOLD,
        help=f"Minimum combined 0..1 score to pass (default: {DEFAULT_SCORE_THRESHOLD})",
    )
    p.add_argument("--model", default=JEV_VISION_PIN, help=f"Jev vision model pin (default: {JEV_VISION_PIN})")
    p.add_argument("--no-box", action="store_true", help="Omit primary_defect_box question")
    p.add_argument("--base-url", help="Override TypeSafe API base URL (HTTPS or loopback HTTP for tests)")
    p.add_argument("--timeout", type=float, default=45.0, help="HTTP timeout seconds (default: 45)")
    # Offline / CI modes
    p.add_argument("--dry-run", action="store_true", help="Validate images and emit redacted request plan without API calls")
    p.add_argument("--mock", action="store_true", help="Evaluate against built-in deterministic mock Jev response")
    p.add_argument("--mock-verdict", choices=["pass", "fail"], default="pass", help="Mock verdict when --mock is set")
    p.add_argument("--mock-response", type=Path, help="Path to JSON fixture matching Jev System One response")
    p.add_argument("--out", type=Path, help="Optional path to write JSON report")
    return p


def _collect_candidates(ns: argparse.Namespace) -> dict[str, Path]:
    candidates: dict[str, Path] = {}
    if ns.frames_dir is not None:
        candidates.update(discover_gameplay_frames(ns.frames_dir))
    for slot, attr in (
        ("hero_closeup", "hero_closeup"),
        ("wide_shot", "wide_shot"),
        ("action_frame", "action_frame"),
        ("hud_frame", "hud_frame"),
    ):
        val = getattr(ns, attr, None)
        if val is not None:
            candidates[slot] = val
    for idx, raw in enumerate(ns.candidate or []):
        label, path = _parse_candidate_arg(raw, idx)
        if label in candidates:
            label = f"{label}_{idx}"
        candidates[label] = path
    return candidates


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    ns = parser.parse_args(argv if argv is not None else sys.argv[1:])
    try:
        candidates = _collect_candidates(ns)
        if not candidates:
            raise ValueError(
                "Provide at least one --candidate (or --frames-dir / --hero-closeup / --wide-shot / --action-frame / --hud-frame)"
            )
        report: dict[str, Any] = run_visual_qa(
            mode=ns.mode,
            candidates=candidates,
            style_ref=ns.style_ref,
            glb_path=ns.glb,
            max_tris=ns.max_tris,
            fps_report_path=ns.fps_report,
            min_fps=ns.min_fps,
            threshold=ns.threshold,
            model=ns.model,
            include_box=not ns.no_box,
            dry_run=ns.dry_run,
            mock=ns.mock,
            mock_verdict=ns.mock_verdict,
            mock_response_path=ns.mock_response,
            base_url=ns.base_url,
            timeout_s=ns.timeout,
        )
    except (ValueError, FileNotFoundError, PermissionError, RuntimeError) as exc:
        err_payload = {"ok": False, "pass": False, "error": str(exc)}
        print(json.dumps(err_payload, indent=2), file=sys.stderr)
        return 2

    rendered = json.dumps(report, indent=2) + "\n"
    if ns.out is not None:
        ns.out.parent.mkdir(parents=True, exist_ok=True)
        ns.out.write_text(rendered, encoding="utf-8")
    print(rendered, end="")
    return 0 if report.get("pass") else 1


if __name__ == "__main__":
    raise SystemExit(main())
