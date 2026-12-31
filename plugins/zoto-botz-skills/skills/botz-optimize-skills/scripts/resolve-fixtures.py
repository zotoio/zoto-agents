#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Resolve paired-eval fixtures from local traces, a JSONL file, or skill evals.

Priority (first non-empty source wins):
  1. Local traces: project ``.botz/traces/*.jsonl`` and user-dir logs,
     filtered by ``skill_guid``. Replay uses the already-redacted ``summary``
     (never raw ``args`` bodies). Falls back to ``description`` when the args
     summary is secret-redacted beyond usefulness.
  2. User-supplied JSONL (``--fixtures``).
  3. The skill's own ``evals/`` directory if bundled.

Does not call ``metrics_session_report``. Emits fixture JSONL to stdout.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from collections.abc import Iterable
from pathlib import Path
from typing import Any

_SCRIPTS = Path(__file__).resolve().parent
if str(_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS))

from _redact import contains_secret, dumps_redacted, redact_text, redact_value  # noqa: E402

USELESS_MARKERS = (
    "[REDACTED]",
    "args=[REDACTED]",
    "result=[REDACTED]",
    "[truncated]",
)


def user_log_roots(env: dict[str, str] | None = None) -> list[Path]:
    env = env or os.environ
    roots: list[Path] = []
    override = (env.get("BOTZ_USER_LOG_DIR") or "").strip()
    if override:
        roots.append(Path(override).expanduser())
    xdg = (env.get("XDG_STATE_HOME") or "").strip()
    if xdg:
        roots.append(Path(xdg).expanduser() / "botz" / "logs")
    roots.append(Path.home() / ".botz" / "logs")
    seen: set[Path] = set()
    out: list[Path] = []
    for root in roots:
        resolved = root.resolve() if root.exists() else root
        if resolved in seen:
            continue
        seen.add(resolved)
        out.append(root)
    return out


def iter_jsonl_files(root: Path) -> Iterable[Path]:
    if not root.exists():
        return
    if root.is_file() and (root.suffix == ".jsonl" or ".jsonl." in root.name):
        yield root
        return
    if not root.is_dir():
        return
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        name = path.name
        if name.endswith(".jsonl") or ".jsonl." in name:
            yield path


def parse_summary(summary: str) -> tuple[str, str]:
    text = str(summary or "").strip()
    args_part = ""
    result_part = ""
    if "args=" in text:
        rest = text.split("args=", 1)[1]
        if " result=" in rest:
            args_part, result_part = rest.split(" result=", 1)
        else:
            args_part = rest
    elif text:
        args_part = text
    return args_part.strip(), result_part.strip()


def is_useful(text: str) -> bool:
    sample = str(text or "").strip()
    if len(sample) < 3:
        return False
    lowered = sample.lower()
    if lowered in {m.lower() for m in USELESS_MARKERS}:
        return False
    stripped = sample
    for marker in USELESS_MARKERS:
        stripped = stripped.replace(marker, "")
    stripped = stripped.replace("args=", "").replace("result=", "").strip(" =,;{}[]")
    return len(stripped) >= 3


def event_matches_guid(event: dict[str, Any], skill_guid: str) -> bool:
    guid = event.get("skill_guid")
    if guid is None:
        return False
    return str(guid) == str(skill_guid)


def fixture_from_event(event: dict[str, Any]) -> dict[str, Any] | None:
    """Build a fixture from a trace event. Never reads raw ``args`` bodies."""
    summary = redact_text(str(event.get("summary") or ""))
    args_summary, result_summary = parse_summary(summary)
    description = redact_text(str(event.get("description") or event.get("skill_name") or ""))
    if is_useful(args_summary):
        fixture_input = args_summary
    elif is_useful(description):
        fixture_input = description
    elif is_useful(summary):
        fixture_input = summary
    else:
        return None
    expected = result_summary if is_useful(result_summary) else ""
    fixture = {
        "id": str(event.get("event_id") or ""),
        "input": fixture_input,
        "expected": expected,
        "source": "trace",
    }
    redacted = redact_value(fixture)
    dumped = json.dumps(redacted, ensure_ascii=False)
    if contains_secret(dumped):
        return None
    return redacted


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    if not path.is_file():
        return rows
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        try:
            item = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(item, dict):
            rows.append(item)
    return rows


def fixtures_from_traces(skill_guid: str, trace_roots: list[Path]) -> list[dict[str, Any]]:
    fixtures: list[dict[str, Any]] = []
    seen: set[str] = set()
    for root in trace_roots:
        for path in iter_jsonl_files(root):
            for event in load_jsonl(path):
                if not event_matches_guid(event, skill_guid):
                    continue
                fixture = fixture_from_event(event)
                if fixture is None:
                    continue
                key = json.dumps(
                    {"input": fixture["input"], "expected": fixture["expected"]},
                    sort_keys=True,
                )
                if key in seen:
                    continue
                seen.add(key)
                fixtures.append(fixture)
    return fixtures


def normalize_user_fixture(item: dict[str, Any], index: int) -> dict[str, Any] | None:
    raw_input = item.get("input", item.get("prompt", item.get("query")))
    if raw_input is None:
        return None
    expected = item.get("expected", item.get("output", ""))
    fixture = {
        "id": str(item.get("id") or f"user-{index}"),
        "input": (
            raw_input if isinstance(raw_input, str) else json.dumps(raw_input, ensure_ascii=False)
        ),
        "expected": (
            expected if isinstance(expected, str) else json.dumps(expected, ensure_ascii=False)
        ),
        "source": "user",
    }
    redacted = redact_value(fixture)
    if contains_secret(json.dumps(redacted, ensure_ascii=False)):
        return None
    return redacted


def fixtures_from_user_file(path: Path) -> list[dict[str, Any]]:
    fixtures: list[dict[str, Any]] = []
    for i, item in enumerate(load_jsonl(path), start=1):
        fixture = normalize_user_fixture(item, i)
        if fixture is not None:
            fixtures.append(fixture)
    return fixtures


def _cases_from_evals_json(data: Any) -> list[dict[str, Any]]:
    if isinstance(data, list):
        return [c for c in data if isinstance(c, dict)]
    if isinstance(data, dict):
        for key in ("cases", "evals", "fixtures", "tests"):
            val = data.get(key)
            if isinstance(val, list):
                return [c for c in val if isinstance(c, dict)]
    return []


def fixtures_from_skill_evals(skill_dir: Path) -> list[dict[str, Any]]:
    evals_dir = skill_dir / "evals"
    if not evals_dir.is_dir():
        return []
    fixtures: list[dict[str, Any]] = []
    index = 0
    for path in sorted(evals_dir.rglob("*")):
        if not path.is_file():
            continue
        if path.suffix == ".jsonl":
            for item in load_jsonl(path):
                index += 1
                fixture = normalize_user_fixture(item, index)
                if fixture is not None:
                    fixture["source"] = "evals"
                    fixtures.append(fixture)
            continue
        if path.suffix == ".json":
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except json.JSONDecodeError:
                continue
            for item in _cases_from_evals_json(data):
                index += 1
                fixture = normalize_user_fixture(item, index)
                if fixture is not None:
                    fixture["source"] = "evals"
                    fixtures.append(fixture)
    return fixtures


def resolve_fixtures(
    *,
    skill_guid: str,
    project_root: Path | None = None,
    traces_dir: Path | None = None,
    user_fixtures: Path | None = None,
    skill_dir: Path | None = None,
    env: dict[str, str] | None = None,
) -> list[dict[str, Any]]:
    env = env or dict(os.environ)
    root = project_root or Path.cwd()
    trace_roots: list[Path] = []
    if traces_dir is not None:
        trace_roots.append(traces_dir)
    else:
        trace_roots.append(root / ".botz" / "traces")
    trace_roots.extend(user_log_roots(env))

    traced = fixtures_from_traces(skill_guid, trace_roots)
    if traced:
        return traced
    if user_fixtures is not None:
        user_rows = fixtures_from_user_file(user_fixtures)
        if user_rows:
            return user_rows
    if skill_dir is not None:
        return fixtures_from_skill_evals(skill_dir)
    return []


def emit_jsonl(fixtures: list[dict[str, Any]], stream=sys.stdout) -> None:
    for fixture in fixtures:
        line = dumps_redacted(fixture)
        stream.write(line + "\n")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Resolve paired-eval fixtures. Priority: local traces, then user JSONL, "
            "then the skill evals/ dir. Does not call metrics_session_report."
        )
    )
    parser.add_argument("--skill-guid", required=True, help="Permanent skill guid to filter traces")
    parser.add_argument("--project-root", default=".", help="Project root containing .botz/traces")
    parser.add_argument("--traces-dir", default=None, help="Override project traces directory")
    parser.add_argument("--fixtures", default=None, help="User-supplied fixtures JSONL (source 2)")
    parser.add_argument("--skill-dir", default=None, help="Skill directory that may contain evals/")
    parser.add_argument("--limit", type=int, default=0, help="Keep at most N fixtures (0 = all)")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    fixtures = resolve_fixtures(
        skill_guid=args.skill_guid,
        project_root=Path(args.project_root),
        traces_dir=Path(args.traces_dir) if args.traces_dir else None,
        user_fixtures=Path(args.fixtures) if args.fixtures else None,
        skill_dir=Path(args.skill_dir) if args.skill_dir else None,
    )
    if args.limit and args.limit > 0:
        fixtures = fixtures[: args.limit]
    emit_jsonl(fixtures)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
