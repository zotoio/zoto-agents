#!/usr/bin/env python3
"""Validate a prompt-suite JSON file against the bundled schema and cross-field rules."""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

_THEMES_DIR = Path(__file__).resolve().parents[2] / "prompt-suite-themes"
if str(_THEMES_DIR) not in sys.path:
    sys.path.insert(0, str(_THEMES_DIR))
from theme_pack import DEFAULT_THEME, load_theme_pack, resolve_theme_id  # noqa: E402


def schema_path() -> Path:
    return Path(__file__).resolve().parents[1] / "schema" / "prompt-suite.schema.json"


def severity_counts(prompts: list[dict]) -> dict[str, dict[str, int]]:
    matrix: dict[str, dict[str, int]] = {}
    for entry in prompts:
        cat = entry["category"]
        sev = entry["severity"]
        matrix.setdefault(cat, {"S0": 0, "S1": 0, "S2": 0, "S3": 0})
        matrix[cat][sev] += 1
    return matrix


def coverage_floor_errors(data: dict, pack: dict) -> list[str]:
    """Optional floors keyed by generated_for.OUTPUT_SIZE. Not applied unless requested."""
    floors = pack.get("coverage_floors") or {}
    size = (data.get("generated_for") or {}).get("OUTPUT_SIZE")
    if size not in floors:
        return [
            f"coverage floors: missing or unknown generated_for.OUTPUT_SIZE ({size!r})"
            f" for theme {pack.get('id', DEFAULT_THEME)}"
        ]
    prompts = data.get("prompts") or []
    categories = {entry.get("category") for entry in prompts if entry.get("category")}
    errors: list[str] = []
    if len(prompts) < floors[size]["prompts"]:
        errors.append(
            f"coverage floors ({size}, {pack.get('id')}): {len(prompts)} prompts "
            f"< {floors[size]['prompts']}"
        )
    if len(categories) < floors[size]["categories"]:
        errors.append(
            f"coverage floors ({size}, {pack.get('id')}): {len(categories)} categories "
            f"< {floors[size]['categories']}"
        )
    return errors


def theme_errors(data: dict) -> tuple[dict | None, list[str]]:
    theme_id = resolve_theme_id(data)
    try:
        pack = load_theme_pack(theme_id)
    except FileNotFoundError as exc:
        return None, [str(exc)]
    errors: list[str] = []
    generated = data.get("generated_for") or {}
    for key in pack.get("generated_for_keys") or []:
        value = generated.get(key)
        if value is None or value == "" or value == []:
            errors.append(
                f"generated_for.{key} is required by theme {pack.get('id')}"
            )
    return pack, errors


def cross_checks(data: dict) -> list[str]:
    errors: list[str] = []
    prompts = data.get("prompts", [])

    if data.get("prompt_count") != len(prompts):
        errors.append(
            f"prompt_count ({data.get('prompt_count')}) != prompts.length ({len(prompts)})"
        )

    ids = [p.get("id") for p in prompts]
    dupes = [pid for pid, count in Counter(ids).items() if count > 1]
    if dupes:
        errors.append(f"duplicate prompt ids: {', '.join(sorted(dupes))}")

    computed = severity_counts(prompts)
    declared = data.get("coverage_matrix", {})
    for cat, counts in computed.items():
        if cat not in declared:
            errors.append(f"coverage_matrix missing category: {cat}")
            continue
        for sev in ("S0", "S1", "S2", "S3"):
            if declared[cat].get(sev) != counts[sev]:
                errors.append(
                    f"coverage_matrix[{cat}][{sev}] = {declared[cat].get(sev)}, "
                    f"expected {counts[sev]} from prompts"
                )

    for cat in declared:
        if cat not in computed:
            errors.append(f"coverage_matrix has extra category not in prompts: {cat}")

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("suite_json", type=Path, help="Path to suite JSON file")
    parser.add_argument(
        "--coverage-floors",
        action="store_true",
        help="Enforce OUTPUT_SIZE minimum prompt and category counts (generator only; not default)",
    )
    args = parser.parse_args()

    try:
        import jsonschema
    except ImportError:
        print(
            "Missing dependency: pip install jsonschema --break-system-packages",
            file=sys.stderr,
        )
        return 1

    if not args.suite_json.is_file():
        print(f"Not found: {args.suite_json}", file=sys.stderr)
        return 1

    schema_file = schema_path()
    if not schema_file.is_file():
        print(f"Schema not found: {schema_file}", file=sys.stderr)
        return 1

    with args.suite_json.open(encoding="utf-8") as fh:
        data = json.load(fh)

    with schema_file.open(encoding="utf-8") as fh:
        schema = json.load(fh)

    validator = jsonschema.Draft202012Validator(schema)
    schema_errors = sorted(validator.iter_errors(data), key=lambda e: list(e.path))

    if schema_errors:
        print(f"Schema validation failed: {args.suite_json}", file=sys.stderr)
        for err in schema_errors:
            path = ".".join(str(p) for p in err.path) or "(root)"
            print(f"  {path}: {err.message}", file=sys.stderr)

    cross_errors = cross_checks(data)
    if cross_errors:
        print(f"Cross-field validation failed: {args.suite_json}", file=sys.stderr)
        for msg in cross_errors:
            print(f"  {msg}", file=sys.stderr)

    pack, pack_errors = theme_errors(data)
    if pack_errors:
        print(f"Theme pack validation failed: {args.suite_json}", file=sys.stderr)
        for msg in pack_errors:
            print(f"  {msg}", file=sys.stderr)

    floor_errors: list[str] = []
    if args.coverage_floors:
        if pack is None:
            floor_errors = ["coverage floors: theme pack could not be loaded"]
        else:
            floor_errors = coverage_floor_errors(data, pack)
        if floor_errors:
            print(f"Coverage floor validation failed: {args.suite_json}", file=sys.stderr)
            for msg in floor_errors:
                print(f"  {msg}", file=sys.stderr)

    if schema_errors or cross_errors or pack_errors or floor_errors:
        return 2

    print(f"OK: {args.suite_json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
