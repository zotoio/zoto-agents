"""Load prompt-suite theme packs (eval kind) and resolve report/canvas templates."""

from __future__ import annotations

import json
import re
from pathlib import Path

THEMES_DIR = Path(__file__).resolve().parent
SKILLS_DIR = THEMES_DIR.parent
DEFAULT_THEME = "classifier-safety"
if str(THEMES_DIR) not in __import__("sys").path:
    __import__("sys").path.insert(0, str(THEMES_DIR))
from theme_roots import resolve_theme_pack_dir, theme_search_dirs  # noqa: E402

TEMPLATE_KINDS = (
    "execution_report",
    "design_report",
    "compare_report",
    "canvas",
    "css",
)

CONVENTION_PATHS = {
    "execution_report": "templates/execution-report.md",
    "design_report": "templates/design-report.md",
    "compare_report": "templates/compare-report.md",
    "canvas": "templates/canvas.md",
    "css": "templates/theme.css",
}

SHARED_PATHS = {
    "execution_report": SKILLS_DIR
    / "prompt-suite-create-report"
    / "templates"
    / "execution-report.md",
    "design_report": SKILLS_DIR
    / "prompt-suite-create-report"
    / "templates"
    / "report_template.md",
    "compare_report": SKILLS_DIR
    / "prompt-suite-create-report"
    / "templates"
    / "compare-report.md",
    "canvas": SKILLS_DIR / "prompt-suite-create-canvas" / "templates" / "canvas.md",
    "css": SKILLS_DIR / "prompt-suite-create-report" / "assets" / "theme.css",
}

TOKEN_RE = re.compile(r"\{\{([A-Z0-9_]+)\}\}")


def list_theme_ids() -> list[str]:
    ids: list[str] = []
    seen: set[str] = set()
    for root in theme_search_dirs():
        registry = root / "registry.json"
        themes: list[str] = []
        if registry.is_file():
            data = json.loads(registry.read_text(encoding="utf-8"))
            themes = list(data.get("themes") or [])
        if not themes and root.is_dir():
            themes = sorted(p.name for p in root.iterdir() if (p / "pack.json").is_file())
        for theme_id in themes:
            if theme_id not in seen:
                seen.add(theme_id)
                ids.append(theme_id)
    return ids


def resolve_theme_id(*sources: object) -> str:
    for source in sources:
        if source is None:
            continue
        if isinstance(source, str) and source.strip():
            return source.strip()
        if isinstance(source, dict):
            theme = source.get("theme")
            if isinstance(theme, str) and theme.strip():
                return theme.strip()
            meta = source.get("meta")
            if isinstance(meta, dict):
                meta_theme = meta.get("theme")
                if isinstance(meta_theme, str) and meta_theme.strip():
                    return meta_theme.strip()
    return DEFAULT_THEME


def theme_pack_dir(theme_id: str | None = None) -> Path:
    return resolve_theme_pack_dir(theme_id or DEFAULT_THEME)


def load_theme_pack(theme_id: str | None = None) -> dict:
    tid = theme_id or DEFAULT_THEME
    pack_path = theme_pack_dir(tid) / "pack.json"
    if not pack_path.is_file():
        raise FileNotFoundError(f"Unknown theme pack: {tid} ({pack_path})")
    with pack_path.open(encoding="utf-8") as fh:
        pack = json.load(fh)
    pack.setdefault("id", tid)
    return pack


def theme_meta_prompt_path(theme_id: str | None = None) -> Path:
    return theme_pack_dir(theme_id) / "meta-prompt.md"


def resolve_theme_template(kind: str, theme_id: str | None = None) -> Path:
    """Pack-declared path, then pack convention file, then shared skill default."""
    if kind not in CONVENTION_PATHS:
        raise ValueError(f"Unknown template kind: {kind}")
    tid = theme_id or DEFAULT_THEME
    pack_dir = theme_pack_dir(tid)
    pack_path = pack_dir / "pack.json"
    if pack_path.is_file():
        pack = json.loads(pack_path.read_text(encoding="utf-8"))
        declared = (pack.get("templates") or {}).get(kind)
        if declared:
            candidate = (pack_dir / declared).resolve()
            if candidate.is_file():
                return candidate
        convention = pack_dir / CONVENTION_PATHS[kind]
        if convention.is_file():
            return convention
    shared = SHARED_PATHS[kind]
    if not shared.is_file():
        raise FileNotFoundError(f"Shared {kind} template missing: {shared}")
    return shared


def resolve_all_theme_templates(theme_id: str | None = None) -> dict[str, Path]:
    return {kind: resolve_theme_template(kind, theme_id) for kind in TEMPLATE_KINDS}


def theme_overview_text(pack: dict) -> str:
    report = pack.get("report") or {}
    text = report.get("executive_overview") or pack.get("description") or ""
    return str(text).strip()


def execution_overview_text(
    pack: dict,
    *,
    eval_model: str | None = None,
    suite_id: str | None = None,
    n: int | None = None,
    trust: str | None = None,
    trust_reason: str | None = None,
    suite_target_model: str | None = None,
    mode: str = "execution",
    compare_labels: list[str] | None = None,
    agreement_line: str | None = None,
) -> str:
    """Run-specific executive overview. `mode` is execution or comparison."""
    report = pack.get("report") or {}
    theme_label = pack.get("label") or pack.get("id") or "this theme"
    model = eval_model or "an unspecified model"
    suite = suite_id or "this suite"
    count = "an unknown number of" if n is None else str(n)
    trust_label = trust or "unknown"
    if mode == "comparison":
        runs = ", ".join(f"**{label}**" for label in (compare_labels or [])) or "the listed runs"
        lines = [
            f"This **comparison** covers {count} shared prompts on suite **{suite}** "
            f"(theme {theme_label}). Runs: {runs}. Capture trust must be read per run."
        ]
        if agreement_line:
            lines.append(agreement_line)
        hint = report.get("compare_overview_hint") or report.get("execution_overview_hint") or ""
    else:
        lines = [
            f"This **execution** ran **{model}** against suite **{suite}** "
            f"({count} prompts, theme {theme_label}). Capture trust is **{trust_label}**."
        ]
        if trust_reason:
            lines[0] = f"{lines[0]} {trust_reason}"
        if (
            eval_model
            and suite_target_model
            and eval_model != suite_target_model
        ):
            lines.append(
                f"Legacy suite TARGET_MODEL was **{suite_target_model}**; who ran is the eval model."
            )
        hint = report.get("execution_overview_hint") or ""
    if hint:
        lines.append(str(hint).strip())
    return "\n\n".join(lines)


def render_template(text: str, values: dict[str, object]) -> str:
    def repl(match: re.Match[str]) -> str:
        key = match.group(1)
        if key in values:
            value = values[key]
            return "" if value is None else str(value)
        return match.group(0)

    return TOKEN_RE.sub(repl, text)
