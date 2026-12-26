#!/usr/bin/env python3
"""Verify declared game QA evidence artifacts and reports against a manifest.

Checks that every declared capture in the manifest exists inside the project root
(no path traversal), meets non-stub file size floors, matches the expected runId,
has zero console/page errors, and passed canvas pixel inspection.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

MEDIA_MIN_BYTES = {
    ".png": 512,
    ".jpg": 512,
    ".jpeg": 512,
    ".webp": 256,
    ".mp4": 1024,
    ".webm": 1024,
}


def resolve_confined(project_root: Path, rel_path: str) -> Path | None:
    if not isinstance(rel_path, str) or not rel_path.strip():
        return None
    candidate = (project_root / rel_path).resolve()
    try:
        candidate.relative_to(project_root)
    except ValueError:
        return None
    return candidate


def check_manifest(project_root: Path, manifest_path: Path) -> tuple[list[str], list[str]]:
    ok: list[str] = []
    failures: list[str] = []

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return ok, [f"cannot read manifest {manifest_path}: {exc}"]

    if not isinstance(manifest, dict):
        return ok, ["manifest root must be a JSON object"]

    run_id = manifest.get("runId")
    if not isinstance(run_id, str) or not run_id.strip():
        failures.append("manifest missing non-empty string 'runId'")

    captures = manifest.get("captures")
    if not isinstance(captures, list) or not captures:
        return ok, failures + ["manifest 'captures' must be a non-empty list"]

    for idx, entry in enumerate(captures):
        if not isinstance(entry, dict):
            failures.append(f"capture[{idx}] is not an object")
            continue
        cid = str(entry.get("id") or f"capture[{idx}]")

        shot_rel = entry.get("screenshot")
        shot = resolve_confined(project_root, shot_rel) if shot_rel else None
        if shot is None:
            failures.append(f"{cid}: screenshot path missing or escapes project root ({shot_rel!r})")
        elif not shot.is_file():
            failures.append(f"{cid}: screenshot not found: {shot_rel}")
        else:
            floor = MEDIA_MIN_BYTES.get(shot.suffix.lower(), 1)
            size = shot.stat().st_size
            if size < floor:
                failures.append(f"{cid}: screenshot too small ({size} bytes < {floor}): {shot_rel}")
            else:
                ok.append(f"{cid}: screenshot ok ({size} bytes)")

        rep_rel = entry.get("report")
        rep = resolve_confined(project_root, rep_rel) if rep_rel else None
        if rep is None:
            failures.append(f"{cid}: report path missing or escapes project root ({rep_rel!r})")
            continue
        if not rep.is_file():
            failures.append(f"{cid}: report not found: {rep_rel}")
            continue
        try:
            data = json.loads(rep.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            failures.append(f"{cid}: invalid JSON report {rep_rel}: {exc}")
            continue

        if run_id and data.get("runId") != run_id:
            failures.append(f"{cid}: report runId {data.get('runId')!r} != manifest runId {run_id!r}")
        if data.get("pass") is not True:
            failures.append(f"{cid}: report did not pass (pass={data.get('pass')!r})")
        if (data.get("consoleErrors") or 0) > 0 or (data.get("pageErrors") or 0) > 0:
            failures.append(
                f"{cid}: runtime errors present (console={data.get('consoleErrors')}, page={data.get('pageErrors')})"
            )
        if data.get("blankCanvas") is True:
            failures.append(f"{cid}: canvas rendered blank")
        if not any(f.startswith(f"{cid}:") for f in failures):
            ok.append(f"{cid}: report passed (runId={run_id})")

    return ok, failures


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify game QA evidence artifacts against a manifest.")
    parser.add_argument("project", help="Path to the game project directory")
    parser.add_argument("--manifest", required=True, help="Path to artifacts/evidence.json")
    args = parser.parse_args(argv)

    project_root = Path(args.project).resolve()
    manifest_path = Path(args.manifest).resolve()
    if not project_root.is_dir():
        print(f"Error: project directory not found: {project_root}", file=sys.stderr)
        return 2

    ok, failures = check_manifest(project_root, manifest_path)
    for line in ok:
        print(f"PASS  {line}")
    for line in failures:
        print(f"FAIL  {line}", file=sys.stderr)

    if failures:
        print(f"\nEvidence check FAILED ({len(failures)} issue(s)).", file=sys.stderr)
        return 1
    print(f"\nEvidence check PASSED ({len(ok)} checks).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
