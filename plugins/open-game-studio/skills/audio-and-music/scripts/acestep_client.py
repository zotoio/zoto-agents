#!/usr/bin/env python3
"""Hardened, env-var-only client for ACE-Step 1.5 HTTP API.

Security properties:
- Reads ACESTEP_API_URL (default http://127.0.0.1:8001) and ACESTEP_API_KEY
  strictly from environment variables (never CLI argv, never plaintext config.json).
- Uses http.client (HTTP/HTTPS only — no file:// or custom scheme handlers).
- Refuses plain HTTP for non-loopback hosts.
- Sanitizes output filenames and prevents directory traversal when saving files.
"""

from __future__ import annotations

import argparse
import http.client
import json
import os
import re
import ssl
import sys
import time
import urllib.parse
from pathlib import Path
from typing import Any

DEFAULT_API_URL = "http://127.0.0.1:8001"
LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}
SAFE_TOKEN_RE = re.compile(r"[^A-Za-z0-9._-]+")
MAX_REDIRECTS = 3


def validate_url(raw_url: str) -> urllib.parse.ParseResult:
    url = raw_url.strip()
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError(f"Invalid ACE-Step URL: {raw_url!r}")
    if parsed.scheme == "http" and parsed.hostname.lower() not in LOOPBACK_HOSTS:
        raise ValueError(
            f"Refusing insecure http:// for non-loopback host {parsed.hostname!r}; use https://."
        )
    return parsed


def safe_filename(value: str) -> str:
    cleaned = SAFE_TOKEN_RE.sub("_", value.strip()).strip("._")
    return cleaned or "track"


def api_headers(api_key: str | None, json_body: bool = False) -> dict[str, str]:
    headers = {"Accept": "application/json", "User-Agent": "open-game-studio/1.0"}
    if json_body:
        headers["Content-Type"] = "application/json; charset=utf-8"
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    return headers


def http_request(
    raw_url: str,
    method: str,
    api_key: str | None,
    payload: dict[str, Any] | None = None,
    timeout: int = 30,
    redirects_left: int = MAX_REDIRECTS,
) -> bytes:
    parsed = validate_url(raw_url)
    host = parsed.hostname or ""
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    target = parsed.path or "/"
    if parsed.query:
        target = f"{target}?{parsed.query}"

    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = api_headers(api_key, payload is not None)

    conn: http.client.HTTPConnection
    if parsed.scheme == "https":
        conn = http.client.HTTPSConnection(host, port, timeout=timeout, context=ssl.create_default_context())
    else:
        conn = http.client.HTTPConnection(host, port, timeout=timeout)

    try:
        conn.request(method, target, body=body, headers=headers)
        resp = conn.getresponse()
        data = resp.read()
        if resp.status in {301, 302, 303, 307, 308} and redirects_left > 0:
            loc = resp.getheader("Location")
            if loc:
                next_url = urllib.parse.urljoin(raw_url, loc)
                # Never forward API key to a different origin on redirect
                next_parsed = validate_url(next_url)
                same_origin = (
                    next_parsed.scheme == parsed.scheme
                    and next_parsed.hostname == parsed.hostname
                    and next_parsed.port == parsed.port
                )
                return http_request(
                    next_url,
                    "GET" if resp.status == 303 else method,
                    api_key if same_origin else None,
                    None if resp.status == 303 else payload,
                    timeout=timeout,
                    redirects_left=redirects_left - 1,
                )
        if resp.status < 200 or resp.status >= 300:
            detail = data.decode("utf-8", errors="replace")[:400]
            raise RuntimeError(f"HTTP {resp.status} from {raw_url}: {detail}")
        return data
    except OSError as exc:
        raise RuntimeError(f"Network error contacting {raw_url}: {exc}") from exc
    finally:
        conn.close()


def http_json(url: str, method: str, api_key: str | None, payload: dict[str, Any] | None = None, timeout: int = 30) -> Any:
    raw = http_request(url, method, api_key, payload=payload, timeout=timeout)
    return json.loads(raw.decode("utf-8"))


def download_audio(base_url: str, audio_ref: str, api_key: str | None, dest: Path) -> Path:
    if audio_ref.startswith(("http://", "https://")):
        target_url = audio_ref
    else:
        target_url = f"{base_url.rstrip('/')}/{audio_ref.lstrip('/')}"
    data = http_request(target_url, "GET", api_key, timeout=180)
    if not data:
        raise RuntimeError("ACE-Step returned an empty audio payload")
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    return dest


def cmd_health(base_url: str, api_key: str | None) -> int:
    result = http_json(f"{base_url}/health", "GET", api_key, timeout=10)
    print(json.dumps({"ok": True, "url": base_url, "health": result}))
    return 0


def cmd_generate(args: argparse.Namespace, base_url: str, api_key: str | None) -> int:
    payload: dict[str, Any] = {
        "prompt": args.caption,
        "lyrics": args.lyrics or "[Instrumental]",
        "audio_duration": args.duration,
        "audio_format": args.format,
        "batch_size": 1,
    }
    if args.bpm is not None:
        payload["bpm"] = args.bpm
    if args.key_scale:
        payload["key_scale"] = args.key_scale
    if args.time_sig:
        payload["time_signature"] = args.time_sig
    if args.seed is not None:
        payload["seed"] = args.seed

    submitted = http_json(f"{base_url}/release_task", "POST", api_key, payload=payload, timeout=60)
    task_id = (
        submitted.get("data", {}).get("task_id")
        if isinstance(submitted, dict) and isinstance(submitted.get("data"), dict)
        else submitted.get("task_id") if isinstance(submitted, dict) else None
    )
    if not task_id:
        raise RuntimeError(f"Unexpected /release_task response: {submitted}")

    deadline = time.monotonic() + args.timeout
    while time.monotonic() < deadline:
        polled = http_json(
            f"{base_url}/query_result",
            "POST",
            api_key,
            payload={"task_id_list": [task_id]},
            timeout=30,
        )
        items = polled.get("data", []) if isinstance(polled, dict) else []
        entry = items[0] if items else {}
        status = entry.get("status")
        if status == 1:
            result_raw = entry.get("result")
            results = json.loads(result_raw) if isinstance(result_raw, str) else (result_raw or [])
            if not results:
                raise RuntimeError("Task succeeded but returned no audio entries")
            first = results[0]
            audio_ref = first.get("file") or first.get("url")
            if not isinstance(audio_ref, str) or not audio_ref:
                raise RuntimeError(f"No downloadable audio reference in result: {first}")
            out_path = Path(args.output)
            if out_path.is_dir():
                out_path = out_path / f"{safe_filename(str(task_id))}.{args.format}"
            saved = download_audio(base_url, audio_ref, api_key, out_path)
            print(json.dumps({"ok": True, "task_id": task_id, "path": str(saved)}))
            return 0
        if status == 2:
            raise RuntimeError(f"ACE-Step task {task_id} failed: {entry}")
        time.sleep(args.poll_interval)

    raise RuntimeError(f"Timed out waiting for ACE-Step task {task_id}")


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Hardened env-var-only ACE-Step 1.5 client.")
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("health", help="Check ACE-Step server health")

    g = sub.add_parser("generate", help="Submit and download an ACE-Step music track")
    g.add_argument("--caption", required=True, help="Genre, mood, instruments, energy")
    g.add_argument("--lyrics", default="", help="Optional lyrics (defaults to [Instrumental])")
    g.add_argument("--duration", type=float, default=30.0, help="Target length in seconds")
    g.add_argument("--bpm", type=int, default=None, help="Tempo in BPM")
    g.add_argument("--key-scale", default=None, help="Musical key, e.g. 'D minor'")
    g.add_argument("--time-sig", default=None, help="Time signature, e.g. '4/4'")
    g.add_argument("--seed", type=int, default=None, help="Optional RNG seed")
    g.add_argument("--format", choices=["mp3", "wav", "ogg", "flac"], default="mp3")
    g.add_argument("-o", "--output", required=True, help="Output file path")
    g.add_argument("--poll-interval", type=float, default=3.0)
    g.add_argument("--timeout", type=float, default=600.0)
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        base_url = validate_url(os.environ.get("ACESTEP_API_URL") or DEFAULT_API_URL).geturl().rstrip("/")
        api_key = os.environ.get("ACESTEP_API_KEY") or None
        if args.command == "health":
            return cmd_health(base_url, api_key)
        return cmd_generate(args, base_url, api_key)
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
