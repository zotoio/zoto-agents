"""Install runtime dependencies for editable ``--no-deps`` tools without undoing security pins."""

from __future__ import annotations

import re
import tomllib
from pathlib import Path
from typing import Any, Iterable

_REQ_NAME = re.compile(r"^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:==|>=|<=|~=|!=|@|\[)")


def _norm(name: str) -> str:
    return name.lower().replace("_", "-")


def dependency_name(spec: str) -> str:
    spec = spec.strip()
    if not spec:
        return ""
    m = _REQ_NAME.match(spec)
    if m:
        return _norm(m.group(1))
    if re.match(r"^[A-Za-z0-9][A-Za-z0-9._-]*$", spec):
        return _norm(spec)
    return ""


def read_pyproject_project(src: Path) -> dict[str, Any]:
    path = src / "pyproject.toml"
    if not path.is_file():
        return {}
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    return dict(data.get("project") or {})


def read_pyproject_dependencies(src: Path) -> list[str]:
    return list(read_pyproject_project(src).get("dependencies") or [])


def read_pyproject_name(src: Path) -> str:
    return str(read_pyproject_project(src).get("name") or "")


def filter_dependency_specs(
    specs: Iterable[str],
    *,
    skip_names: set[str],
    skip_editable_package: str | None = None,
) -> list[str]:
    skip = {_norm(x) for x in skip_names}
    if skip_editable_package:
        skip.add(_norm(skip_editable_package))
    out: list[str] = []
    for spec in specs:
        name = dependency_name(spec)
        if not name or name in skip:
            continue
        out.append(spec.strip())
    return out