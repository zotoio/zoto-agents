# Paired-eval scripts

These stdlib-only scripts ship with `botz-optimize-skills`. Run them with
`python3 scripts/<name>.py` (or `uv run` when a PEP 723 header is present).
They execute on the client, outside the botz-mcp server process.

## Why this exists

Repeated skill and MCP use burns tokens and wall time. The paired-eval harness
runs identical fixtures against `@live` and `@canary` on the host LLM and emits
a verdict. Quality is a **floor**: a token or speed win with a quality
regression is `fail`.

## `resolve-fixtures.py`

Resolves fixtures in priority order:

1. Local traces under project `.botz/traces/` and user-dir logs
   (`BOTZ_USER_LOG_DIR`, `$XDG_STATE_HOME/botz/logs`, `~/.botz/logs`), filtered
   by `--skill-guid`. Replay uses the already-redacted `summary` only — never
   raw `args` bodies. When the args summary is redacted beyond usefulness, the
   helper falls back to `description`.
2. User-supplied JSONL via `--fixtures`.
3. The skill's own `evals/` directory.

Does **not** call `metrics_session_report`. Writes fixture JSONL to stdout.

```bash
python3 scripts/resolve-fixtures.py --skill-guid <guid> > fixtures.jsonl
```

## `paired-eval.py`

```bash
python3 scripts/paired-eval.py \
  --skill-guid <guid> --live 1 --canary 2 \
  --fixtures fixtures.jsonl \
  --host-llm "cursor-agent --stdin" \
  --judge deterministic --output-json
```

Stage both versions first with `skill_resources_get` and SHA-256 verify
(see `skills/botz-mcp/SKILL.md`), into `.botz/staged/<guid>@v<version>/` or
`--live-dir` / `--canary-dir`.

### Host LLM contract

`--host-llm` is a command template, for example `cursor-agent --stdin`,
`claude-code --stdin`, or a stdin-piped Python one-liner. The harness writes
the prompt (skill body + fixture input) to the command's stdin and parses
stdout as the response.

Optional trailing sentinel (host token counts):

```text
# tokens: {"in": 120, "out": 45}
```

If the sentinel is absent, tokens are estimated as `ceil(len/4)` (plugin trace
approximator). `tokens_source` is `host` or `estimate`.

### Judges

| `--judge` | Behaviour |
|-----------|-----------|
| `jev` | POST to `https://api.typesafe.ai/v1/systemone` using DEFAULT_ASSERTIONS from `src/botz_mcp/genai/jev.py`. `JEV_API_KEY` from the environment only. Missing key → warn and fall back to `deterministic`. |
| `deterministic` | User assertion file (`--assertions`): JSON regex list or JSON Schema. If omitted, expected-substring / non-empty checks apply. |
| `none` | Skip quality grading (CI smoke). Does not open a network socket. |

### Verdict

`--output-json` prints the verdict document validated by
`assets/paired-eval-verdict.schema.json`. Pass requires quality parity (floor)
**and** ≥30% fewer tokens **or** ≥30% faster wall time **and**
`fixture_count >= min_samples` (defaults; env `BOTZ_OPT_*` and CLI flags
override). The live skill text is never included in the verdict.

### Secret safety

`_redact.py` ports the plugin capture redaction rules. Fixtures, verdicts, and
logs are redacted before any disk write.

### Preflight

Honours the parent skill `requires` block (`bins`, `env`, `packages`) and fails
fast if the `--host-llm` binary is missing.
