"""One-command Hero Asset Build workflow.

Composes D20's proven local-GPU stages into a single deterministic pipeline:
  1. ComfyUI concept/turntable generation (+ optional .safetensors-only LoRA stack)
  2. TRELLIS.2 image-to-3D GLB generation
  3. Blender 5.2.1 visible postprocess (<25k-tri GLB export + Wayland SIGSEGV salvage + meshopt)
  4. Multi-angle Blender turntable render + contact sheet PNG ready for Jev visual-QA
  5. Optional Jev automated visual-QA gate (--mode asset)

Preserves all Blender 5.2.1 studio fixes (no-splash startup with register/unregister,
no Cycles device enumeration, temp_override with active_object/window/screen, and
Wayland wl_egl_window_destroy quit SIGSEGV salvage) and strips secrets from every
child process.
"""

from __future__ import annotations

import json
import re
import shutil
import struct
import subprocess
import time
import uuid
import zlib
from pathlib import Path
from typing import Any

from .adapters.base import AdapterContext, StageOutput
from .adapters.comfy_stages import ALLOWED_WORKFLOW_TEMPLATES, ConceptArtAdapter
from .adapters.gpu_cli import ImageTo3DAdapter
from .adapters.postprocess import PostprocessAdapter, is_segfault_exit
from .lora import get_lora_preset, summarize_lora_provenance, validate_lora_stack
from .paths import require_inside_root
from .runner import build_contact_sheet, load_pins
from .studio import (
    blender_argv,
    blender_env_for_studio,
    blender_user_scripts_dir,
    find_blender,
    spawn_blender_visible,
    write_blender_startup_no_splash,
)
from .telemetry import TelemetryLog
from .upstream.paths import install_root as resolve_install_root
from .validators import glb_triangle_count, validate_glb_budget
from .visual_qa import (
    DEFAULT_ASSET_MAX_TRIS,
    DEFAULT_SCORE_THRESHOLD,
    run_visual_qa,
)

SAFE_ASSET_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,62}$")
DEFAULT_HERO_MAX_TRIS = 24500
HARD_HERO_MAX_TRIS = DEFAULT_ASSET_MAX_TRIS  # 24999 (strictly < 25k)


def _make_mock_view_png(width: int, height: int, tint: tuple[int, int, int]) -> bytes:
    """Create a deterministic, non-blank RGBA PNG tile for mock turntable contact sheets."""
    r0, g0, b0 = tint
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        for x in range(width):
            dx = (x - width * 0.5) / max(1.0, width * 0.5)
            dy = (y - height * 0.5) / max(1.0, height * 0.5)
            inside = (dx * dx + dy * dy) < 0.45
            if inside:
                raw.extend((r0, g0, b0, 255))
            else:
                raw.extend((46, 48, 54, 255))

    def _chunk(tag: bytes, payload: bytes) -> bytes:
        crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", zlib.compress(bytes(raw), 6))
        + _chunk(b"IEND", b"")
    )


def turntable_marker_path(views_dir: Path) -> Path:
    return views_dir / "turntable.ogs_done.json"


def turntable_wayland_salvageable(
    *,
    views_dir: Path,
    expected_views: int,
    run_id: str,
    started_at: float,
    skew_s: float = 2.0,
) -> tuple[bool, list[str], dict[str, Any]]:
    """Salvage Blender 5.2.1 Wayland quit SIGSEGV only if marker + fresh PNG views match."""
    meta: dict[str, Any] = {
        "visible_blender": True,
        "wayland_shutdown_salvage": True,
        "run_id": run_id,
    }
    marker = turntable_marker_path(views_dir)
    if not marker.is_file():
        return False, ["turntable_render_failed_visible", "missing_completion_marker"], meta
    if marker.stat().st_mtime < started_at - skew_s:
        return False, ["turntable_render_failed_visible", "stale_completion_marker"], meta
    try:
        payload = json.loads(marker.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False, ["turntable_render_failed_visible", "unreadable_completion_marker"], meta
    if not payload.get("ok") or payload.get("run_id") != run_id:
        return False, ["turntable_render_failed_visible", "completion_marker_mismatch"], meta

    expected = [views_dir / f"view_{i:02d}.png" for i in range(expected_views)]
    listed = payload.get("outputs") or []
    if len(listed) != len(expected):
        return False, ["turntable_render_failed_visible", "completion_marker_output_count"], meta

    issues: list[str] = []
    for p in expected:
        if not p.is_file():
            issues.append(f"missing_view:{p.name}")
            continue
        if p.stat().st_mtime < started_at - skew_s:
            issues.append(f"stale_view:{p.name}")
            continue
        if p.stat().st_size < 24 or not p.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"):
            issues.append(f"invalid_png:{p.name}")
    if issues:
        return False, ["turntable_render_failed_visible", *issues], meta

    meta["salvaged_segfault_exit"] = True
    return True, [], meta


def render_glb_turntable(
    *,
    glb_path: Path,
    out_sheet: Path,
    views_dir: Path,
    views: int = 4,
    size_px: int = 512,
    visible_blender: bool = True,
    blender_binary: str | None = None,
    install_root: Path | None = None,
    mock: bool = False,
    dry_run: bool = False,
) -> StageOutput:
    """Render multi-angle GLB turntable views and composite a contact sheet PNG."""
    views = max(1, min(8, int(views)))
    size_px = max(128, min(1024, int(size_px)))

    if dry_run:
        return StageOutput(
            ok=True,
            artifact=out_sheet,
            skipped=True,
            skip_reason="dry_run",
            meta={"views": views, "size_px": size_px, "visible_blender": visible_blender},
        )

    views_dir.mkdir(parents=True, exist_ok=True)
    out_sheet.parent.mkdir(parents=True, exist_ok=True)

    if mock:
        tints = [
            (188, 122, 74),
            (152, 134, 92),
            (120, 148, 118),
            (168, 108, 96),
            (140, 130, 160),
            (176, 156, 88),
            (108, 140, 154),
            (164, 124, 132),
        ]
        view_paths: list[Path] = []
        for idx in range(views):
            vp = views_dir / f"view_{idx:02d}.png"
            vp.write_bytes(_make_mock_view_png(64, 64, tints[idx % len(tints)]))
            view_paths.append(vp)
        build_contact_sheet(view_paths, out_sheet)
        return StageOutput(
            ok=True,
            artifact=out_sheet,
            meta={"mock": True, "views": views, "view_files": [str(p) for p in view_paths]},
        )

    blender_bin = find_blender(blender_binary)
    script = Path(__file__).resolve().parent / "blender_scripts" / "render_turntable.py"
    if not blender_bin or not script.is_file():
        return StageOutput(
            ok=False,
            issues=["missing_blender_for_turntable"],
            meta={"blender_binary": blender_bin},
        )

    inst = install_root or resolve_install_root()
    user_scripts = blender_user_scripts_dir(inst)
    write_blender_startup_no_splash(user_scripts)

    run_id = uuid.uuid4().hex
    marker = turntable_marker_path(views_dir)
    if marker.is_file():
        marker.unlink()

    headless = not visible_blender
    argv = blender_argv(
        blender_bin,
        headless=headless,
        script=script,
        script_args=[str(glb_path), str(views_dir), str(views), str(size_px), run_id],
    )
    env = blender_env_for_studio(user_scripts_dir=user_scripts if visible_blender else None)

    started_at = time.time()
    salvage_meta: dict[str, Any] = {}
    if headless:
        proc = subprocess.run(argv, capture_output=True, text=True, check=False, env=env)
        if proc.returncode != 0:
            return StageOutput(
                ok=False,
                issues=["turntable_render_failed"],
                meta={"stderr": proc.stderr[-500:], "returncode": proc.returncode},
            )
    else:
        pop = spawn_blender_visible(blender_bin, argv, user_scripts_dir=user_scripts)
        rc = pop.wait(timeout=1800)
        stderr_tail = (pop.stderr.read() if pop.stderr else "")[-800:]
        if rc != 0:
            if is_segfault_exit(rc):
                ok, issues, salvage_meta = turntable_wayland_salvageable(
                    views_dir=views_dir,
                    expected_views=views,
                    run_id=run_id,
                    started_at=started_at,
                )
                salvage_meta["returncode"] = rc
                salvage_meta["stderr"] = stderr_tail
                if not ok:
                    return StageOutput(ok=False, issues=issues, meta=salvage_meta)
            else:
                return StageOutput(
                    ok=False,
                    issues=["turntable_render_failed_visible"],
                    meta={"stderr": stderr_tail, "visible_blender": True, "returncode": rc},
                )

    view_paths = [views_dir / f"view_{i:02d}.png" for i in range(views)]
    missing = [p.name for p in view_paths if not p.is_file()]
    if missing:
        return StageOutput(ok=False, issues=[f"missing_turntable_views:{','.join(missing)}"])

    build_contact_sheet(view_paths, out_sheet)
    meta: dict[str, Any] = {
        "blender": blender_bin,
        "views": views,
        "size_px": size_px,
        "view_files": [str(p) for p in view_paths],
        "run_id": run_id,
    }
    meta.update(salvage_meta)
    return StageOutput(ok=True, artifact=out_sheet, meta=meta)


def run_hero_asset_build(
    *,
    project_root: Path,
    asset_id: str,
    skill_dir: Path,
    prompt: str | None = None,
    negative_prompt: str = "blurry, watermark, text, noisy background",
    concept_image: Path | None = None,
    loras: list[dict[str, Any]] | None = None,
    lora_preset: str | None = None,
    workflow_template: str | None = None,
    seed: int = 42,
    max_tris: int = DEFAULT_HERO_MAX_TRIS,
    scale_meters: float = 1.0,
    texture_size: int = 1024,
    lod_ratios: list[float] | None = None,
    visible_blender: bool = True,
    blender_binary: str | None = None,
    views: int = 4,
    turntable_size: int = 512,
    out_dir: Path | None = None,
    style_ref: Path | None = None,
    run_qa: bool = False,
    qa_threshold: float = DEFAULT_SCORE_THRESHOLD,
    qa_mock_verdict: str = "pass",
    mock: bool = False,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Execute the Hero Asset Build workflow end-to-end and return a structured report."""
    if not SAFE_ASSET_ID_RE.match(asset_id):
        raise ValueError(f"Unsafe asset id {asset_id!r}: expected lowercase slug matching ^[a-z0-9][a-z0-9_-]{{0,62}}$")
    if max_tris < 100 or max_tris > HARD_HERO_MAX_TRIS:
        raise ValueError(
            f"--max-tris must be between 100 and {HARD_HERO_MAX_TRIS} (strictly <25k hero budget), got {max_tris}"
        )
    if workflow_template and workflow_template not in ALLOWED_WORKFLOW_TEMPLATES:
        raise ValueError(f"Unknown workflow_template {workflow_template!r}")
    if lora_preset and get_lora_preset(skill_dir, lora_preset) is None:
        raise ValueError(f"Unknown lora_preset {lora_preset!r}")
    if not prompt and concept_image is None:
        raise ValueError("Provide --prompt (for ComfyUI concept_art) or --concept-image (existing concept image)")

    proj = project_root.resolve()
    target_dir = (out_dir if out_dir is not None else proj / "artifacts" / "hero-assets" / asset_id).resolve()
    require_inside_root(target_dir, proj, label="out_dir")

    effective_loras = list(loras or [])
    if effective_loras:
        lora_errs, lora_warns = validate_lora_stack(effective_loras, check_disk=False)
        if lora_errs:
            raise ValueError("LoRA validation failed (.safetensors + provenance required): " + "; ".join(lora_errs))
    else:
        lora_warns = []

    if concept_image is not None:
        concept_resolved = concept_image.resolve()
        if not concept_resolved.is_file():
            raise FileNotFoundError(f"Concept image not found: {concept_image}")
    else:
        concept_resolved = None

    if style_ref is not None and not style_ref.resolve().is_file():
        raise FileNotFoundError(f"Style reference image not found: {style_ref}")

    target_dir.mkdir(parents=True, exist_ok=True)
    pins = load_pins(skill_dir)
    telemetry = TelemetryLog(target_dir / "hero-build-events.jsonl")

    item: dict[str, Any] = {
        "id": asset_id,
        "kind": "character",
        "scale_meters": scale_meters,
        "prompts": {
            "concept": prompt or f"hero 3D game asset concept, {asset_id}",
            "negative": negative_prompt,
        },
        "_effective_loras": effective_loras,
    }
    if lora_preset:
        item["_lora_preset"] = lora_preset
    if workflow_template:
        item["workflow_template"] = workflow_template

    budgets: dict[str, Any] = {
        "character_max_tris": max_tris,
        "prop_max_tris": max_tris,
        "texture_max_px": texture_size,
        "generate_lods": bool(lod_ratios),
        "lod_ratios": lod_ratios or [],
    }
    studio: dict[str, Any] = {
        "visible_blender": bool(visible_blender),
        "blender_force_headless": not bool(visible_blender),
        "blender_binary": blender_binary,
    }
    prefs: dict[str, Any] = {"image_to_3d_backend": "trellis2"}

    def _ctx(stage: str) -> AdapterContext:
        return AdapterContext(
            project_root=proj,
            work_dir=target_dir,
            seed=seed,
            item=item,
            stage=stage,
            budgets=budgets,
            prefs=prefs,
            studio=studio,
            pins=pins,
            telemetry=telemetry,
            mock=mock,
            dry_run=dry_run,
        )

    stages_report: list[dict[str, Any]] = []
    issues: list[str] = []

    def _record_stage(stage: str, out: StageOutput) -> None:
        stages_report.append(
            {
                "stage": stage,
                "ok": out.ok,
                "skipped": out.skipped,
                "reason": out.skip_reason,
                "artifact": str(out.artifact) if out.artifact else None,
                "issues": out.issues,
                "meta": out.meta,
            }
        )
        issues.extend(out.issues)

    # Stage 1: ComfyUI + optional .safetensors LoRA (or pre-supplied concept image)
    if concept_resolved is not None:
        staged_concept = target_dir / f"{asset_id}_concept{concept_resolved.suffix.lower()}"
        if not dry_run and concept_resolved != staged_concept:
            shutil.copy2(concept_resolved, staged_concept)
        concept_out = StageOutput(
            ok=True,
            artifact=staged_concept if not dry_run else concept_resolved,
            skipped=True,
            skip_reason="existing_concept_image",
            meta={"source": str(concept_resolved)},
        )
    else:
        concept_out = ConceptArtAdapter().run(_ctx("concept_art"), {})
    _record_stage("concept_art", concept_out)

    # Stage 2: TRELLIS.2 image-to-3D
    trellis_out = StageOutput(ok=False, issues=["aborted_after_concept_art"])
    if concept_out.ok:
        trellis_out = ImageTo3DAdapter().run(
            _ctx("image_to_3d"),
            {"image": str(concept_out.artifact) if concept_out.artifact else None},
        )
        _record_stage("image_to_3d", trellis_out)

    # Stage 3: Blender 5.2.1 visible postprocess (<25k tris)
    post_out = StageOutput(ok=False, issues=["aborted_after_image_to_3d"])
    if concept_out.ok and trellis_out.ok:
        post_out = PostprocessAdapter().run(
            _ctx("postprocess"),
            {"glb": str(trellis_out.artifact) if trellis_out.artifact else None},
        )
        _record_stage("postprocess", post_out)

    # Stage 4: Turntable render + contact sheet ready for Jev visual-QA
    sheet_path = target_dir / f"{asset_id}_turntable_sheet.png"
    turntable_out = StageOutput(ok=False, issues=["aborted_after_postprocess"])
    if concept_out.ok and trellis_out.ok and post_out.ok:
        turntable_out = render_glb_turntable(
            glb_path=post_out.artifact if post_out.artifact else target_dir / f"{asset_id}_final.glb",
            out_sheet=sheet_path,
            views_dir=target_dir / "turntable_views",
            views=views,
            size_px=turntable_size,
            visible_blender=visible_blender,
            blender_binary=blender_binary,
            mock=mock,
            dry_run=dry_run,
        )
        _record_stage("turntable", turntable_out)

    # Compute deterministic GLB triangle count when exported
    final_glb = post_out.artifact if (post_out.ok and post_out.artifact and post_out.artifact.is_file()) else None
    tri_count = glb_triangle_count(final_glb) if final_glb else None
    if final_glb is not None and not dry_run:
        budget_issues = validate_glb_budget(final_glb, max_tris)
        for bi in budget_issues:
            if bi not in issues:
                issues.append(bi)

    # Stage 5 (optional): Jev visual-QA gate (--mode asset)
    visual_qa_result: dict[str, Any] | None = None
    if run_qa and concept_out.ok and trellis_out.ok and post_out.ok and turntable_out.ok:
        if dry_run:
            visual_qa_result = {
                "ok": True,
                "pass": True,
                "dry_run": True,
                "mode": "asset",
                "style_ref": str(style_ref.resolve()) if style_ref else None,
                "candidate": str(sheet_path),
                "max_tris": max_tris,
                "threshold": qa_threshold,
            }
        else:
            visual_qa_result = run_visual_qa(
                mode="asset",
                candidates={"turntable": sheet_path},
                style_ref=style_ref.resolve() if style_ref else None,
                glb_path=final_glb,
                max_tris=max_tris,
                threshold=qa_threshold,
                mock=mock,
                mock_verdict=qa_mock_verdict,
            )
            if not visual_qa_result.get("pass"):
                issues.append("visual_qa_failed")

    overall_ok = (not issues) and all(s["ok"] for s in stages_report)
    report: dict[str, Any] = {
        "ok": overall_ok,
        "dry_run": dry_run,
        "mock": mock,
        "asset_id": asset_id,
        "out_dir": str(target_dir),
        "max_tris": max_tris,
        "triangle_count": tri_count,
        "visible_blender": visible_blender,
        "concept_image": str(concept_out.artifact) if concept_out.artifact else None,
        "glb": str(final_glb) if final_glb else (str(target_dir / f"{asset_id}_final.glb") if dry_run else None),
        "turntable_sheet": str(sheet_path) if (sheet_path.is_file() or dry_run) else None,
        "lora_provenance": summarize_lora_provenance(effective_loras),
        "lora_warnings": lora_warns,
        "stages": stages_report,
        "issues": issues,
        "visual_qa": visual_qa_result,
        "next_visual_qa_command": (
            f"python3 skills/ai-asset-pipeline/scripts/visual_qa_jev.py --mode asset "
            f"--candidate turntable={sheet_path}"
            + (f" --style-ref {style_ref.resolve()}" if style_ref else "")
            + (f" --glb {final_glb}" if final_glb else "")
            + f" --max-tris {max_tris}"
        ),
    }

    report_path = target_dir / f"{asset_id}_build_report.json"
    if not dry_run:
        report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        report["report_path"] = str(report_path)
    return report
