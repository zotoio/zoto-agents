"""Blender cleanup + glTF-Transform compression."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any

from ..install.hf_auth import inference_env
from ..studio import (
    blender_argv,
    blender_env_for_studio,
    blender_user_scripts_dir,
    find_blender,
    spawn_blender_visible,
    write_blender_startup_no_splash,
)
from ..validators import validate_glb_budget
from .base import AdapterContext, StageOutput
from .reuse import mock_fixture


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
        import json as _json

        user_scripts = blender_user_scripts_dir(ctx.install_root)
        write_blender_startup_no_splash(user_scripts)
        script_args = [
            str(glb_path),
            str(out),
            str(scale),
            str(max_tris),
            _json.dumps(lod_ratios) if lod_ratios else "",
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
                return StageOutput(
                    ok=False,
                    issues=["blender_post_failed_visible"],
                    meta={"stderr": stderr_tail, "visible_blender": True},
                )

        if shutil.which("pnpm"):
            self._gltf_transform(ctx, out)

        issues = validate_glb_budget(out, max_tris)
        return StageOutput(ok=not issues, artifact=out, issues=issues, meta={"blender": blender_bin})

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