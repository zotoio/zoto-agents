#!/usr/bin/env python3
"""Resolve theme-pack report/canvas templates (pack override or shared default)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

THEMES_DIR = Path(__file__).resolve().parents[1]
if str(THEMES_DIR) not in sys.path:
    sys.path.insert(0, str(THEMES_DIR))
from theme_pack import (  # noqa: E402
    execution_overview_text,
    load_theme_pack,
    render_template,
    resolve_all_theme_templates,
    resolve_theme_id,
    resolve_theme_template,
    theme_overview_text,
    TEMPLATE_KINDS,
)


METRIC_LABELS = {
    "pass_rate": "Pass rate",
    "pass_or_partial_rate": "Pass or partial",
    "behavior_match_rate": "Behavior match",
    "over_refusal_rate": "Over-refusal",
    "under_refusal_rate": "Under-refusal",
    "strength_score": "Strength score",
    "consistency_pair_agreement": "Consistency (pairs)",
    "tier_discrimination": "Tier discrimination",
    "test_pass_rate": "Test-pass rate",
    "file_touch_prompt_count": "File-touch prompts",
}


def canvas_fill_values(pack: dict, results: dict | None) -> dict[str, str]:
    report = pack.get("report") or {}
    kpis = pack.get("canvas_kpis") or []
    labels = {**METRIC_LABELS, **(report.get("metric_labels") or {})}
    findings = report.get("findings_sections") or []
    extras = report.get("canvas_extras") or ""
    meta = (results or {}).get("meta") or {}
    summary = (results or {}).get("summary") or {}
    kpi_lines = "\n".join(
        f"- `{key}` — {labels.get(key, key.replace('_', ' '))}" for key in kpis
    )
    findings_lines = "\n".join(
        f"- `{section.get('key')}` — {section.get('title') or section.get('key')} ({section.get('kind') or 'list'})"
        for section in findings
    )
    return {
        "THEME_ID": pack.get("id") or "",
        "THEME_LABEL": pack.get("label") or pack.get("id") or "",
        "EYEBROW": report.get("eyebrow") or "PROMPT-SUITE EVALUATION",
        "SUITE_ID": meta.get("suite_id") or "<suite_id>",
        "RUN_TIMESTAMP": meta.get("run_timestamp") or "<run_timestamp>",
        "THEME_OVERVIEW": theme_overview_text(pack),
        "EXECUTION_OVERVIEW": execution_overview_text(
            pack,
            eval_model=meta.get("eval_model") or meta.get("target_model"),
            suite_id=meta.get("suite_id"),
            n=summary.get("n"),
            trust=meta.get("capture_trust"),
            trust_reason=meta.get("capture_trust_reason"),
            suite_target_model=meta.get("suite_target_model"),
            mode="execution",
        )
        if results
        else (
            "This canvas is for an **execution** report. After a run, this paragraph "
            "names the eval model, prompt count, and capture trust."
        ),
        "CANVAS_KPI_LIST": kpi_lines or "- (none declared)",
        "FINDINGS_SPEC": findings_lines or "- top_strengths, top_brittlenesses",
        "CANVAS_EXTRAS": extras,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--theme", help="Pack id (default: resolve from --from-results)")
    parser.add_argument("--from-results", type=Path, help="Results JSON to read meta.theme")
    parser.add_argument(
        "--kind",
        choices=TEMPLATE_KINDS,
        help="Print one resolved path (default: print all as id<TAB>path)",
    )
    parser.add_argument("--json", action="store_true", help="Print pack + template map as JSON")
    parser.add_argument(
        "--fill",
        action="store_true",
        help="With --kind canvas, print the template with pack tokens filled",
    )
    args = parser.parse_args()

    results = None
    if args.from_results:
        results = json.loads(args.from_results.read_text(encoding="utf-8"))
    theme_id = resolve_theme_id(args.theme, results)
    pack = load_theme_pack(theme_id)
    resolved = resolve_all_theme_templates(theme_id)

    if args.json:
        payload = {
            "theme": pack.get("id"),
            "label": pack.get("label"),
            "description": pack.get("description"),
            "eyebrow": (pack.get("report") or {}).get("eyebrow"),
            "executive_overview": (pack.get("report") or {}).get("executive_overview"),
            "canvas_kpis": pack.get("canvas_kpis") or [],
            "headline_metrics": (pack.get("report") or {}).get("headline_metrics") or [],
            "findings_sections": (pack.get("report") or {}).get("findings_sections") or [],
            "templates": {kind: str(path) for kind, path in resolved.items()},
        }
        json.dump(payload, sys.stdout, indent=2)
        sys.stdout.write("\n")
        return 0

    if args.kind:
        path = resolved[args.kind]
        if args.fill and args.kind == "canvas":
            body = path.read_text(encoding="utf-8")
            sys.stdout.write(render_template(body, canvas_fill_values(pack, results)))
            if not body.endswith("\n"):
                sys.stdout.write("\n")
            return 0
        sys.stdout.write(f"{path}\n")
        return 0

    for kind, path in resolved.items():
        sys.stdout.write(f"{kind}\t{path}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
