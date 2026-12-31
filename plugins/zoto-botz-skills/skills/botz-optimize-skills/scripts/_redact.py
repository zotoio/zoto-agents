#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Secret redaction port of the plugin capture rules (subtask 01).

Mirrors ``plugins/zoto-botz-skills/hooks/trace-lib.mjs``:
SECRET_KEY_RE, SECRET_VALUE_PATTERNS, LEAK_SCAN_PATTERNS, redactValue,
and containsSecret. Apply before writing fixtures, verdicts, or logs.
"""

from __future__ import annotations

import json
import re
from typing import Any

_CREDENTIAL_KEYS = {
    "secret",
    "password",
    "passwd",
    "token",
    "api_key",
    "apikey",
    "authorization",
    "access_token",
    "auth_token",
    "bearer",
    "key",
}


def is_secret_key(key: str) -> bool:
    """True for credential field names, not metric fields such as tokens_source."""
    normalized = str(key or "").strip().lower().replace("-", "_")
    if normalized in _CREDENTIAL_KEYS:
        return True
    return normalized.endswith(("_secret", "_password", "_token", "_api_key", "_authorization"))


# Value patterns aligned with plugin SECRET_VALUE_PATTERNS (trace-lib.mjs).
_AWS = re.compile(r"\bAKIA[0-9A-Z]{16}\b")
_GITHUB = re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b")
_SK = re.compile(r"\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{8,}\b")
_CURSOR = re.compile(r"\bcrsr_[A-Za-z0-9_-]{20,}\b")
_BOTZ = re.compile(r"\bbzt_[A-Za-z0-9_-]{8,}\b")
_BZP = re.compile(r"\bbzp_[A-Za-z0-9_-]{8,}\b")
_BEARER = re.compile(r"\bBearer\s+[A-Za-z0-9._\-+=/]+", re.I)
_PEM = re.compile(
    r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"
    r"[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"
)
_ASSIGN = re.compile(
    r"\b(password|secret|api_key|apikey|access_token|client_secret)"
    r"\s*([:=])\s*(['\"]?)([^\s'\"\n]{8,})\3",
    re.I,
)

LEAK_SCAN_PATTERNS = (
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b"),
    re.compile(r"\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{8,}\b"),
    re.compile(r"\bcrsr_[A-Za-z0-9_-]{20,}\b"),
    re.compile(r"\bbzt_[A-Za-z0-9_-]{8,}\b"),
    re.compile(r"\bbzp_[A-Za-z0-9_-]{8,}\b"),
    re.compile(r"\bBearer\s+[A-Za-z0-9._\-+=/]{8,}", re.I),
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----"),
    re.compile(
        r"\b(password|secret|api_key|apikey|access_token|client_secret)\s*[:=]\s*\S{8,}",
        re.I,
    ),
)


def redact_text(text: str) -> str:
    out = str(text)
    out = _AWS.sub("[REDACTED:aws_access_key]", out)
    out = _GITHUB.sub("[REDACTED:github_token]", out)
    out = _SK.sub("[REDACTED:api_secret_key]", out)
    out = _CURSOR.sub("[REDACTED:cursor_api_key]", out)
    out = _BOTZ.sub("[REDACTED:botz_iam_token]", out)
    out = _BZP.sub("[REDACTED:botz_platform_key]", out)
    out = _BEARER.sub("Bearer [REDACTED]", out)
    out = _PEM.sub("[REDACTED:private_key_block]", out)
    out = _ASSIGN.sub(lambda m: f"{m.group(1)}{m.group(2)}[REDACTED]", out)
    return out


def redact_value(value: Any, key: str = "") -> Any:
    if key and is_secret_key(key):
        return "[REDACTED]"
    if isinstance(value, str):
        return redact_text(value)
    if isinstance(value, list):
        return [redact_value(item) for item in value]
    if isinstance(value, dict):
        return {
            child_key: redact_value(child_val, str(child_key))
            for child_key, child_val in value.items()
        }
    return value


def contains_secret(text: str) -> bool:
    sample = str(text or "")
    return any(pat.search(sample) for pat in LEAK_SCAN_PATTERNS)


def redact_for_disk(value: Any) -> Any:
    """Redact then leak-scan; collapse to a marker if a secret remains."""
    redacted = redact_value(value)
    try:
        dumped = redacted if isinstance(redacted, str) else json.dumps(redacted, ensure_ascii=False)
    except (TypeError, ValueError):
        dumped = str(redacted)
    if contains_secret(dumped):
        return "[REDACTED]" if not isinstance(value, dict) else {"redacted": True}
    return redacted


def dumps_redacted(value: Any) -> str:
    redacted = redact_for_disk(value)
    if isinstance(redacted, str):
        text = redacted
    else:
        text = json.dumps(redacted, ensure_ascii=False, separators=(",", ":"))
    if contains_secret(text):
        return json.dumps({"redacted": True}, separators=(",", ":"))
    return text
