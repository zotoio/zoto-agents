from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from ..telemetry import TelemetryLog
from ..upstream.paths import install_root as resolve_install_root


@dataclass
class StageOutput:
    ok: bool
    artifact: Path | None = None
    meta: dict[str, Any] = field(default_factory=dict)
    issues: list[str] = field(default_factory=list)
    skipped: bool = False
    skip_reason: str | None = None


@dataclass
class AdapterContext:
    project_root: Path
    work_dir: Path
    seed: int
    item: dict[str, Any]
    stage: str
    budgets: dict[str, Any]
    prefs: dict[str, Any]
    studio: dict[str, Any]
    pins: dict[str, Any]
    telemetry: TelemetryLog
    mock: bool = False
    dry_run: bool = False

    @property
    def install_root(self) -> Path:
        return resolve_install_root()

    def env_venv_python(self, venv_name: str) -> Path:
        return self.install_root / "venvs" / venv_name / "bin" / "python"


class StageAdapter(Protocol):
    name: str

    def run(self, ctx: AdapterContext, inputs: dict[str, Any]) -> StageOutput: ...


def get_adapter(stage: str) -> StageAdapter:
    from . import comfy_stages  # noqa: WPS433
    from . import gpu_cli  # noqa: WPS433
    from . import postprocess  # noqa: WPS433
    from . import reuse  # noqa: WPS433

    mapping = {
        "concept_art": comfy_stages.ConceptArtAdapter(),
        "texture_refine": comfy_stages.TextureRefineAdapter(),
        "image_to_3d": gpu_cli.ImageTo3DAdapter(),
        "rig": gpu_cli.RigAdapter(),
        "motion": gpu_cli.MotionAdapter(),
        "voice": gpu_cli.VoiceAdapter(),
        "sfx": gpu_cli.SfxAdapter(),
        "music": gpu_cli.MusicAdapter(),
        "postprocess": postprocess.PostprocessAdapter(),
    }
    if stage in mapping:
        return mapping[stage]
    return reuse.NoOpAdapter(stage)