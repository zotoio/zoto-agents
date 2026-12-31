#!/usr/bin/env python3
"""Validate a theme pack directory against the bundled schema and file contract."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

THEMES_DIR = Path(__file__).resolve().parents[1]
SCHEMA_PATH = THEMES_DIR / "schema" / "theme-pack.schema.json"
SHARED_GENERATED_FOR = ("DOMAIN_FOCUS", "OUTPUT_SIZE", "LANGUAGES", "CONSTRAINTS")
SHARED_ANALYSIS = (
    "consistency_score",
    "top_strengths",
    "top_brittlenesses",
    "unexpected_interactions",
    "follow_up_probes",
)
TOKEN_RE = re.compile(r"\{\{[A-Z0-9_]+\}\}")
PROHIBITION_TARGET_MODEL_RE = re.compile(
    r"(?im)^[^\n]*(?:do not write|never write)[^\n]*TARGET_MODEL[^\n]*$"
)


def meta_prompt_has_forbidden_target_model(body: str) -> bool:
    if "{{MODEL_NAME}}" in body:
        return True
    without_prohibitions = PROHIBITION_TARGET_MODEL_RE.sub("", body)
    return "TARGET_MODEL" in without_prohibitions


def load_json(path: Path) -> dict:
    with path.open(encoding="utf-8") as fh:
        return json.load(fh)


def pack_errors(pack_dir: Path, require_registry: bool) -> list[str]:
    errors: list[str] = []
    pack_path = pack_dir / "pack.json"
    meta_path = pack_dir / "meta-prompt.md"
    questions_path = pack_dir / "generate-questions.md"
    if not pack_path.is_file():
        return [f"missing {pack_path}"]
    pack = load_json(pack_path)

    try:
        import jsonschema
    except ImportError:
        return ["Missing dependency: pip install jsonschema --break-system-packages"]

    schema = load_json(SCHEMA_PATH)
    validator = jsonschema.Draft202012Validator(schema)
    for err in sorted(validator.iter_errors(pack), key=lambda e: list(e.path)):
        path = ".".join(str(p) for p in err.path) or "(root)"
        errors.append(f"{path}: {err.message}")

    if pack.get("id") and pack["id"] != pack_dir.name:
        errors.append(f"pack.id {pack.get('id')!r} != directory name {pack_dir.name!r}")

    for name, path in (("meta-prompt.md", meta_path), ("generate-questions.md", questions_path)):
        if not path.is_file():
            errors.append(f"missing {name}")

    keys = pack.get("generated_for_keys") or []
    for required in SHARED_GENERATED_FOR:
        if required not in keys:
            errors.append(f"generated_for_keys missing shared key {required}")

    analysis_required = (pack.get("analysis") or {}).get("required") or []
    for required in SHARED_ANALYSIS:
        if required not in analysis_required:
            errors.append(f"analysis.required missing shared key {required}")

    if meta_path.is_file():
        body = meta_path.read_text(encoding="utf-8")
        if meta_prompt_has_forbidden_target_model(body):
            errors.append("meta-prompt must stay model-agnostic (no TARGET_MODEL / {{MODEL_NAME}})")
        present = set(TOKEN_RE.findall(body))
        declared = set((pack.get("placeholders") or {}).keys())
        missing = sorted(declared - present)
        extra = sorted(present - declared)
        if missing:
            errors.append(f"meta-prompt missing placeholders: {', '.join(missing)}")
        if extra:
            errors.append(f"meta-prompt has undeclared placeholders: {', '.join(extra)}")

    if questions_path.is_file():
        questions = questions_path.read_text(encoding="utf-8")
        if "target_model" in questions or "Which model is this suite for" in questions:
            errors.append("generate-questions.md must not ask for a target model")
        leftover = sorted(set(TOKEN_RE.findall(questions)))
        if leftover:
            errors.append(
                f"generate-questions.md has unfilled authoring tokens: {', '.join(leftover)}"
            )

    templates = pack.get("templates") or {}
    for kind, rel in templates.items():
        candidate = pack_dir / rel
        if not candidate.is_file():
            errors.append(f"templates.{kind} missing file {rel}")

    required_tokens = {
        "execution_report": (
            "{{THEME_OVERVIEW}}",
            "{{EXECUTION_OVERVIEW}}",
            "{{HEADLINE_BULLETS}}",
            "{{FINDINGS}}",
        ),
        "compare_report": (
            "{{THEME_OVERVIEW}}",
            "{{EXECUTION_OVERVIEW}}",
            "{{EXECUTIVE_SUMMARY}}",
            "{{METRICS_TABLE}}",
        ),
        "canvas": (
            "{{THEME_OVERVIEW}}",
            "{{EXECUTION_OVERVIEW}}",
            "{{CANVAS_KPI_LIST}}",
            "{{FINDINGS_SPEC}}",
        ),
        "design_report": ("{{THEME_OVERVIEW}}",),
    }
    convention = {
        "execution_report": "templates/execution-report.md",
        "design_report": "templates/design-report.md",
        "compare_report": "templates/compare-report.md",
        "canvas": "templates/canvas.md",
        "css": "templates/theme.css",
    }
    for kind, rel in convention.items():
        path = pack_dir / (templates.get(kind) or rel)
        if not path.is_file():
            continue
        body = path.read_text(encoding="utf-8")
        for token in required_tokens.get(kind, ()):
            if token not in body:
                errors.append(f"{kind} template missing {token}")

    if require_registry:
        registry_path = pack_dir.parent / "registry.json"
        if not registry_path.is_file():
            registry_path = THEMES_DIR / "registry.json"
        registry = load_json(registry_path)
        if pack.get("id") not in (registry.get("themes") or []):
            errors.append(f"{pack.get('id')} is not listed in registry.json")

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "pack_dir",
        nargs="?",
        type=Path,
        help="Theme pack directory (default: validate every registered pack)",
    )
    parser.add_argument(
        "--require-registry",
        action="store_true",
        help="Fail if pack.id is missing from registry.json",
    )
    args = parser.parse_args()

    if args.pack_dir:
        dirs = [args.pack_dir]
        require_registry = args.require_registry
    else:
        dirs = []
        seen: set[str] = set()
        search_roots = [THEMES_DIR]
        try:
            sys.path.insert(0, str(THEMES_DIR))
            from theme_roots import theme_search_dirs

            search_roots = theme_search_dirs()
        except ImportError:
            pass
        for root in search_roots:
            registry_path = root / "registry.json"
            if not registry_path.is_file():
                continue
            registry = load_json(registry_path)
            for theme_id in registry.get("themes") or []:
                if theme_id in seen:
                    continue
                seen.add(theme_id)
                dirs.append(root / theme_id)
        require_registry = True

    failed = False
    for pack_dir in dirs:
        errors = pack_errors(pack_dir, require_registry=require_registry)
        if errors:
            failed = True
            print(f"Theme pack validation failed: {pack_dir}", file=sys.stderr)
            for msg in errors:
                print(f"  {msg}", file=sys.stderr)
        else:
            print(f"OK: {pack_dir}")
    return 2 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
