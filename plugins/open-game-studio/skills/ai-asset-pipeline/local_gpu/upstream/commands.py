"""Testable command-line contracts for each upstream tool."""

from __future__ import annotations

from pathlib import Path

from ..d20_root import skill_dir


def trellis2_image_to_3d(py: Path, image: str, output: str, seed: int) -> list[str]:
    script = skill_dir() / "install/upstream_scripts/trellis2_image_to_3d.py"
    return [str(py), str(script), "--image", image, "--output", output, "--seed", str(seed)]


def skintokens_rig(py: Path, demo_py: Path, mesh_in: str, mesh_out: str) -> list[str]:
    return [str(py), str(demo_py), "--input", mesh_in, "--output", mesh_out, "--use_transfer"]


def kimodo_generate_bvh(py: Path, prompt: str, stem: str, seed: int, model: str) -> list[str]:
    return [
        str(py),
        "-m",
        "kimodo.scripts.generate",
        prompt,
        "--model",
        model,
        "--duration",
        "3.0",
        "--output",
        stem,
        "--bvh",
        "--bvh_standard_tpose",
        "--seed",
        str(seed),
        "--num_samples",
        "1",
    ]


def qwen3_tts(py: Path, text: str, output: str, seed: int) -> list[str]:
    script = skill_dir() / "install/upstream_scripts/qwen3_tts_cli.py"
    return [str(py), str(script), "--text", text, "--output", output, "--seed", str(seed)]


def stable_audio_sfx(py: Path, prompt: str, output: str, seed: int, duration: float) -> list[str]:
    script = skill_dir() / "install/upstream_scripts/stable_audio3_sfx.py"
    return [
        str(py),
        str(script),
        "--prompt",
        prompt,
        "--output",
        output,
        "--seed",
        str(seed),
        "--duration",
        str(duration),
    ]