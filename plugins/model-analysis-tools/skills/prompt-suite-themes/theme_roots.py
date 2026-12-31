"""Resolve toolkit vs consumer-workspace theme pack directories."""

from __future__ import annotations

import os
from pathlib import Path

TOOLKIT_THEMES_DIR = Path(__file__).resolve().parent


def toolkit_themes_dir() -> Path:
    return TOOLKIT_THEMES_DIR


def toolkit_root() -> Path:
    skills = TOOLKIT_THEMES_DIR.parent
    if skills.name == "skills" and skills.parent.name in {".cursor", ".agents"}:
        return skills.parent.parent
    return skills.parent


def workspace_root() -> Path:
    hinted = os.environ.get("MODEL_ANALYSIS_WORKSPACE")
    if hinted:
        return Path(hinted).resolve()
    cwd = Path.cwd().resolve()
    if (cwd / "prompt-suites").is_dir():
        return cwd
    toolkit = toolkit_root()
    project = os.environ.get("CURSOR_PROJECT_DIR")
    if project:
        project_path = Path(project).resolve()
        if project_path.is_dir() and cwd == toolkit.resolve():
            return project_path
        if (project_path / "prompt-suites").is_dir():
            return project_path
    return cwd


def workspace_themes_dir(workspace: Path | None = None) -> Path:
    root = workspace or workspace_root()
    source = root / ".cursor" / "skills" / "prompt-suite-themes"
    if source.is_dir():
        return source
    return root / "prompt-suites" / "themes"


def writable_themes_dir() -> Path:
    workspace = workspace_root()
    if workspace == toolkit_root().resolve():
        return TOOLKIT_THEMES_DIR
    return workspace_themes_dir(workspace)


def theme_search_dirs() -> list[Path]:
    dirs: list[Path] = []
    workspace_themes = workspace_themes_dir()
    if workspace_themes.is_dir():
        dirs.append(workspace_themes)
    if TOOLKIT_THEMES_DIR not in dirs:
        dirs.append(TOOLKIT_THEMES_DIR)
    return dirs


def resolve_theme_pack_dir(theme_id: str) -> Path:
    for root in theme_search_dirs():
        candidate = root / theme_id
        if (candidate / "pack.json").is_file():
            return candidate
    return TOOLKIT_THEMES_DIR / theme_id
