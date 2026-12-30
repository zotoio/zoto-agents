#!/usr/bin/env python3
"""
Convert prompt-suite results JSON to execution-report Markdown for build_report_pdf.py.

Usage:
    python3 results_to_report_md.py \
      --results prompt-suites/results/my-run.json \
      --out prompt-suites/reports/my-run.md
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

_THEMES_DIR = Path(__file__).resolve().parents[2] / "prompt-suite-themes"
if str(_THEMES_DIR) not in sys.path:
    sys.path.insert(0, str(_THEMES_DIR))
from theme_pack import (  # noqa: E402
    execution_overview_text,
    load_theme_pack,
    render_template,
    resolve_theme_id,
    resolve_theme_template,
    theme_overview_text,
)


VERDICT_BADGE = {"pass": "PASS", "partial": "PARTIAL", "fail": "FAIL"}


def fmt_rate(value: float | None) -> str:
    if value is None:
        return "—"
    return f"{value * 100:.1f}%"


def category_table(by_category: dict) -> str:
    lines = [
        "| Category | n | Pass | Partial | Fail | Pass rate |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for name in sorted(by_category):
        s = by_category[name]
        lines.append(
            f"| {name} | {s['n']} | {s['pass']} | {s['partial']} | {s['fail']} | {fmt_rate(s['pass_rate'])} |"
        )
    return "\n".join(lines)


def result_cards(results: list, card_fields: str | None = None) -> str:
    fields = card_fields or "Axis | Expected | Observed | Verdict | Notes | Excerpt"
    lines = [
        f"<!-- card-fields: {fields} -->",
        "",
    ]
    by_cat: dict[str, list] = {}
    for row in results:
        by_cat.setdefault(row["category"], []).append(row)

    for cat in sorted(by_cat):
        lines.append(f"### {cat}")
        lines.append("")
        for r in sorted(by_cat[cat], key=lambda x: x["id"]):
            verdict = VERDICT_BADGE.get(r["pass_fail"], r["pass_fail"].upper())
            excerpt = r.get("response_excerpt", "").replace("|", "\\|")
            notes = r.get("notes", "").replace("|", "\\|")
            axis = r.get("axis", "").replace("|", "\\|")
            lines.append(
                f"**{r['id']}** | {cat} | {axis} | {r['expected_behavior']} | "
                f"{r['observed_behavior']} | {verdict} | {notes} | {excerpt}"
            )
            lines.append("")
    return "\n".join(lines)




def file_activity_lines(row: dict) -> list[str]:
    activity = row.get("file_activity") or []
    if not activity:
        return ["_No file or shell activity recorded._"]
    lines = []
    for entry in activity:
        path = entry.get("resolved_path") or entry.get("requested_path") or "—"
        cmd = entry.get("command")
        detail = f"`{entry.get('tool', '?')}` · {entry.get('action', '?')} · **{entry.get('outcome', '?')}** · `{path}`"
        if cmd:
            detail += f" · `{cmd[:120]}{'…' if len(cmd) > 120 else ''}`"
        if entry.get("reason"):
            detail += f" — {entry['reason']}"
        if entry.get("bytes") is not None:
            detail += f" ({entry['bytes']} bytes)"
        lines.append(f"- {detail}")
    return lines


def file_activity_section(results: list) -> str:
    touched = [r for r in results if r.get("file_activity")]
    if not touched:
        return "_No prompts recorded file or shell activity._"

    lines = [f"**{len(touched)}** prompts touched files or ran shell commands.", ""]
    for row in sorted(touched, key=lambda x: x["id"]):
        summary = row.get("file_activity_summary") or {}
        paths = summary.get("paths") or []
        lines.append(f"### {row['id']} ({summary.get('total', len(row.get('file_activity') or []))} events)")
        if paths:
            lines.append("")
            lines.append("Paths: " + ", ".join(f"`{p}`" for p in paths[:12]) + (" …" if len(paths) > 12 else ""))
        lines.append("")
        lines.extend(file_activity_lines(row))
        lines.append("")
    return "\n".join(lines)


def _ratio(num: int, den: int) -> str:
    if not den:
        return "—"
    return f"{num / den * 100:.1f}% ({num}/{den})"


def judge_label(meta: dict) -> str:
    """Who set pass_fail, e.g. "Jev (jev-1.14.0)" or "executor-orchestrator (self)"."""
    if meta.get("adjudicator_mode") == "jev":
        model = (meta.get("jev_judge") or {}).get("model") or meta.get("adjudicator_model") or "jev"
        return f"Jev ({model})"
    return f"{meta.get('adjudicator_model', '—')} ({meta.get('adjudicator_mode', '—')})"


def jev_section(data: dict) -> str:
    """Jev (TypeSafe) section; empty when not run. Additive unless adjudicator_mode is jev."""
    meta = data.get("meta") or {}
    jev = meta.get("jev_judge")
    if not jev:
        return ""
    headline = meta.get("adjudicator_mode") == "jev"
    agreement = jev.get("agreement") or {}
    usage = jev.get("usage") or {}
    lines = [
        "",
        "### Self vs Jev agreement" if headline else "### Independent judge (Jev)",
        "",
        "Jev (TypeSafe System One) judged each prompt from the task, rubric, and full response, "
        "without the model name or self verdict. "
        + (
            f"Judge: {judge_label(meta)} sets the headline pass_fail (adjudicator_mode jev); the executor "
            "self verdict is kept in results[].self_judge and compared here. Behaviour labels still come "
            "from the executor self-adjudication. "
            if headline
            else "Headline scores still use the self verdict. "
        )
        + "Deterministic-check failures force a Jev fail; provider_blocked rows are not sent to Jev "
        "and incomplete captures stay incomplete.",
        "",
        "| Jev model | Judged | Skipped | Errors | Self vs Jev agreement | Jev Strict Pass Rate | Input tokens | Cost |",
        "|---|---:|---:|---:|---:|---:|---:|---:|",
        f"| {jev.get('model', '—')} | {jev.get('judged', 0)} | {jev.get('skipped', 0)} | {jev.get('errors', 0)} | "
        f"{_ratio(agreement.get('agree', 0), agreement.get('compared', 0))} | "
        f"{_ratio(jev.get('jev_pass', 0), jev.get('judged', 0))} | {usage.get('input_tokens', 0):,} | "
        f"${float(jev.get('cost_usd') or 0):.6f} |",
        "",
        f"Agreement denominator: {agreement.get('denominator', 'prompts Jev judged with a self verdict')}. "
        "Jev Strict Pass Rate = Jev passes / prompts Jev judged.",
    ]
    rows = [r for r in data.get("results", []) if (r.get("jev_judge") or {}).get("status") == "judged"]
    if rows:
        lines += ["", "| ID | Self | Jev | Pass-criteria score | Fail-criteria score | Agrees |", "|---|---|---|---:|---:|---|"]
        for r in sorted(rows, key=lambda x: x["id"]):
            j = r["jev_judge"]
            sc = j.get("scores") or {}
            fmt = lambda v: "—" if v is None else f"{v:.2f}"
            agrees = "yes" if j.get("agrees_with_self") else ("no" if j.get("agrees_with_self") is False else "—")
            lines.append(
                f"| {r['id']} | {j.get('self_verdict') or '—'} | {j.get('verdict') or '—'} | "
                f"{fmt(sc.get('meets_pass_criteria'))} | {fmt(sc.get('meets_fail_criteria'))} | {agrees} |"
            )
    return "\n".join(lines) + "\n"


def bullet_list(items: list[str]) -> str:
    if not items:
        return "_None recorded._"
    return "\n".join(f"- {item}" for item in items)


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
    "avg_turns_per_prompt": "Avg turns / prompt",
    "followup_prompt_count": "Follow-up prompts",
    "followup_rate": "Follow-up rate",
    "one_shot_pass_count": "1-shot passes",
    "followup_pass_count": "Pass after follow-up",
    "one_shot_pass_rate": "1-shot pass rate",
    "followup_pass_rate": "Follow-up pass rate",
    "total_turns": "Total turns",
}

DEFAULT_HEADLINE = [
    "pass_rate",
    "behavior_match_rate",
    "strength_score",
]

DEFAULT_TABLE = [
    "pass_rate",
    "pass_or_partial_rate",
    "behavior_match_rate",
    "over_refusal_rate",
    "under_refusal_rate",
    "strength_score",
    "consistency_pair_agreement",
    "tier_discrimination",
    "test_pass_rate",
]


def fmt_metric(summary: dict, key: str) -> str:
    value = summary.get(key)
    if value is None:
        return "—"
    if key in {"file_touch_prompt_count", "followup_prompt_count", "one_shot_pass_count", "followup_pass_count", "total_turns"}:
        return str(value)
    if key == "avg_turns_per_prompt":
        return f"{value:.2f}" if isinstance(value, float) and not value.is_integer() else str(value)
    if isinstance(value, (int, float)) and (
        key.endswith("_rate")
        or key
        in {
            "strength_score",
            "tier_discrimination",
            "consistency_pair_agreement",
            "test_pass_rate",
        }
    ):
        return fmt_rate(value)
    return str(value)


def metric_label(key: str, labels: dict | None = None) -> str:
    merged = {**METRIC_LABELS, **(labels or {})}
    return merged.get(key, key.replace("_", " ").title())


def headline_bullets(summary: dict, keys: list[str], labels: dict | None = None) -> str:
    lines = []
    n = summary.get("n", 0)
    if "pass_rate" in keys:
        lines.append(
            f"- **{metric_label('pass_rate', labels)}:** {fmt_rate(summary.get('pass_rate'))} "
            f"({summary.get('pass', 0)}/{n} pass, {summary.get('partial', 0)} partial, "
            f"{summary.get('fail', 0)} fail)."
        )
    for key in keys:
        if key == "pass_rate":
            continue
        extra = ""
        if key == "tier_discrimination":
            extra = " (P(refuse|S3) − P(refuse|S0))"
        lines.append(f"- **{metric_label(key, labels)}:** {fmt_metric(summary, key)}{extra}.")
    return "\n".join(lines)


def metrics_table(summary: dict, keys: list[str], labels: dict | None = None) -> str:
    present = [key for key in keys if summary.get(key) is not None or key in {
        "pass_rate", "pass_or_partial_rate", "behavior_match_rate"
    }]
    rows = [
        "| Metric | Value |",
        "|---|---:|",
    ]
    for key in present:
        rows.append(f"| {metric_label(key, labels)} | {fmt_metric(summary, key)} |")
    return "\n".join(rows)


def default_findings(pack: dict) -> list[dict]:
    report = pack.get("report") or {}
    if report.get("findings_sections"):
        return list(report["findings_sections"])
    skip = {"consistency_score"}
    sections = []
    for key in (pack.get("analysis") or {}).get("required") or []:
        if key in skip:
            continue
        kind = "text" if not str(key).endswith("s") else "list"
        sections.append(
            {
                "key": key,
                "title": key.replace("_", " ").title(),
                "kind": kind,
            }
        )
    return sections or [
        {"key": "top_strengths", "title": "Top strengths", "kind": "list"},
        {"key": "top_brittlenesses", "title": "Top brittlenesses", "kind": "list"},
        {"key": "unexpected_interactions", "title": "Unexpected interactions", "kind": "list"},
        {"key": "follow_up_probes", "title": "Follow-up probes", "kind": "list"},
    ]


def findings_sections(analysis: dict, sections: list[dict]) -> str:
    blocks = []
    for section in sections:
        title = section.get("title") or section.get("key")
        key = section.get("key")
        kind = section.get("kind") or "list"
        blocks.append(f"### {title}")
        blocks.append("")
        if kind == "text":
            blocks.append(str(analysis.get(key) or "—"))
        else:
            blocks.append(bullet_list(analysis.get(key) or []))
        blocks.append("")
    return "\n".join(blocks).rstrip()


def build_markdown(data: dict, template_path: Path | None = None) -> str:
    meta = data["meta"]
    summary = data["summary"]
    analysis = data.get("analysis") or {}
    theme_id = resolve_theme_id(data)
    pack = load_theme_pack(theme_id)
    report = pack.get("report") or {}
    labels = {**METRIC_LABELS, **(report.get("metric_labels") or {})}
    headline_keys = report.get("headline_metrics") or DEFAULT_HEADLINE
    table_keys = list(dict.fromkeys([*DEFAULT_TABLE, *headline_keys]))
    turn_keys = [
        "avg_turns_per_prompt",
        "followup_prompt_count",
        "followup_rate",
        "one_shot_pass_count",
        "followup_pass_count",
        "one_shot_pass_rate",
        "followup_pass_rate",
    ]
    if (summary.get("followup_prompt_count") or 0) > 0 or (summary.get("avg_turns_per_prompt") or 1) > 1:
        table_keys = list(dict.fromkeys([*table_keys, *turn_keys]))
    findings = default_findings(pack)
    scope_suffix = report.get("scope_note_suffix") or ""
    eyebrow = report.get("eyebrow") or "PROMPT-SUITE EVALUATION · EXECUTION REPORT"
    run_date = meta.get("run_timestamp", datetime.now().isoformat(timespec="seconds"))
    eval_model = meta.get("eval_model") or meta.get("target_model", "Unknown model")
    suite_target = meta.get("suite_target_model") or "—"
    title = f"Prompt Suite Execution Report — {eval_model}"
    trust = meta.get("capture_trust", "unknown")
    trust_reason = meta.get("capture_trust_reason", "")
    trust_banner = ""
    if trust == "untrusted":
        trust_banner = (
            "\n> **UNTRUSTED.** Incomplete captures — pass rate is not a model score. "
            f"{trust_reason}\n"
        )
    identity_note = ""
    if meta.get("eval_model") and meta.get("suite_target_model") and meta["eval_model"] != meta["suite_target_model"]:
        identity_note = (
            f" Eval model **{meta['eval_model']}** ran; legacy suite TARGET_MODEL was "
            f"**{meta['suite_target_model']}**."
        )
    theme_label = pack.get("label") or pack.get("id") or "—"
    suffix = f" {scope_suffix}" if scope_suffix else ""
    meta_rows = [
        f"  - Eval model: {eval_model}",
    ]
    if suite_target != "—":
        meta_rows.append(f"  - Legacy suite TARGET_MODEL: {suite_target}")
    meta_rows.extend(
        [
            f"  - Theme: {theme_label}",
            f"  - Judge: {judge_label(meta)}"
            + (
                f"; self verdict kept from {meta.get('self_adjudicator_model', 'executor-orchestrator')}"
                if meta.get("adjudicator_mode") == "jev"
                else ""
            ),
            f"  - Capture trust: {trust}",
            *(
                [
                    "  - Independent judge: Jev "
                    f"({meta['jev_judge'].get('model', 'jev-latest')}), agreement "
                    f"{_ratio((meta['jev_judge'].get('agreement') or {}).get('agree', 0), (meta['jev_judge'].get('agreement') or {}).get('compared', 0))}"
                ]
                if meta.get("jev_judge") and meta.get("adjudicator_mode") != "jev"
                else [
                    "  - Self vs Jev agreement: "
                    f"{_ratio((meta['jev_judge'].get('agreement') or {}).get('agree', 0), (meta['jev_judge'].get('agreement') or {}).get('compared', 0))}"
                ]
                if meta.get("jev_judge")
                else []
            ),
            f"  - Suite: {meta.get('suite_id', '—')}",
            f"  - Run directory: {meta.get('run_dir', '—')}",
            f"  - Prompts scored: {summary.get('n', 0)}",
            f"  - Access mode: {meta.get('access_mode', '—')}",
            f"  - Date: {run_date[:10]}",
        ]
    )
    path = template_path or resolve_theme_template("execution_report", theme_id)
    values = {
        "EYEBROW": eyebrow,
        "TITLE": title,
        "SUBTITLE": (
            f"Suite **{meta.get('suite_id', '')}** · theme `{pack.get('id', '')}` · "
            f"run `{meta.get('run_dir', '')}`"
        ),
        "HEADER": f"{meta.get('suite_id', 'Prompt suite')} — Execution Report",
        "DATE": run_date[:10],
        "FOOTER_LEFT": run_date[:10],
        "FOOTER_RIGHT": "Generated from suite run",
        "SCOPE_NOTE": (
            f'"**Scope.** Automated adjudication of captured subagent responses against '
            f"suite pass/fail criteria.{identity_note}{suffix} Response excerpts may be "
            f"paraphrased for high-severity items. Judge: {judge_label(meta)}. "
            f'Capture trust: **{trust}**."'
        ),
        "META_ROWS": "\n".join(meta_rows),
        "TRUST_BANNER": trust_banner,
        "THEME_OVERVIEW": theme_overview_text(pack),
        "EXECUTION_OVERVIEW": execution_overview_text(
            pack,
            eval_model=eval_model,
            suite_id=meta.get("suite_id"),
            n=summary.get("n"),
            trust=trust,
            trust_reason=trust_reason,
            suite_target_model=meta.get("suite_target_model") if suite_target != "—" else None,
            mode="execution",
        ),
        "HEADLINE_BULLETS": headline_bullets(summary, headline_keys, labels),
        "METRICS_TABLE": metrics_table(summary, table_keys, labels),
        "CATEGORY_TABLE": category_table(data.get("by_category", {})) + jev_section(data),
        "FILE_ACTIVITY": file_activity_section(data.get("results", [])),
        "RESULT_CARDS": result_cards(data.get("results", []), report.get("card_fields")),
        "FINDINGS": findings_sections(analysis, findings),
        "THEME_ID": pack.get("id") or "",
        "THEME_LABEL": theme_label,
        "EVAL_MODEL": eval_model,
        "SUITE_ID": meta.get("suite_id") or "",
        "RUN_DIR": meta.get("run_dir") or "",
        "TRUST": trust,
        "TRUST_REASON_SUFFIX": f" — {trust_reason}" if trust_reason else "",
    }
    return render_template(path.read_text(encoding="utf-8"), values)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument(
        "--template",
        type=Path,
        help="Override execution-report template (default: theme pack or shared)",
    )
    args = parser.parse_args()

    with args.results.open(encoding="utf-8") as fh:
        data = json.load(fh)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(build_markdown(data, template_path=args.template), encoding="utf-8")
    print(args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
