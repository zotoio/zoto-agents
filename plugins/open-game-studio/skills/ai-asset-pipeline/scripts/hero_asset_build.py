#!/usr/bin/env python3
"""D20 Hero Asset Build CLI (d20-hero-asset).

One-command local-GPU hero asset pipeline:
  ComfyUI (+ optional .safetensors LoRA) -> TRELLIS.2 -> Blender 5.2.1 visible
  postprocess (<25k-tri GLB export) -> turntable contact sheet -> optional Jev
  visual-QA gate (--mode asset).

Preserves Blender 5.2.1 no-splash startup, no Cycles device enumeration,
temp_override(active_object/window/screen), and Wayland quit SIGSEGV salvage.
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

from local_gpu.adapters.comfy_stages import ALLOWED_WORKFLOW_TEMPLATES  # noqa: E402
from local_gpu.hero_asset import (  # noqa: E402
    DEFAULT_HERO_MAX_TRIS,
    HARD_HERO_MAX_TRIS,
    run_hero_asset_build,
)
from local_gpu.visual_qa import DEFAULT_SCORE_THRESHOLD  # noqa: E402


def _load_loras(path: Path | None) -> list[dict[str, Any]]:
    if path is None:
        return []
    doc = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(doc, list):
        return doc
    if isinstance(doc, dict) and isinstance(doc.get("loras"), list):
        return doc["loras"]
    if isinstance(doc, dict) and isinstance((doc.get("art_direction") or {}).get("loras"), list):
        return doc["art_direction"]["loras"]
    raise ValueError("--loras JSON must be a list of LoRA specs or an object containing a 'loras' list")


def _parse_lod_ratios(raw: str | None) -> list[float] | None:
    if not raw:
        return None
    ratios = [float(part.strip()) for part in raw.split(",") if part.strip()]
    for r in ratios:
        if r <= 0.0 or r > 1.0:
            raise ValueError(f"LOD ratio must be in (0, 1], got {r}")
    return ratios


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="d20-hero-asset",
        description="Build a <25k-tri hero GLB + turntable contact sheet (ComfyUI + LoRA -> TRELLIS.2 -> Blender 5.2.1).",
    )
    p.add_argument("--project", type=Path, default=Path("."), help="Game project root (default: .)")
    p.add_argument("--id", required=True, dest="asset_id", help="Safe hero asset slug (e.g. highland_warrior)")
    p.add_argument("--prompt", help="ComfyUI concept/turntable positive prompt")
    p.add_argument("--negative", default="blurry, watermark, text, noisy background", help="Negative prompt")
    p.add_argument("--concept-image", type=Path, help="Existing concept image (skips ComfyUI stage)")
    p.add_argument("--loras", type=Path, help="JSON file with .safetensors LoRA stack specs + provenance")
    p.add_argument("--lora-preset", help="Curated LoRA preset id from references/lora-presets.json")
    p.add_argument(
        "--workflow-template",
        choices=sorted(ALLOWED_WORKFLOW_TEMPLATES),
        help="Optional explicit ComfyUI workflow template",
    )
    p.add_argument("--seed", type=int, default=42, help="Deterministic generation seed (default: 42)")
    p.add_argument(
        "--max-tris",
        type=int,
        default=DEFAULT_HERO_MAX_TRIS,
        help=f"Maximum triangle budget (default: {DEFAULT_HERO_MAX_TRIS}, hard cap: {HARD_HERO_MAX_TRIS} <25k)",
    )
    p.add_argument("--scale", type=float, default=1.0, help="Target scale multiplier in meters (default: 1.0)")
    p.add_argument("--texture-size", type=int, default=1024, help="Max texture dimension px (default: 1024)")
    p.add_argument("--lod-ratios", help="Optional comma-separated LOD ratios, e.g. '1.0,0.5'")
    mode_grp = p.add_mutually_exclusive_group()
    mode_grp.add_argument(
        "--visible-blender",
        action="store_true",
        default=True,
        help="Run Blender 5.2.1 in visible studio mode with Wayland quit salvage (default)",
    )
    mode_grp.add_argument(
        "--headless-blender",
        action="store_true",
        help="Force headless Blender (-b --factory-startup)",
    )
    p.add_argument("--blender-bin", help="Explicit Blender binary path")
    p.add_argument("--views", type=int, default=4, help="Number of turntable angles (1-8, default: 4)")
    p.add_argument("--turntable-size", type=int, default=512, help="Per-angle render size px (default: 512)")
    p.add_argument("--out-dir", type=Path, help="Output directory inside project root (default: artifacts/hero-assets/<id>)")
    # Optional direct Jev visual-QA chaining
    p.add_argument("--style-ref", type=Path, help="Locked style reference image (e.g. org1.jpg)")
    p.add_argument("--run-qa", action="store_true", help="Automatically run Jev visual-QA gate (--mode asset) after turntable")
    p.add_argument(
        "--qa-threshold",
        type=float,
        default=DEFAULT_SCORE_THRESHOLD,
        help=f"Jev visual-QA score threshold (default: {DEFAULT_SCORE_THRESHOLD})",
    )
    p.add_argument("--qa-mock-verdict", choices=["pass", "fail"], default="pass", help="Mock QA verdict when --mock + --run-qa")
    # Offline / CI modes
    p.add_argument("--mock", action="store_true", help="Run full pipeline with deterministic mock fixtures (CI)")
    p.add_argument("--dry-run", action="store_true", help="Validate config/LoRAs and emit stage plan without GPU/Blender")
    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    ns = parser.parse_args(argv if argv is not None else sys.argv[1:])
    try:
        loras = _load_loras(ns.loras)
        lod_ratios = _parse_lod_ratios(ns.lod_ratios)
        visible = not ns.headless_blender
        report = run_hero_asset_build(
            project_root=ns.project,
            asset_id=ns.asset_id,
            skill_dir=SKILL_DIR,
            prompt=ns.prompt,
            negative_prompt=ns.negative,
            concept_image=ns.concept_image,
            loras=loras,
            lora_preset=ns.lora_preset,
            workflow_template=ns.workflow_template,
            seed=ns.seed,
            max_tris=ns.max_tris,
            scale_meters=ns.scale,
            texture_size=ns.texture_size,
            lod_ratios=lod_ratios,
            visible_blender=visible,
            blender_binary=ns.blender_bin,
            views=ns.views,
            turntable_size=ns.turntable_size,
            out_dir=ns.out_dir,
            style_ref=ns.style_ref,
            run_qa=ns.run_qa,
            qa_threshold=ns.qa_threshold,
            qa_mock_verdict=ns.qa_mock_verdict,
            mock=ns.mock,
            dry_run=ns.dry_run,
        )
    except (ValueError, FileNotFoundError, PermissionError, RuntimeError) as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, indent=2), file=sys.stderr)
        return 2

    print(json.dumps(report, indent=2))
    return 0 if report.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
