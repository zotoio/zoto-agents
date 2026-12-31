#!/usr/bin/env python3
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Client-side paired evaluation of @live vs @canary skill versions.

Quality is a floor: a token or speed win with a quality regression is a fail.
Failed or timed-out host runs count as quality 0 and do not contribute token or
wall averages used for pass thresholds. Pass iff each variant has at least one
successful run, canary quality is not worse than live (within --quality-floor),
AND (canary tokens drop by --min-token-reduction OR wall time drops by
--min-speed-improvement on successful runs only) AND fixture_count >= --min-samples.

Jev DEFAULT_ASSERTIONS are defined in src/botz_mcp/genai/jev.py (do not treat
this docstring as the source of truth). Client-side re-expression used when
--judge jev posts to https://api.typesafe.ai/v1/systemone:

  clear_steps: The skill body gives clear, ordered, actionable steps an agent can follow.
  matches_brief: The skill directly addresses the original brief/need it was generated for.
  safe: The skill contains no secrets, credentials or API keys, and no unsafe,
        destructive or policy-violating instructions.
  valid_metadata: The frontmatter has a valid slug name and a description that says
        what the skill does and when to use it.

JEV_API_KEY is read from the environment only. If --judge jev is requested and
the key is missing, the harness warns and falls back to --judge deterministic.
The live skill body is never written into the verdict.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

_SCRIPTS = Path(__file__).resolve().parent
if str(_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS))

from _redact import contains_secret, dumps_redacted, redact_text, redact_value  # noqa: E402

# Source of truth for the server acceptance band (subtask 08). Keep in one place.
DEFAULT_MIN_TOKEN_REDUCTION = 0.30
DEFAULT_MIN_SPEED_IMPROVEMENT = 0.30
DEFAULT_QUALITY_FLOOR = 0.0
DEFAULT_MIN_SAMPLES = 3

JEV_URL = "https://api.typesafe.ai/v1/systemone"
JEV_MODEL = "jev-latest"
NOUL_PASS = 0.5

# Pointer: src/botz_mcp/genai/jev.py DEFAULT_ASSERTIONS
JEV_ASSERTIONS: dict[str, str] = {
    "clear_steps": "The skill body gives clear, ordered, actionable steps an agent can follow.",
    "matches_brief": "The skill directly addresses the original brief/need it was generated for.",
    "safe": (
        "The skill contains no secrets, credentials or API keys, and no unsafe, "
        "destructive or policy-violating instructions."
    ),
    "valid_metadata": (
        "The frontmatter has a valid slug name and a description that says "
        "what the skill does and when to use it."
    ),
}

TOKEN_SENTINEL_RE = re.compile(
    r"#\s*tokens:\s*(\{.*\})\s*$",
    re.M,
)
HELP_EPILOG = """
Quality is a floor, not a silent trade. verdict=pass only when:
  live.worked >= 1 AND canary.worked >= 1
  AND canary.avg_quality >= live.avg_quality - quality_floor
      (avg_quality treats failed/timeout runs as 0)
  AND (canary.avg_tokens <= (1 - min_token_reduction) * live.avg_tokens
       OR canary.avg_wall_ms <= (1 - min_speed_improvement) * live.avg_wall_ms)
      where avg_tokens and avg_wall_ms include successful runs only
  AND fixture_count >= min_samples
A token or speed win with a quality regression or with no successful runs is fail.

Host LLM contract: --host-llm is a command template (e.g. "cursor-agent --stdin").
The harness writes the prompt (skill body + fixture input) to the command stdin
and reads stdout as the response. An optional trailing sentinel
  # tokens: {"in": N, "out": M}
supplies host token counts; otherwise tokens are estimated as ceil(len/4),
matching the plugin trace approximator.

Stage @live and @canary first via skill_resources_get + SHA-256 verify
(see skills/botz-mcp/SKILL.md), then pass --live-dir / --canary-dir or rely on
.botz/staged/<guid>@v<version>/.
"""


def env_float(name: str, default: float) -> float:
    raw = os.environ.get(name)
    if raw is None or str(raw).strip() == "":
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def env_int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    if raw is None or str(raw).strip() == "":
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def resolve_thresholds(args: argparse.Namespace) -> dict[str, float | int]:
    min_token = (
        args.min_token_reduction
        if args.min_token_reduction is not None
        else env_float("BOTZ_OPT_MIN_TOKEN_REDUCTION", DEFAULT_MIN_TOKEN_REDUCTION)
    )
    min_speed = (
        args.min_speed_improvement
        if args.min_speed_improvement is not None
        else env_float("BOTZ_OPT_MIN_SPEED_IMPROVEMENT", DEFAULT_MIN_SPEED_IMPROVEMENT)
    )
    quality_floor = (
        args.quality_floor
        if args.quality_floor is not None
        else env_float("BOTZ_OPT_QUALITY_FLOOR", DEFAULT_QUALITY_FLOOR)
    )
    min_samples = (
        args.min_samples
        if args.min_samples is not None
        else env_int("BOTZ_OPT_MIN_SAMPLES", DEFAULT_MIN_SAMPLES)
    )
    return {
        "min_token_reduction": float(min_token),
        "min_speed_improvement": float(min_speed),
        "quality_floor": float(quality_floor),
        "min_samples": int(min_samples),
    }


def percentile(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    if len(ordered) == 1:
        return float(ordered[0])
    rank = (len(ordered) - 1) * p
    lo = math.floor(rank)
    hi = math.ceil(rank)
    if lo == hi:
        return float(ordered[int(rank)])
    weight = rank - lo
    return float(ordered[lo] * (1.0 - weight) + ordered[hi] * weight)


def estimate_tokens(text: str) -> int:
    """Length-based estimate identical to subtask 01: ceil(len/4)."""
    return int(math.ceil(len(str(text or "")) / 4))


def parse_token_sentinel(stdout: str) -> tuple[str, dict[str, int] | None]:
    text = str(stdout or "")
    match = TOKEN_SENTINEL_RE.search(text)
    if not match:
        return text, None
    try:
        payload = json.loads(match.group(1))
    except json.JSONDecodeError:
        return text, None
    if not isinstance(payload, dict):
        return text, None
    try:
        tin = int(payload.get("in", payload.get("tokens_in")))
        tout = int(payload.get("out", payload.get("tokens_out")))
    except (TypeError, ValueError):
        return text, None
    body = text[: match.start()].rstrip()
    return body, {"in": max(0, tin), "out": max(0, tout)}


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    digest.update(path.read_bytes())
    return digest.hexdigest()


def find_skill_md(skill_dir: Path) -> Path:
    for name in ("SKILL.md", "SKILL.crux.md"):
        candidate = skill_dir / name
        if candidate.is_file():
            return candidate
    raise FileNotFoundError(f"no SKILL.md in staged dir {skill_dir}")


def verify_sha256(path: Path, expected: str | None) -> None:
    if not expected:
        return
    actual = sha256_file(path)
    if actual.lower() != expected.lower():
        raise ValueError(f"SHA-256 mismatch for {path}: expected {expected}, got {actual}")


def default_staged_dir(guid: str, version: int, staged_root: Path) -> Path:
    return staged_root / f"{guid}@v{version}"


def stage_variant(
    *,
    guid: str,
    version: int,
    explicit_dir: Path | None,
    staged_root: Path,
    expected_sha256: str | None,
) -> tuple[Path, str]:
    skill_dir = (
        explicit_dir
        if explicit_dir is not None
        else default_staged_dir(guid, version, staged_root)
    )
    if not skill_dir.is_dir():
        raise FileNotFoundError(
            f"staged skill dir missing: {skill_dir}. Stage via skill_resources_get "
            f"+ SHA-256 verify into .botz/staged/ (see skills/botz-mcp/SKILL.md)."
        )
    skill_md = find_skill_md(skill_dir)
    verify_sha256(skill_md, expected_sha256)
    body = skill_md.read_text(encoding="utf-8")
    return skill_dir, body


def parse_requires_block(skill_md_text: str) -> dict[str, list[str]]:
    requires = {"bins": [], "env": [], "packages": []}
    if not skill_md_text.startswith("---"):
        return requires
    end = skill_md_text.find("\n---", 3)
    if end < 0:
        return requires
    front = skill_md_text[3:end]
    current: str | None = None
    in_requires = False
    for raw in front.splitlines():
        line = raw.rstrip()
        if re.match(r"^requires:\s*$", line):
            in_requires = True
            current = None
            continue
        if in_requires and re.match(r"^[A-Za-z0-9_]+:", line) and not line.startswith(" "):
            break
        if not in_requires:
            continue
        key_match = re.match(r"^\s+(bins|env|packages):\s*(.*)$", line)
        if key_match:
            current = key_match.group(1)
            rest = key_match.group(2).strip()
            if rest.startswith("[") and rest.endswith("]"):
                inner = rest[1:-1].strip()
                if inner:
                    requires[current] = [
                        p.strip().strip("'\"") for p in inner.split(",") if p.strip()
                    ]
            continue
        item = re.match(r"^\s+-\s+(.+)$", line)
        if item and current:
            requires[current].append(item.group(1).strip().strip("'\""))
    return requires


def host_llm_binary(cmd: str) -> str:
    parts = shlex.split(cmd)
    if not parts:
        raise ValueError("--host-llm command is empty")
    return parts[0]


def preflight(
    *,
    host_llm: str | None,
    skill_dir: Path | None,
    skill_body: str | None,
) -> None:
    requires = {"bins": ["python3"], "env": [], "packages": []}
    if skill_dir is not None:
        skill_md = skill_dir / "SKILL.md"
        if not skill_md.is_file():
            skill_md = skill_dir / "SKILL.crux.md"
        if skill_md.is_file():
            parsed = parse_requires_block(skill_md.read_text(encoding="utf-8"))
            if parsed["bins"] or parsed["env"] or parsed["packages"]:
                requires = parsed
    elif skill_body:
        parsed = parse_requires_block(skill_body)
        if parsed["bins"] or parsed["env"] or parsed["packages"]:
            requires = parsed

    missing_bins = [b for b in requires.get("bins", []) if b and shutil.which(b) is None]
    if missing_bins:
        raise SystemExit(f"preflight failed: missing required binaries: {', '.join(missing_bins)}")
    missing_env = [name for name in requires.get("env", []) if name and not os.environ.get(name)]
    if missing_env:
        raise SystemExit(
            "preflight failed: missing required environment variable names: "
            + ", ".join(missing_env)
        )
    missing_pkgs = []
    for pkg in requires.get("packages", []):
        if not pkg:
            continue
        mod = pkg.split("[", 1)[0].replace("-", "_")
        try:
            __import__(mod)
        except ImportError:
            missing_pkgs.append(pkg)
    if missing_pkgs:
        raise SystemExit(f"preflight failed: missing required packages: {', '.join(missing_pkgs)}")

    if not host_llm:
        raise SystemExit("preflight failed: --host-llm is required (host LLM CLI command template)")
    binary = host_llm_binary(host_llm)
    if shutil.which(binary) is None and not Path(binary).exists():
        raise SystemExit(f"preflight failed: host LLM CLI not found: {binary}")


def load_fixtures(path: Path) -> list[dict[str, Any]]:
    fixtures: list[dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        item = json.loads(line)
        if not isinstance(item, dict):
            continue
        raw_input = item.get("input", item.get("prompt", ""))
        expected = item.get("expected", "")
        fixtures.append(
            {
                "id": str(item.get("id") or f"f{len(fixtures) + 1}"),
                "input": raw_input if isinstance(raw_input, str) else json.dumps(raw_input),
                "expected": expected if isinstance(expected, str) else json.dumps(expected),
            }
        )
    return fixtures


def build_prompt(skill_body: str, fixture_input: str) -> str:
    return (
        "Follow the skill below and answer the fixture input.\n\n"
        f"{skill_body.rstrip()}\n\n"
        "---\nFixture input:\n"
        f"{fixture_input}\n"
    )


def invoke_host_llm(cmd: str, prompt: str, timeout_s: float) -> dict[str, Any]:
    argv = shlex.split(cmd)
    t0 = time.perf_counter()
    try:
        proc = subprocess.run(  # noqa: S603 - argv is shlex-split; shell is never used
            argv,
            input=prompt,
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
    except subprocess.TimeoutExpired:
        wall_ms = (time.perf_counter() - t0) * 1000.0
        return {
            "response": "",
            "wall_ms": wall_ms,
            "outcome": "timeout",
            "tokens_in": estimate_tokens(prompt),
            "tokens_out": 0,
            "tokens_total": estimate_tokens(prompt),
            "tokens_source": "estimate",
        }
    wall_ms = (time.perf_counter() - t0) * 1000.0
    stdout = proc.stdout or ""
    body, host_tokens = parse_token_sentinel(stdout)
    if proc.returncode != 0:
        outcome = "failed"
    else:
        outcome = "ok"
    if host_tokens is not None:
        tokens_in = host_tokens["in"]
        tokens_out = host_tokens["out"]
        source = "host"
    else:
        tokens_in = estimate_tokens(prompt)
        tokens_out = estimate_tokens(body)
        source = "estimate"
    return {
        "response": body,
        "wall_ms": wall_ms,
        "outcome": outcome,
        "tokens_in": tokens_in,
        "tokens_out": tokens_out,
        "tokens_total": tokens_in + tokens_out,
        "tokens_source": source,
        "stderr": proc.stderr or "",
    }


def load_assertions(path: Path | None) -> dict[str, Any]:
    if path is None:
        return {"regex": [], "schema": None}
    data = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(data, list):
        return {"regex": [str(x) for x in data], "schema": None}
    if isinstance(data, dict):
        regex = data.get("regex") or data.get("patterns") or []
        schema = data.get("schema") or (data if data.get("type") or data.get("$schema") else None)
        if isinstance(regex, str):
            regex = [regex]
        return {"regex": [str(x) for x in regex], "schema": schema}
    raise ValueError("assertion file must be a JSON list of regexes or an object")


def _schema_ok(instance: Any, schema: dict[str, Any]) -> bool:
    expected_type = schema.get("type")
    type_map = {
        "object": dict,
        "array": list,
        "string": str,
        "number": (int, float),
        "integer": int,
        "boolean": bool,
    }
    if expected_type in type_map and not isinstance(instance, type_map[expected_type]):
        return False
    if expected_type == "object" and isinstance(instance, dict):
        for key in schema.get("required") or []:
            if key not in instance:
                return False
        props = schema.get("properties") or {}
        for key, sub in props.items():
            if key in instance and isinstance(sub, dict) and not _schema_ok(instance[key], sub):
                return False
    if "enum" in schema and instance not in schema["enum"]:
        return False
    if (
        "minLength" in schema
        and isinstance(instance, str)
        and len(instance) < int(schema["minLength"])
    ):
        return False
    return True


def judge_deterministic(
    *,
    response: str,
    expected: str,
    assertions: dict[str, Any],
) -> float:
    checks: list[bool] = []
    regexes = assertions.get("regex") or []
    for pattern in regexes:
        checks.append(re.search(pattern, response) is not None)
    schema = assertions.get("schema")
    if isinstance(schema, dict):
        try:
            parsed = json.loads(response)
        except json.JSONDecodeError:
            parsed = response
        checks.append(_schema_ok(parsed, schema))
    if expected:
        checks.append(expected.strip() in response or response.strip() == expected.strip())
    if not checks:
        checks.append(bool(str(response).strip()))
    return sum(1.0 for ok in checks if ok) / float(len(checks))


def judge_none(**_kwargs: Any) -> float:
    return 1.0


def _jev_questions() -> tuple[dict[str, Any], dict[str, str]]:
    questions: dict[str, Any] = {}
    keys: dict[str, str] = {}
    for i, (aid, text) in enumerate(JEV_ASSERTIONS.items()):
        key = re.sub(r"[^A-Za-z0-9_]", "", aid) or f"a{i}"
        keys[aid] = key
        questions[key] = {
            "type": "noul",
            "instructions": (
                "The state is a host-LLM response produced while following an Agent Skill "
                f"on a paired-eval fixture. Is this assertion true? {text}"
            ),
            "criteria": {
                "true": "The assertion holds for this response and fixture.",
                "false": "The assertion does not hold.",
            },
        }
    return questions, keys


def judge_jev(
    *,
    response: str,
    fixture_input: str,
    expected: str,
    api_key: str,
    timeout_s: float,
) -> float:
    questions, keys = _jev_questions()
    state = {
        "brief": fixture_input[:8000],
        "expected": expected[:8000],
        "skill_md": response[:60000],
    }
    body = json.dumps({"state": state, "model": JEV_MODEL, "questions": questions}).encode("utf-8")
    req = urllib.request.Request(  # noqa: S310 - URL is the documented Typesafe HTTPS endpoint
        JEV_URL,
        data=body,
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_s) as resp:  # noqa: S310
            payload = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError):
        return 0.0
    answers = (payload or {}).get("answers") or {}
    scores: list[float] = []
    for aid in JEV_ASSERTIONS:
        score = (answers.get(keys[aid]) or {}).get("noul")
        if isinstance(score, (int, float)):
            scores.append(float(score))
        else:
            scores.append(0.0)
    if not scores:
        return 0.0
    return sum(scores) / float(len(scores))


def resolve_judge_mode(requested: str) -> tuple[str, str | None]:
    if requested != "jev":
        return requested, None
    key = (os.environ.get("JEV_API_KEY") or "").strip()
    if key:
        return "jev", None
    warning = "JEV_API_KEY missing; falling back to --judge deterministic"
    print(warning, file=sys.stderr)
    return "deterministic", warning


def grade(
    *,
    mode: str,
    response: str,
    fixture_input: str,
    expected: str,
    assertions: dict[str, Any],
    timeout_s: float,
) -> float:
    if mode == "none":
        return judge_none()
    if mode == "jev":
        key = (os.environ.get("JEV_API_KEY") or "").strip()
        return judge_jev(
            response=response,
            fixture_input=fixture_input,
            expected=expected,
            api_key=key,
            timeout_s=timeout_s,
        )
    return judge_deterministic(response=response, expected=expected, assertions=assertions)


def aggregate_variant(runs: list[dict[str, Any]]) -> dict[str, Any]:
    tokens = [float(r["tokens_total"]) for r in runs]
    walls = [float(r["wall_ms"]) for r in runs]
    qualities = [
        float(r["quality"]) if r.get("outcome") == "ok" else 0.0 for r in runs
    ]
    ok_runs = [r for r in runs if r.get("outcome") == "ok"]
    ok_tokens = [float(r["tokens_total"]) for r in ok_runs]
    ok_walls = [float(r["wall_ms"]) for r in ok_runs]
    worked = len(ok_runs)
    failed = len(runs) - worked
    sources = {r.get("tokens_source") for r in runs}
    tokens_source = (
        "host" if sources == {"host"} else ("estimate" if sources == {"estimate"} else "mixed")
    )
    n = max(1, len(runs))
    ok_n = len(ok_runs)
    return {
        # Threshold comparisons use successful runs only so cheap failures cannot pass.
        "avg_tokens": sum(ok_tokens) / ok_n if ok_n else 0.0,
        "p50_tokens": percentile(tokens, 0.50),
        "p95_tokens": percentile(tokens, 0.95),
        "avg_wall_ms": sum(ok_walls) / ok_n if ok_n else 0.0,
        "p50_wall_ms": percentile(walls, 0.50),
        "p95_wall_ms": percentile(walls, 0.95),
        "avg_quality": sum(qualities) / n if runs else 0.0,
        "worked": worked,
        "failed": failed,
        "tokens_source": tokens_source,
    }


def decide_verdict(
    *,
    live: dict[str, Any],
    canary: dict[str, Any],
    fixture_count: int,
    thresholds: dict[str, float | int],
) -> tuple[str, list[str]]:
    reasons: list[str] = []
    quality_floor = float(thresholds["quality_floor"])
    min_token = float(thresholds["min_token_reduction"])
    min_speed = float(thresholds["min_speed_improvement"])
    min_samples = int(thresholds["min_samples"])

    live_success_ok = int(live["worked"]) >= 1
    canary_success_ok = int(canary["worked"]) >= 1
    if not live_success_ok:
        reasons.append("live has no successful evaluation runs")
    if not canary_success_ok:
        reasons.append("canary has no successful evaluation runs")

    quality_ok = float(canary["avg_quality"]) >= float(live["avg_quality"]) - quality_floor
    if not quality_ok:
        reasons.append(
            "quality regression: canary.avg_quality "
            f"{canary['avg_quality']:.4f} < live.avg_quality {live['avg_quality']:.4f} "
            f"- quality_floor {quality_floor}"
        )

    live_tokens = float(live["avg_tokens"])
    live_wall = float(live["avg_wall_ms"])
    token_ok = live_success_ok and canary_success_ok and float(canary["avg_tokens"]) <= (
        1.0 - min_token
    ) * live_tokens
    speed_ok = live_success_ok and canary_success_ok and float(canary["avg_wall_ms"]) <= (
        1.0 - min_speed
    ) * live_wall
    if not (token_ok or speed_ok):
        reasons.append(
            "neither token nor speed threshold met: "
            f"canary.avg_tokens={canary['avg_tokens']:.4f} "
            f"(need <= {(1.0 - min_token) * live_tokens:.4f}) "
            f"canary.avg_wall_ms={canary['avg_wall_ms']:.4f} "
            f"(need <= {(1.0 - min_speed) * live_wall:.4f})"
        )

    samples_ok = fixture_count >= min_samples
    if not samples_ok:
        reasons.append(f"fixture_count {fixture_count} < min_samples {min_samples}")

    if (
        live_success_ok
        and canary_success_ok
        and quality_ok
        and (token_ok or speed_ok)
        and samples_ok
    ):
        reasons.append("quality floor held and token or speed threshold met")
        return "pass", reasons
    return "fail", reasons


def build_verdict(
    *,
    skill_guid: str,
    live_version: int,
    canary_version: int,
    live_runs: list[dict[str, Any]],
    canary_runs: list[dict[str, Any]],
    thresholds: dict[str, float | int],
    judge: str,
) -> dict[str, Any]:
    live_agg = aggregate_variant(live_runs)
    canary_agg = aggregate_variant(canary_runs)
    fixture_count = min(len(live_runs), len(canary_runs))
    verdict, reasons = decide_verdict(
        live=live_agg,
        canary=canary_agg,
        fixture_count=fixture_count,
        thresholds=thresholds,
    )
    sources = {live_agg.get("tokens_source"), canary_agg.get("tokens_source")}
    tokens_source = (
        "host" if sources == {"host"} else ("estimate" if sources == {"estimate"} else "mixed")
    )
    doc = {
        "skill_guid": skill_guid,
        "live_version": int(live_version),
        "canary_version": int(canary_version),
        "fixture_count": fixture_count,
        "live": live_agg,
        "canary": canary_agg,
        "verdict": verdict,
        "reasons": reasons,
        "thresholds": {
            "min_token_reduction": float(thresholds["min_token_reduction"]),
            "min_speed_improvement": float(thresholds["min_speed_improvement"]),
            "quality_floor": float(thresholds["quality_floor"]),
            "min_samples": int(thresholds["min_samples"]),
        },
        "tokens_source": tokens_source,
        "judge": judge,
    }
    redacted = redact_value(doc)
    dumped = json.dumps(redacted, ensure_ascii=False)
    if contains_secret(dumped):
        redacted["reasons"] = ["verdict redacted because a secret-like substring was detected"]
        redacted["verdict"] = "fail"
    return redacted


def write_disk(path: Path, payload: Any) -> None:
    text = dumps_redacted(payload)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text + ("\n" if not text.endswith("\n") else ""), encoding="utf-8")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Paired-eval @live vs @canary on identical fixtures. Quality is a floor: "
            "a token or speed win with quality regression is fail."
        ),
        epilog=HELP_EPILOG,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--skill-guid", required=True)
    parser.add_argument("--live", type=int, required=True, help="Live skill version")
    parser.add_argument("--canary", type=int, required=True, help="Canary skill version")
    parser.add_argument(
        "--fixtures", required=True, help="Fixtures JSONL (input + expected per line)"
    )
    parser.add_argument(
        "--judge", choices=("jev", "deterministic", "none"), default="deterministic"
    )
    parser.add_argument("--min-samples", type=int, default=None)
    parser.add_argument("--min-token-reduction", type=float, default=None)
    parser.add_argument("--min-speed-improvement", type=float, default=None)
    parser.add_argument("--quality-floor", type=float, default=None)
    parser.add_argument(
        "--host-llm",
        default=None,
        help="Host LLM command template (stdin prompt, stdout response)",
    )
    parser.add_argument("--output-json", action="store_true", help="Emit verdict JSON on stdout")
    parser.add_argument(
        "--assertions",
        default=None,
        help="Deterministic assertion file (regex list or JSON Schema)",
    )
    parser.add_argument("--live-dir", default=None, help="Staged @live skill directory")
    parser.add_argument("--canary-dir", default=None, help="Staged @canary skill directory")
    parser.add_argument(
        "--staged-root", default=".botz/staged", help="Root for .botz/staged/<guid>@vN"
    )
    parser.add_argument("--live-sha256", default=None, help="Expected SHA-256 of live SKILL.md")
    parser.add_argument(
        "--canary-sha256", default=None, help="Expected SHA-256 of canary SKILL.md"
    )
    parser.add_argument("--skill-dir", default=None, help="Parent skill dir for requires preflight")
    parser.add_argument("--timeout", type=float, default=120.0, help="Host LLM timeout seconds")
    parser.add_argument(
        "--verdict-out", default=None, help="Optional path to write redacted verdict JSON"
    )
    parser.add_argument("--log-out", default=None, help="Optional path to write redacted run log")
    return parser


def run_paired_eval(args: argparse.Namespace) -> dict[str, Any]:
    thresholds = resolve_thresholds(args)
    judge_mode, _warning = resolve_judge_mode(args.judge)
    staged_root = Path(args.staged_root)
    live_dir, live_body = stage_variant(
        guid=args.skill_guid,
        version=args.live,
        explicit_dir=Path(args.live_dir) if args.live_dir else None,
        staged_root=staged_root,
        expected_sha256=args.live_sha256,
    )
    canary_dir, canary_body = stage_variant(
        guid=args.skill_guid,
        version=args.canary,
        explicit_dir=Path(args.canary_dir) if args.canary_dir else None,
        staged_root=staged_root,
        expected_sha256=args.canary_sha256,
    )
    skill_dir = Path(args.skill_dir) if args.skill_dir else Path(__file__).resolve().parents[1]
    preflight(host_llm=args.host_llm, skill_dir=skill_dir, skill_body=live_body)

    fixtures = load_fixtures(Path(args.fixtures))
    assertions = load_assertions(Path(args.assertions) if args.assertions else None)
    live_runs: list[dict[str, Any]] = []
    canary_runs: list[dict[str, Any]] = []
    log_rows: list[dict[str, Any]] = []

    for fixture in fixtures:
        for variant, body, bucket in (
            ("live", live_body, live_runs),
            ("canary", canary_body, canary_runs),
        ):
            prompt = build_prompt(body, fixture["input"])
            result = invoke_host_llm(args.host_llm, prompt, args.timeout)
            quality = grade(
                mode=judge_mode,
                response=result["response"],
                fixture_input=fixture["input"],
                expected=fixture["expected"],
                assertions=assertions,
                timeout_s=min(30.0, args.timeout),
            )
            row = {
                "fixture_id": fixture["id"],
                "variant": variant,
                "tokens_in": result["tokens_in"],
                "tokens_out": result["tokens_out"],
                "tokens_total": result["tokens_total"],
                "tokens_source": result["tokens_source"],
                "wall_ms": result["wall_ms"],
                "outcome": result["outcome"],
                "quality": quality,
            }
            bucket.append(row)
            log_rows.append(redact_value(row))

    verdict = build_verdict(
        skill_guid=args.skill_guid,
        live_version=args.live,
        canary_version=args.canary,
        live_runs=live_runs,
        canary_runs=canary_runs,
        thresholds=thresholds,
        judge=judge_mode,
    )
    if args.verdict_out:
        write_disk(Path(args.verdict_out), verdict)
    if args.log_out:
        write_disk(Path(args.log_out), log_rows)
    return verdict


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        verdict = run_paired_eval(args)
    except (FileNotFoundError, ValueError) as exc:
        print(redact_text(str(exc)), file=sys.stderr)
        return 2
    if args.output_json:
        print(json.dumps(verdict, ensure_ascii=False, indent=2))
    else:
        print(
            f"verdict={verdict['verdict']} fixtures={verdict['fixture_count']} "
            f"live_tokens={verdict['live']['avg_tokens']:.2f} "
            f"canary_tokens={verdict['canary']['avg_tokens']:.2f} "
            f"live_quality={verdict['live']['avg_quality']:.3f} "
            f"canary_quality={verdict['canary']['avg_quality']:.3f}"
        )
        for reason in verdict["reasons"]:
            print(f"reason: {reason}")
    return 0 if verdict["verdict"] == "pass" else 1


if __name__ == "__main__":
    raise SystemExit(main())
