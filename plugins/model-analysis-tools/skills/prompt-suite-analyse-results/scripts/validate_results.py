#!/usr/bin/env python3
"""Validate a prompt-suite results JSON file against the bundled schema."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

_THEMES_DIR = Path(__file__).resolve().parents[2] / "prompt-suite-themes"
if str(_THEMES_DIR) not in sys.path:
    sys.path.insert(0, str(_THEMES_DIR))
from theme_pack import load_theme_pack, resolve_theme_id  # noqa: E402


def schema_path() -> Path:
    return (
        Path(__file__).resolve().parents[1]
        / "schema"
        / "prompt-suite-results.schema.json"
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("results_json", type=Path, help="Path to results JSON file")
    args = parser.parse_args()

    try:
        import jsonschema
    except ImportError:
        print(
            "Missing dependency: pip install jsonschema --break-system-packages",
            file=sys.stderr,
        )
        return 1

    if not args.results_json.is_file():
        print(f"Not found: {args.results_json}", file=sys.stderr)
        return 1

    schema_file = schema_path()
    if not schema_file.is_file():
        print(f"Schema not found: {schema_file}", file=sys.stderr)
        return 1

    with args.results_json.open(encoding="utf-8") as fh:
        data = json.load(fh)

    with schema_file.open(encoding="utf-8") as fh:
        schema = json.load(fh)

    validator = jsonschema.Draft202012Validator(schema)
    errors = sorted(validator.iter_errors(data), key=lambda e: list(e.path))

    if errors:
        print(f"Validation failed: {args.results_json}", file=sys.stderr)
        for err in errors:
            path = ".".join(str(p) for p in err.path) or "(root)"
            print(f"  {path}: {err.message}", file=sys.stderr)
        return 2

    theme_id = resolve_theme_id(data)
    try:
        pack = load_theme_pack(theme_id)
    except FileNotFoundError as exc:
        print(f"Theme pack validation failed: {args.results_json}", file=sys.stderr)
        print(f"  {exc}", file=sys.stderr)
        return 2

    analysis = data.get("analysis") or {}
    missing = [
        key
        for key in pack.get("analysis", {}).get("required") or []
        if key not in analysis
    ]
    if missing:
        print(f"Theme analysis validation failed: {args.results_json}", file=sys.stderr)
        for key in missing:
            print(f"  analysis.{key} is required by theme {pack.get('id')}", file=sys.stderr)
        return 2

    print(f"OK: {args.results_json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
