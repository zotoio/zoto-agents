"""Minimal loopback-only HTTP client (stdlib, no requests)."""

from __future__ import annotations

import http.client
import json
import ssl
import urllib.parse
from typing import Any

LOOPBACK = {"127.0.0.1", "localhost", "::1"}


def parse_loopback_url(raw: str) -> urllib.parse.ParseResult:
    parsed = urllib.parse.urlparse(raw.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError(f"Invalid URL: {raw!r}")
    host = parsed.hostname.lower()
    if parsed.scheme == "http" and host not in LOOPBACK:
        raise ValueError(f"Refusing non-loopback HTTP host {parsed.hostname!r}")
    if parsed.scheme == "https" and host not in LOOPBACK:
        raise ValueError(f"Refusing non-loopback HTTPS host {parsed.hostname!r} for local GPU tooling")
    return parsed


def request_json(
    raw_url: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    timeout: int = 120,
) -> Any:
    parsed = parse_loopback_url(raw_url)
    host = parsed.hostname or "127.0.0.1"
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    path = parsed.path or "/"
    if parsed.query:
        path = f"{path}?{parsed.query}"

    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Accept": "application/json"}
    if body is not None:
        headers["Content-Type"] = "application/json; charset=utf-8"

    if parsed.scheme == "https":
        conn: http.client.HTTPConnection = http.client.HTTPSConnection(
            host, port, timeout=timeout, context=ssl.create_default_context()
        )
    else:
        conn = http.client.HTTPConnection(host, port, timeout=timeout)

    try:
        conn.request(method, path, body=body, headers=headers)
        resp = conn.getresponse()
        data = resp.read()
        if resp.status >= 400:
            raise RuntimeError(f"HTTP {resp.status} from {raw_url}: {data[:500]!r}")
        if not data:
            return None
        return json.loads(data.decode("utf-8"))
    finally:
        conn.close()