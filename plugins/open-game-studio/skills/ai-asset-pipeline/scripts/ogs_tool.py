#!/usr/bin/env python3
"""Unified local-GPU tool runner (verified upstream CLIs)."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPT_DIR.parent
sys.path.insert(0, str(SKILL_DIR))

from local_gpu.d20_root import find_d20_root, skill_dir  # noqa: E402
from local_gpu.install.hf_auth import inference_env  # noqa: E402
from local_gpu.install.python_runtime import venv_bin_dir  # noqa: E402
from local_gpu.upstream.kimodo_runtime import kimodo_preflight_errors  # noqa: E402
from local_gpu.upstream.trellis2_runtime import trellis2_src_dir  # noqa: E402
from local_gpu.upstream.paths import (  # noqa: E402
    install_root,
    local_kimodo_checkpoint_dir,
    local_qwen3_tts_model,
    local_stable_audio_sfx_dir,
    local_trellis2_model,
    src_dir,
    venv_python,
)

UPSTREAM_SCRIPTS = SKILL_DIR / "install" / "upstream_scripts"


def _py(tool: str) -> Path:
    p = venv_python(tool)
    if not p.is_file():
        raise FileNotFoundError(f"Missing venv for {tool}: {p}")
    return p


def _run(cmd: list[str], *, cwd: Path | None = None, env: dict[str, str] | None = None) -> int:
    # Use the provided mapping as the full child env so a stripped tool env cannot
    # be re-merged with host secrets from os.environ.
    full_env = inference_env(install_root=install_root()) if env is None else dict(env)
    return subprocess.run(cmd, cwd=str(cwd) if cwd else None, env=full_env, check=False).returncode


def _tool_env(py: Path | None = None) -> dict[str, str]:
    root = install_root()
    env = inference_env(install_root=root)
    env["OGS_LOCAL_GPU_ROOT"] = str(root)
    skill = skill_dir()
    path_extra: list[str] = [str(skill)]
    t2 = trellis2_src_dir(install_root())
    if t2 is not None:
        path_extra.insert(0, str(t2))
    env["PYTHONPATH"] = os.pathsep.join(path_extra + ([env["PYTHONPATH"]] if env.get("PYTHONPATH") else []))
    local = local_trellis2_model()
    if local:
        env["OGS_TRELLIS2_MODEL"] = str(local)
    q = local_qwen3_tts_model()
    if q:
        env["OGS_QWEN3_MODEL"] = str(q)
    sa = local_stable_audio_sfx_dir()
    if sa:
        env["OGS_STABLE_AUDIO_MODEL_DIR"] = str(sa)
    km = local_kimodo_checkpoint_dir()
    if km.is_dir():
        env["CHECKPOINT_DIR"] = str(km)
        env["OGS_KIMODO_MODEL"] = "Kimodo-SOMA-RP-v1.2"
    if py is not None:
        # Keep venvs/<tool>/bin first even when bin/python is an uv symlink.
        env["PATH"] = str(venv_bin_dir(py)) + os.pathsep + os.environ.get("PATH", "")
    return env


def cmd_trellis2_image_to_3d(ns: argparse.Namespace) -> int:
    py = _py("trellis2")
    script = UPSTREAM_SCRIPTS / "trellis2_image_to_3d.py"
    env = _tool_env(py)
    tex = os.environ.get("OGS_TEXTURE_MAX_PX", "1024")
    dec = os.environ.get("OGS_TRELLIS2_DECIMATION", "30000")
    env["OGS_TEXTURE_MAX_PX"] = tex
    env["OGS_TRELLIS2_DECIMATION"] = dec
    return _run(
        [
            str(py),
            str(script),
            "--image",
            ns.image,
            "--output",
            ns.output,
            "--seed",
            str(ns.seed),
            "--texture-size",
            tex,
            "--decimation",
            dec,
        ],
        cwd=src_dir("trellis2"),
        env=env,
    )


def cmd_skintokens_rig(ns: argparse.Namespace) -> int:
    py = _py("skintokens")
    demo = src_dir("skintokens") / "demo.py"
    if not demo.is_file():
        return 2
    return _run(
        [
            str(py),
            str(demo),
            "--input",
            ns.input,
            "--output",
            ns.output,
            "--use_transfer",
        ],
        cwd=src_dir("skintokens"),
        env=_tool_env(py),
    )


def cmd_kimodo_motion(ns: argparse.Namespace) -> int:
    """Kimodo SOMA motion → BVH → Blender retarget onto rigged GLB."""
    preflight = kimodo_preflight_errors()
    if preflight:
        print(json.dumps({"ok": False, "error": "kimodo_text_encoder_access", "detail": preflight}), file=sys.stderr)
        return 2
    py = _py("kimodo")
    work = Path(ns.output).parent
    stem = work / f"{Path(ns.output).stem}_kimodo"
    env = _tool_env(py)
    model = env.get("OGS_KIMODO_MODEL") or os.environ.get("OGS_KIMODO_MODEL", "Kimodo-SOMA-RP-v1.2")
    if env.get("CHECKPOINT_DIR"):
        env.setdefault("CHECKPOINT_DIR", env["CHECKPOINT_DIR"])
    rc = _run(
        [
            str(py),
            "-m",
            "kimodo.scripts.generate",
            ns.prompt,
            "--model",
            model,
            "--duration",
            str(ns.duration),
            "--output",
            str(stem),
            "--bvh",
            "--bvh_standard_tpose",
            "--seed",
            str(ns.seed),
            "--num_samples",
            "1",
        ],
        cwd=src_dir("kimodo"),
        env={**env, "TEXT_ENCODER_DEVICE": os.environ.get("TEXT_ENCODER_DEVICE", "cpu")},
    )
    if rc != 0:
        return rc
    bvh = Path(f"{stem}.bvh")
    if not bvh.is_file():
        bvh = work / f"{stem.name}_00.bvh"
    if not bvh.is_file():
        print(json.dumps({"ok": False, "error": "kimodo_bvh_missing", "stem": str(stem)}), file=sys.stderr)
        return 2
    blender = os.environ.get("BLENDER_BIN") or "blender"
    retarget = SKILL_DIR / "local_gpu" / "blender_scripts" / "retarget_bvh_to_glb.py"
    map_path = SKILL_DIR / "references" / "retarget_soma_to_humanoid.json"
    return _run(
        [
            blender,
            "-b",
            "--factory-startup",
            "-P",
            str(retarget),
            "--",
            ns.input,
            str(bvh),
            ns.output,
            str(map_path),
        ]
    )


def cmd_qwen3_tts(ns: argparse.Namespace) -> int:
    py = _py("qwen3_tts")
    script = UPSTREAM_SCRIPTS / "qwen3_tts_cli.py"
    return _run(
        [str(py), str(script), "--text", ns.text, "--output", ns.output, "--seed", str(ns.seed)],
        env=_tool_env(py),
    )


def cmd_stable_audio_sfx(ns: argparse.Namespace) -> int:
    py = _py("stable_audio_3")
    script = UPSTREAM_SCRIPTS / "stable_audio3_sfx.py"
    return _run(
        [
            str(py),
            str(script),
            "--prompt",
            ns.prompt,
            "--output",
            ns.output,
            "--seed",
            str(ns.seed),
            "--duration",
            str(ns.duration),
        ],
        cwd=src_dir("stable_audio_3"),
        env=_tool_env(py),
    )


def cmd_hunyuan_image_to_3d(ns: argparse.Namespace) -> int:
    py = _py("hunyuan3d_21")
    script = UPSTREAM_SCRIPTS / "hunyuan3d_image_to_3d.py"
    if not script.is_file():
        print(json.dumps({"ok": False, "error": "hunyuan_wrapper_missing"}), file=sys.stderr)
        return 2
    return _run(
        [str(py), str(script), "--image", ns.image, "--output", ns.output, "--seed", str(ns.seed)],
        env=_tool_env(py),
    )


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="OGS local GPU tool runner")
    p.add_argument("tool", choices=["trellis2", "hunyuan3d_21", "skintokens", "kimodo", "qwen3_tts", "stable_audio_3"])
    sub = p.add_subparsers(dest="cmd", required=True)

    t = sub.add_parser("image-to-3d")
    t.add_argument("--image", required=True)
    t.add_argument("--output", required=True)
    t.add_argument("--seed", type=int, default=0)

    rig = sub.add_parser("rig")
    rig.add_argument("--input", required=True)
    rig.add_argument("--output", required=True)

    motion = sub.add_parser("motion")
    motion.add_argument("--input", required=True)
    motion.add_argument("--output", required=True)
    motion.add_argument("--prompt", required=True)
    motion.add_argument("--seed", type=int, default=0)
    motion.add_argument("--duration", type=float, default=3.0)

    tts = sub.add_parser("tts")
    tts.add_argument("--text", required=True)
    tts.add_argument("--output", required=True)
    tts.add_argument("--seed", type=int, default=0)

    sfx = sub.add_parser("sfx")
    sfx.add_argument("--prompt", required=True)
    sfx.add_argument("--output", required=True)
    sfx.add_argument("--seed", type=int, default=0)
    sfx.add_argument("--duration", type=float, default=2.0)
    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    ns = parser.parse_args(argv if argv is not None else sys.argv[1:])
    if ns.tool == "trellis2" and ns.cmd == "image-to-3d":
        return cmd_trellis2_image_to_3d(ns)
    if ns.tool == "hunyuan3d_21" and ns.cmd == "image-to-3d":
        return cmd_hunyuan_image_to_3d(ns)
    if ns.tool == "skintokens" and ns.cmd == "rig":
        return cmd_skintokens_rig(ns)
    if ns.tool == "kimodo" and ns.cmd == "motion":
        return cmd_kimodo_motion(ns)
    if ns.tool == "qwen3_tts" and ns.cmd == "tts":
        return cmd_qwen3_tts(ns)
    if ns.tool == "stable_audio_3" and ns.cmd == "sfx":
        return cmd_stable_audio_sfx(ns)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())