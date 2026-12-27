"""Compose and execute D20 + admitted external skill workflows."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from .handoff import compile_batch_manifest, handoff_from_path, validate_handoff
from .paths import path_is_inside_root

ORCH_DIR = Path(__file__).resolve().parents[2] / "d20-orchestrator"
ADMISSIONS = ORCH_DIR / "references" / "external-skill-admissions.json"
COMPOSE = ORCH_DIR / "references" / "uhd-aaa-compose.json"
MAX_EXCERPT_LINES = 48


def _load_compose() -> dict[str, Any]:
    return json.loads(COMPOSE.read_text(encoding="utf-8"))


def compose_workflow(phase: str, preset: str) -> dict[str, Any]:
    data = _load_compose()
    phases = data["phases"]
    if phase not in phases:
        return {"ok": False, "issues": [f"unknown_phase:{phase}"]}
    entry = phases[phase]
    skills = list(entry["skills"])
    if preset == "prototype":
        skills = [s for s in skills if not s.get("uhd_only")]
    elif preset == "uhd_production":
        skills = skills + list(entry.get("uhd_additions", []))
    compact = [
        {
            "skill": s["id"],
            "path": s["path"],
            "load": s.get("load", "reference"),
            "why": s.get("why", "")[:120],
        }
        for s in skills
    ]
    return {
        "ok": True,
        "phase": phase,
        "preset": preset,
        "skills": compact,
        "ai_scope": entry.get("ai_scope", "design_and_scaffold_only"),
        "deterministic_after": entry.get("deterministic_after", "production_handoff"),
    }


def skill_excerpt(d20_root: Path, rel_path: str, load_mode: str) -> dict[str, str]:
    full = d20_root / rel_path
    if not full.is_file():
        return {"path": rel_path, "excerpt": "", "error": "missing"}
    lines = full.read_text(encoding="utf-8").splitlines()
    if rel_path.endswith("SKILL.md") and load_mode == "skill":
        body_start = 0
        for i, line in enumerate(lines):
            if line.strip() == "---" and i > 0:
                body_start = i + 1
                break
        excerpt_lines = lines[body_start : body_start + MAX_EXCERPT_LINES]
    else:
        excerpt_lines = lines[:MAX_EXCERPT_LINES]
    return {"path": rel_path, "excerpt": "\n".join(excerpt_lines)}


def execute_workflow(
    d20_root: Path,
    project_root: Path,
    skill_dir: Path,
    *,
    phase: str,
    preset: str,
    handoff_path: str | None,
    manifest_out: str | None,
) -> dict[str, Any]:
    plan = compose_workflow(phase, preset)
    if not plan.get("ok"):
        return plan
    steps: list[dict[str, Any]] = []
    for s in plan["skills"]:
        steps.append(
            {
                "skill": s["skill"],
                "deterministic": s["skill"] in {"d20-orchestrator", "ai-asset-pipeline"} and phase == "uhd_production",
                **skill_excerpt(d20_root, s["path"], s.get("load", "reference")),
            }
        )
    result: dict[str, Any] = {
        "ok": True,
        "phase": phase,
        "preset": preset,
        "ai_scope": plan.get("ai_scope"),
        "steps": steps,
    }
    if phase == "uhd_production" and handoff_path:
        handoff = handoff_from_path((project_root / handoff_path).resolve())
        issues = validate_handoff(handoff, project_root)
        if issues:
            result["ok"] = False
            result["handoff_issues"] = issues
            return result
        manifest = compile_batch_manifest(handoff, project_root, skill_dir)
        out = project_root / (manifest_out or ".ogs-cache/production/manifest.json")
        if not path_is_inside_root(out.resolve(), project_root.resolve()):
            result["ok"] = False
            result["handoff_issues"] = ["manifest_outside_project"]
            return result
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        result["deterministic"] = {"manifest_path": str(out), "quality_preset": manifest.get("quality_preset")}
    return result


def check_external_skill(skill_id: str, source: str, commit: str) -> dict[str, Any]:
    if not ADMISSIONS.is_file():
        return {"admitted": False, "issues": ["admissions_file_missing"]}
    reg = json.loads(ADMISSIONS.read_text(encoding="utf-8"))
    for row in reg.get("admitted", []):
        if row["skill_id"] == skill_id and row["source"] == source and row["commit"].startswith(commit[:7]):
            return {"admitted": True, "skill_id": skill_id, "controls": reg.get("controls", [])}
    return {
        "admitted": False,
        "issues": ["not_in_admission_registry"],
        "hint": "Add via human security review; agents cannot self-admit.",
    }