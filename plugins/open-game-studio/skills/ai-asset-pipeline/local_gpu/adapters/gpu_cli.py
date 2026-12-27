"""Subprocess adapters to pinned per-tool venv entrypoints."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

from ..d20_root import find_d20_root, skill_dir
from ..install.hf_auth import inference_env
from ..install.python_runtime import venv_bin_dir
from ..upstream.trellis2_runtime import trellis2_src_dir
from .base import AdapterContext, StageOutput
from .reuse import mock_fixture, try_existing_glb, try_existing_audio, try_mesh2motion_cc0


def _run_cli(
    ctx: AdapterContext,
    cmd: list[str],
    *,
    env_extra: dict[str, str] | None = None,
    cwd: Path | None = None,
) -> subprocess.CompletedProcess[str]:
    env = inference_env(install_root=ctx.install_root)
    env.setdefault("CUDA_VISIBLE_DEVICES", "0")
    if env_extra:
        env.update(env_extra)
    return subprocess.run(
        cmd,
        cwd=str(cwd or ctx.work_dir),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


def _gpu_env(ctx: AdapterContext, tool: str) -> dict[str, str]:
    env: dict[str, str] = {"OGS_LOCAL_GPU_ROOT": str(ctx.install_root)}
    tex = ctx.budgets.get("texture_max_px")
    if tex is not None:
        env["OGS_TEXTURE_MAX_PX"] = str(tex)
    kind = (ctx.item.get("kind") or "character").lower()
    tri_key = "character_max_tris" if kind == "character" else "prop_max_tris"
    dec = ctx.budgets.get(tri_key) or ctx.budgets.get("character_max_tris")
    if dec is not None and tool == "trellis2":
        env["OGS_TRELLIS2_DECIMATION"] = str(dec)
    trellis_m = ctx.install_root / "models" / "trellis2" / "TRELLIS.2-4B"
    if trellis_m.is_dir():
        env["OGS_TRELLIS2_MODEL"] = str(trellis_m)
    qwen_m = ctx.install_root / "models" / "qwen3_tts" / "Qwen3-TTS-12Hz-0.6B-CustomVoice"
    if qwen_m.is_dir():
        env["OGS_QWEN3_MODEL"] = str(qwen_m)
    sa_m = ctx.install_root / "models" / "stable_audio_3" / "small-sfx"
    if (sa_m / "model_config.json").is_file():
        env["OGS_STABLE_AUDIO_MODEL_DIR"] = str(sa_m)
    kim_root = ctx.install_root / "models" / "kimodo"
    if kim_root.is_dir():
        env["CHECKPOINT_DIR"] = str(kim_root)
        env["OGS_KIMODO_MODEL"] = "Kimodo-SOMA-RP-v1.2"
    py = ctx.env_venv_python(tool)
    if py.is_file() or py.is_symlink():
        # absolute() — not resolve() — keeps uv-symlinked python's sibling cmake/ninja on PATH.
        env["PATH"] = str(venv_bin_dir(py)) + os.pathsep + os.environ.get("PATH", "")
    py_paths = [str(skill_dir())]
    t2 = trellis2_src_dir(ctx.install_root)
    if t2 is not None:
        py_paths.insert(0, str(t2))
    existing = env.get("PYTHONPATH") or os.environ.get("PYTHONPATH")
    env["PYTHONPATH"] = os.pathsep.join(py_paths + ([existing] if existing else []))
    return env


def _cli_or_mock(
    ctx: AdapterContext,
    tool: str,
    args: list[str],
    out_path: Path,
    mock_name: str,
    ext: str,
) -> StageOutput:
    if ctx.dry_run:
        return StageOutput(ok=True, skipped=True, skip_reason="dry_run")
    if ctx.mock:
        art = mock_fixture(ctx, mock_name, ext)
        if art != out_path:
            out_path.write_bytes(art.read_bytes())
        return StageOutput(ok=True, artifact=out_path, meta={"mock": True, "tool": tool})

    ogs_tool = find_d20_root() / "skills/ai-asset-pipeline/scripts/ogs_tool.py"
    if not ogs_tool.is_file():
        return StageOutput(ok=False, issues=["missing_ogs_tool_runner"])
    if not ctx.env_venv_python(tool).is_file():
        return StageOutput(
            ok=False,
            issues=[f"missing_venv:{tool}"],
            meta={"install_hint": "python3 skills/ai-asset-pipeline/scripts/setup_local_gpu.py"},
        )

    proc = _run_cli(ctx, [sys.executable, str(ogs_tool), tool, *args], env_extra=_gpu_env(ctx, tool))
    if proc.returncode != 0:
        ctx.telemetry.record(
            "stage_fail",
            stage=ctx.stage,
            tool=tool,
            stderr=proc.stderr[-2000:],
            stdout=proc.stdout[-1000:],
        )
        return StageOutput(ok=False, issues=[f"cli_failed:{tool}"], meta={"stderr": proc.stderr[-500:]})

    if not out_path.is_file():
        return StageOutput(ok=False, issues=[f"missing_output:{out_path}"])
    ctx.telemetry.record("stage_ok", stage=ctx.stage, tool=tool, item=ctx.item["id"])
    return StageOutput(ok=True, artifact=out_path, meta={"tool": tool})


class ImageTo3DAdapter:
    name = "image_to_3d"

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput:
        reuse = try_existing_glb(ctx)
        if reuse:
            return reuse
        backend = ctx.prefs.get("image_to_3d_backend", "trellis2")
        if backend == "hunyuan3d_21" and not ctx.prefs.get("allow_hunyuan3d_21"):
            return StageOutput(
                ok=False,
                issues=["hunyuan3d_requires_opt_in"],
                meta={"hint": "set preferences.allow_hunyuan3d_21 true after licence review"},
            )
        tool = "trellis2" if backend == "trellis2" else "hunyuan3d_21"
        image = inputs.get("image")
        if not image:
            return StageOutput(ok=False, issues=["missing_concept_image"])
        out = ctx.work_dir / f"{ctx.item['id']}_raw.glb"
        args = [
            "image-to-3d",
            "--image",
            str(image),
            "--seed",
            str(ctx.seed),
            "--output",
            str(out),
        ]
        return _cli_or_mock(ctx, tool, args, out, "mesh.glb", ".glb")


class RigAdapter:
    name = "rig"

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput:
        mesh = inputs.get("glb")
        if not mesh:
            return StageOutput(ok=False, issues=["missing_mesh"])
        out = ctx.work_dir / f"{ctx.item['id']}_rigged.glb"
        args = ["rig", "--input", str(mesh), "--output", str(out)]
        return _cli_or_mock(ctx, "skintokens", args, out, "mesh.glb", ".glb")


class MotionAdapter:
    name = "motion"

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput:
        cc0 = try_mesh2motion_cc0(ctx)
        if cc0:
            return cc0
        rigged = inputs.get("glb")
        if not rigged:
            return StageOutput(ok=False, issues=["missing_rigged_glb"])
        out = ctx.work_dir / f"{ctx.item['id']}_motion.glb"
        prompt = (ctx.item.get("prompts") or {}).get("motion") or "walk forward cycle"
        args = ["motion", "--input", str(rigged), "--prompt", prompt, "--seed", str(ctx.seed), "--output", str(out)]
        return _cli_or_mock(ctx, "kimodo", args, out, "mesh.glb", ".glb")


class VoiceAdapter:
    name = "voice"

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput:
        reuse = try_existing_audio(ctx)
        if reuse:
            return reuse
        text = (ctx.item.get("prompts") or {}).get("voice") or ctx.item["id"]
        out = ctx.work_dir / f"{ctx.item['id']}_voice.wav"
        args = ["tts", "--text", text, "--seed", str(ctx.seed), "--output", str(out)]
        return _cli_or_mock(ctx, "qwen3_tts", args, out, "voice.wav", ".wav")


class SfxAdapter:
    name = "sfx"

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput:
        reuse = try_existing_audio(ctx)
        if reuse:
            return reuse
        text = (ctx.item.get("prompts") or {}).get("sfx") or "short game ui click"
        out = ctx.work_dir / f"{ctx.item['id']}_sfx.wav"
        args = ["sfx", "--prompt", text, "--seed", str(ctx.seed), "--duration", "2.0", "--output", str(out)]
        return _cli_or_mock(ctx, "stable_audio_3", args, out, "voice.wav", ".wav")


class MusicAdapter:
    name = "music"

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput:
        reuse = try_existing_audio(ctx)
        if reuse:
            return reuse
        if ctx.dry_run:
            return StageOutput(ok=True, skipped=True, skip_reason="dry_run")
        if ctx.mock:
            out = ctx.work_dir / f"{ctx.item['id']}_music.wav"
            out.write_bytes(mock_fixture(ctx, "voice.wav", ".wav").read_bytes())
            return StageOutput(ok=True, artifact=out, meta={"tool": "ace_step_mock"})

        ace = find_d20_root() / "skills/audio-and-music/scripts/acestep_client.py"
        if not ace.is_file():
            return StageOutput(ok=False, issues=["missing_acestep_client"])
        caption = (ctx.item.get("prompts") or {}).get("music") or "adventure game loop instrumental"
        out = ctx.work_dir / f"{ctx.item['id']}_music.mp3"
        ace_key = os.environ.get("ACESTEP_API_KEY")
        proc = _run_cli(
            ctx,
            [
                sys.executable,
                str(ace),
                "generate",
                "--caption",
                caption,
                "--duration",
                "30",
                "-o",
                str(out),
            ],
            env_extra={"ACESTEP_API_KEY": ace_key} if ace_key else None,
        )
        if proc.returncode != 0 or not out.is_file():
            ctx.telemetry.record("stage_fail", stage=self.name, tool="ace_step", stderr=proc.stderr[-1000:])
            return StageOutput(ok=False, issues=["ace_step_failed"], meta={"stderr": proc.stderr[-400:]})
        return StageOutput(ok=True, artifact=out, meta={"tool": "ACE-Step-1.5"})