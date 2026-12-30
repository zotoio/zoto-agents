"""Blender cleanup + glTF-Transform compression."""

from __future__ import annotations

import json
import shutil
import subprocess
import time
import uuid
from pathlib import Path
from typing import Any, Sequence

from ..install.hf_auth import inference_env
from ..studio import (
    blender_argv,
    blender_env_for_studio,
    blender_user_scripts_dir,
    find_blender,
    spawn_blender_visible,
    write_blender_startup_no_splash,
)
from ..validators import glb_triangle_count, validate_glb_budget
from .base import AdapterContext, StageOutput
from .reuse import mock_fixture


def completion_marker_path(dst: Path) -> Path:
    """Sidecar written by postprocess_glb.py after all LOD exports succeed."""
    return Path(f"{dst}.ogs_done.json")


def expected_postprocess_outputs(dst: Path, lod_ratios: Sequence[float] | None) -> list[Path]:
    ratios = list(lod_ratios) if lod_ratios else [1.0]
    outs: list[Path] = []
    for idx, _ in enumerate(ratios):
        outs.append(dst if idx == 0 else dst.with_suffix(f".lod{idx}.glb"))
    return outs


def is_segfault_exit(returncode: int) -> bool:
    """True for SIGSEGV exit status (Python -signal or shell 128+signal)."""
    return returncode in (-11, 139)


def visible_wayland_shutdown_salvageable(
    *,
    dst: Path,
    lod_ratios: Sequence[float] | None,
    run_id: str,
    started_at: float,
    max_tris: int,
    skew_s: float = 2.0,
) -> tuple[bool, list[str], dict[str, Any]]:
    """Accept Wayland quit SIGSEGV only when this run's marker + outputs are fresh/valid.

    Returns (ok, issues, meta). ok means the export completed and the nonzero exit
    can be ignored so compression may continue.
    """
    meta: dict[str, Any] = {
        "visible_blender": True,
        "wayland_shutdown_salvage": True,
        "run_id": run_id,
    }
    marker = completion_marker_path(dst)
    if not marker.is_file():
        return False, ["blender_post_failed_visible", "missing_completion_marker"], meta
    if marker.stat().st_mtime < started_at - skew_s:
        return False, ["blender_post_failed_visible", "stale_completion_marker"], meta
    try:
        payload = json.loads(marker.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False, ["blender_post_failed_visible", "unreadable_completion_marker"], meta
    if not payload.get("ok") or payload.get("run_id") != run_id:
        return False, ["blender_post_failed_visible", "completion_marker_mismatch"], meta

    expected = expected_postprocess_outputs(dst, lod_ratios)
    listed = payload.get("outputs") or []
    if len(listed) != len(expected):
        return False, ["blender_post_failed_visible", "completion_marker_output_count"], meta

    issues: list[str] = []
    for path in expected:
        if not path.is_file():
            issues.append(f"missing_output:{path.name}")
            continue
        if path.stat().st_mtime < started_at - skew_s:
            issues.append(f"stale_output:{path.name}")
            continue
        if path.stat().st_size < 12:
            issues.append(f"empty_output:{path.name}")
            continue
        if glb_triangle_count(path) is None:
            issues.append(f"unreadable_glb:{path.name}")
    if issues:
        return False, ["blender_post_failed_visible", *issues], meta

    budget_issues = validate_glb_budget(dst, max_tris)
    if budget_issues:
        return False, ["blender_post_failed_visible", *budget_issues], meta

    meta["salvaged_segfault_exit"] = True
    return True, [], meta


class PostprocessAdapter:
    name = "postprocess"

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput:
        kind = ctx.item["kind"]
        tri_kind = (ctx.item.get("kind") or "character").lower()
        max_tris = int(
            ctx.budgets.get("character_max_tris" if tri_kind == "character" else "prop_max_tris", 30000)
        )
        if kind in {"voice", "sfx", "music", "concept", "texture"}:
            art = inputs.get("artifact") or inputs.get("image") or inputs.get("audio")
            if art and Path(art).is_file():
                return StageOutput(ok=True, artifact=Path(art), skipped=True, skip_reason="non_mesh_kind")
            return StageOutput(ok=False, issues=["missing_artifact"])

        glb = inputs.get("glb") or inputs.get("artifact")
        if not glb:
            return StageOutput(ok=False, issues=["missing_glb_for_postprocess"])
        glb_path = Path(glb)
        out = ctx.work_dir / f"{ctx.item['id']}_final.glb"
        scale = ctx.item.get("scale_meters") or 1.0

        if ctx.dry_run:
            return StageOutput(ok=True, skipped=True, skip_reason="dry_run")

        if ctx.mock:
            out.write_bytes(mock_fixture(ctx, "mesh.glb", ".glb").read_bytes())
            return StageOutput(ok=True, artifact=out, meta={"mock": True})

        blender_bin = find_blender((ctx.studio or {}).get("blender_binary"))
        script = Path(__file__).resolve().parents[1] / "blender_scripts" / "postprocess_glb.py"
        if not blender_bin or not script.is_file():
            shutil.copy2(glb_path, out)
            issues = validate_glb_budget(out, max_tris)
            return StageOutput(ok=not issues, artifact=out, issues=issues, meta={"blender": "skipped"})

        studio = ctx.studio or {}
        visible = bool(studio.get("visible_blender", False)) and not bool(
            studio.get("blender_force_headless", False)
        )
        headless = not visible
        lod_ratios = ctx.budgets.get("lod_ratios") if ctx.budgets.get("generate_lods") else []
        run_id = uuid.uuid4().hex

        user_scripts = blender_user_scripts_dir(ctx.install_root)
        write_blender_startup_no_splash(user_scripts)
        marker = completion_marker_path(out)
        if marker.is_file():
            marker.unlink()
        script_args = [
            str(glb_path),
            str(out),
            str(scale),
            str(max_tris),
            json.dumps(lod_ratios) if lod_ratios else "",
            run_id,
        ]
        argv = blender_argv(
            blender_bin,
            headless=headless,
            script=script,
            script_args=script_args,
        )
        studio_env = blender_env_for_studio(
            user_scripts_dir=user_scripts if visible else None
        )

        started_at = time.time()
        salvage_meta: dict[str, Any] = {}
        if headless:
            proc = subprocess.run(argv, capture_output=True, text=True, check=False, env=studio_env)
            if proc.returncode != 0:
                ctx.telemetry.record("stage_fail", stage=self.name, stderr=proc.stderr[-1500:])
                return StageOutput(ok=False, issues=["blender_post_failed"], meta={"stderr": proc.stderr[-400:]})
        else:
            pop = spawn_blender_visible(blender_bin, argv, user_scripts_dir=user_scripts)
            rc = pop.wait(timeout=3600)
            stderr_tail = (pop.stderr.read() if pop.stderr else "")[-800:]
            if rc != 0:
                if is_segfault_exit(rc):
                    ok, issues, salvage_meta = visible_wayland_shutdown_salvageable(
                        dst=out,
                        lod_ratios=lod_ratios,
                        run_id=run_id,
                        started_at=started_at,
                        max_tris=max_tris,
                    )
                    salvage_meta["stderr"] = stderr_tail
                    salvage_meta["returncode"] = rc
                    if not ok:
                        ctx.telemetry.record(
                            "stage_fail",
                            stage=self.name,
                            stderr=stderr_tail,
                            issues=issues,
                        )
                        return StageOutput(
                            ok=False,
                            issues=issues,
                            meta=salvage_meta,
                        )
                    ctx.telemetry.record(
                        "blender_visible_wayland_shutdown_salvaged",
                        stage=self.name,
                        returncode=rc,
                        run_id=run_id,
                    )
                else:
                    return StageOutput(
                        ok=False,
                        issues=["blender_post_failed_visible"],
                        meta={
                            "stderr": stderr_tail,
                            "visible_blender": True,
                            "returncode": rc,
                        },
                    )

        if shutil.which("pnpm"):
            self._gltf_transform(ctx, out)

        issues = validate_glb_budget(out, max_tris)
        meta: dict[str, Any] = {"blender": blender_bin, "run_id": run_id}
        meta.update(salvage_meta)
        return StageOutput(ok=not issues, artifact=out, issues=issues, meta=meta)

    def _gltf_transform(self, ctx: AdapterContext, glb: Path) -> None:
        tmp = glb.with_suffix(".opt.glb")
        pkg = (ctx.pins.get("repos") or {}).get("gltf_transform", {}).get("npm", "@gltf-transform/cli@4.5.1")
        cmd = [
            "pnpm",
            "dlx",
            pkg,
            "optimize",
            str(glb),
            str(tmp),
            "--compress",
            "meshopt",
        ]
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            cwd=str(ctx.project_root),
            env=inference_env(install_root=ctx.install_root),
            check=False,
        )
        if proc.returncode == 0 and tmp.is_file():
            tmp.replace(glb)
            ctx.telemetry.record("gltf_transform_ok", file=str(glb))
