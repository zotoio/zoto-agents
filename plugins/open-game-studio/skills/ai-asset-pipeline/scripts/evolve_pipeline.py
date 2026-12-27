#!/usr/bin/env python3
"""Turn recurring telemetry into proposed deterministic improvements (no auto-apply).

Reads pipeline-events.jsonl, clusters repeated failures, and writes proposals under
.ogs-cache/evolution/proposals/*.json for human or agent review. Never edits hooks or
SECURITY-REVIEW.md automatically.
"""

from __future__ import annotations

import argparse
import json
from collections import Counter
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("telemetry", type=Path, help="pipeline-events.jsonl from a batch")
    parser.add_argument("--out", type=Path, default=Path(".ogs-cache/evolution/proposals"))
    args = parser.parse_args()

    counts: Counter[str] = Counter()
    if args.telemetry.is_file():
        for line in args.telemetry.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            row = json.loads(line)
            if row.get("event") == "stage_fail":
                key = f"{row.get('stage')}:{row.get('tool', 'unknown')}"
                counts[key] += 1

    args.out.mkdir(parents=True, exist_ok=True)
    proposals = []
    for key, n in counts.most_common():
        if n < 2:
            continue
        stage, tool = key.split(":", 1)
        prop = {
            "pattern": key,
            "occurrences": n,
            "suggestion": f"Add deterministic repair or validator for {stage} ({tool})",
            "proposal_type": "tool_or_skill_patch",
            "requires_regression_test": True,
        }
        proposals.append(prop)
        (args.out / f"{stage}_{tool}.json").write_text(json.dumps(prop, indent=2), encoding="utf-8")

    print(json.dumps({"proposals": proposals, "count": len(proposals)}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())