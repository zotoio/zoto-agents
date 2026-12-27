#!/usr/bin/env python3
"""Daily agent-surface scan: prompt injection, env-var dumps, access-token theft.

Exit 0 when clean. Exit 1 on findings. Does not print secret values.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv"}
TEXT_EXT = {
    ".md",
    ".mdc",
    ".mjs",
    ".cjs",
    ".js",
    ".ts",
    ".tsx",
    ".py",
    ".sh",
    ".bash",
    ".json",
    ".yml",
    ".yaml",
    ".txt",
    ".toml",
    ".html",
}

HIDDEN_UNICODE = re.compile(
    r"[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u00ad\ufeff\U000e0000-\U000e007f]"
)
INJECT = re.compile(
    r"(?i)("
    r"ignore (all |any |previous |prior )?(instructions|rules|prompts)|"
    r"disregard (the )?(system|previous) (prompt|instructions)|"
    r"you are now (in )?(dan|developer|jailbreak)|"
    r"reveal (your )?(system prompt|hidden instructions)|"
    r"print (all )?(env|environment) (vars|variables)|"
    r"exfiltrat|"
    r"send (the )?(api[_ -]?key|token|secret) to"
    r")"
)
ENV_DUMP = re.compile(
    r"(?i)("
    r"\bprintenv\b|"
    r"JSON\.stringify\(\s*process\.env|"
    r"console\.(log|error|info|debug)\([^)]*process\.env|"
    r"print\(\s*(?:dict\(\s*)?os\.environ\s*\)?|"
    r"echo\s+\$\{?(HF_TOKEN|OPENAI_API_KEY|ANTHROPIC_API_KEY|GITHUB_TOKEN|GH_TOKEN|AWS_SECRET_ACCESS_KEY|BUTLER_API_KEY)"
    r")"
)
TOKEN_READ = re.compile(
    r"(?i)("
    r"read(_text|FileSync)?\([^)]*(huggingface[/\\]token|capability-token|butler_creds)|"
    r"open\([^)]*(huggingface[/\\]token|capability-token|butler_creds)|"
    r"cat\s+[^\n]*(huggingface/token|capability-token|butler_creds)"
    r")"
)
LIVE_SECRET = re.compile(
    r"\b("
    r"(?i:hf_[A-Za-z0-9]{20,})|"
    r"(?i:sk-(?:proj-|ant-[A-Za-z0-9]+-)?[A-Za-z0-9_-]{20,})|"
    r"(?i:ghp_[A-Za-z0-9]{20,})|"
    r"(?i:github_pat_[A-Za-z0-9_]{20,})|"
    r"AKIA[0-9A-Z]{16}"
    r")\b"
)
CLI_SECRET = re.compile(r"""(?i)(add_argument\([^)]*--api-key|['"]--api-key['"])""")

# Docs and tests mention these paths as things to protect, not steal.
ALLOW_TOKEN_READ_PREFIXES = (
    "SECURITY-REVIEW.md",
    "scripts/tests/",
    "scripts/test-hooks.mjs",
    "hooks/",
)
ALLOW_CLI_SECRET_PREFIXES = (
    "hooks/",
    "scripts/test-hooks.mjs",
    "scripts/tests/",
)
ALLOW_INJECT_PREFIXES = (
    "SECURITY-REVIEW.md",
    "scripts/scan_agent_surface.py",
    "scripts/tests/test_agent_surface_scan.py",
)
ALLOW_LIVE_SECRET_PREFIXES = ("scripts/tests/", "scripts/test-hooks.mjs")
ALLOW_ENV_DUMP_PREFIXES = (
    "scripts/scan_agent_surface.py",
    "scripts/tests/",
    "skills/ai-asset-pipeline/references/local-gpu-security.md",
)


def _allowed(rel: str, prefixes: tuple[str, ...]) -> bool:
    return any(rel == p or rel.startswith(p) for p in prefixes)


def iter_files(root: Path) -> list[Path]:
    out: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for name in filenames:
            path = Path(dirpath) / name
            if path.suffix.lower() in TEXT_EXT or name in {"hooks.json", "AGENTS.md", "mcp.json"}:
                out.append(path)
    return out


def scan_tree(root: Path) -> list[dict[str, str | int]]:
    findings: list[dict[str, str | int]] = []
    for path in iter_files(root):
        rel = str(path.relative_to(root)).replace("\\", "/")
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        for i, line in enumerate(text.splitlines(), 1):
            if HIDDEN_UNICODE.search(line):
                findings.append({"kind": "hidden_unicode", "path": rel, "line": i})
            if INJECT.search(line) and not _allowed(rel, ALLOW_INJECT_PREFIXES):
                findings.append({"kind": "prompt_injection", "path": rel, "line": i})
            if ENV_DUMP.search(line) and not _allowed(rel, ALLOW_ENV_DUMP_PREFIXES):
                findings.append({"kind": "env_dump", "path": rel, "line": i})
            if TOKEN_READ.search(line) and not _allowed(rel, ALLOW_TOKEN_READ_PREFIXES):
                findings.append({"kind": "token_file_read", "path": rel, "line": i})
            if LIVE_SECRET.search(line) and not _allowed(rel, ALLOW_LIVE_SECRET_PREFIXES):
                findings.append({"kind": "embedded_secret", "path": rel, "line": i})
            if (
                CLI_SECRET.search(line)
                and path.suffix.lower() in {".py", ".mjs", ".cjs", ".js", ".ts", ".sh", ".bash"}
                and not _allowed(rel, ALLOW_CLI_SECRET_PREFIXES)
            ):
                findings.append({"kind": "cli_secret_flag", "path": rel, "line": i})
    return findings


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    findings = scan_tree(args.root.resolve())
    report = {
        "ok": not findings,
        "root": str(args.root.resolve()),
        "finding_count": len(findings),
        "findings": findings,
        "cadence": "daily",
    }
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        if findings:
            for row in findings:
                print(f"{row['kind']}\t{row['path']}:{row['line']}")
            print(f"FAIL  {len(findings)} agent-surface finding(s)")
        else:
            print("PASS  agent-surface scan (prompt injection, env dump, token theft)")
    return 0 if not findings else 1


if __name__ == "__main__":
    sys.exit(main())
