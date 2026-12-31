# Plugin trace hooks

Repeated skill and MCP use burns tokens and wall time. This loop measures that
cost and later offers an eval-proven cheaper skill at equal or higher quality.
Quality is a floor: a cheaper or faster skill is useful only when it does not
regress quality.

These hooks **passively record** every MCP tool call the agent makes, so later
analyse / paired-eval / canary steps can rank skills by tokens, wall time, and
outcome. Default capture is **local only**. After paired-eval passes and the
user opts in, `canary-steer.mjs` splits real-session skill loads 50/50 between
`@live` and `@canary` for a bounded sample window.

## Why Node `.mjs`

The recorder and flush scripts are Node ESM (`.mjs`). Cursor plugin hosts already
run Node for sibling hooks, and `node` is the portable runtime across the
plugin's Cursor, Claude Code, and Codex install paths. A POSIX `.sh` wrapper
would still need a JSON parser; Node is the host-portable form.

## Lifecycle (Cursor event names)

Cursor-format hooks apply **only in Cursor**. Claude Code and Codex do not fire
these Cursor hook events. Mapping below is documentary.

| Stage | Cursor event | Script | What happens |
| --- | --- | --- | --- |
| Canary steer | `beforeMCPExecution` | `canary-steer.mjs` | If `.botz/canary/<guid>.json` is active, assign or reuse the session cohort and stash rewritten skill-load args |
| Canary rewrite | `preToolUse` | `canary-steer.mjs` | Apply `updated_input` so the outgoing `skill_get` / `skill_get_compressed` / `skill_resources_get` call pins `@live` or `@canary` |
| Capture | `afterMCPExecution` | `record-tool-call.mjs` | Derive one event from the hook payload; copy `cohort` from `.botz/.canary-active.json` when present |
| Local persist | `afterMCPExecution` (same event) | `record-tool-call.mjs` | Dual-write one JSONL line to the project cache **and** the user-dir partition |
| Sink select | `afterMCPExecution` / `sessionEnd` | `sink-lib.mjs` | Choose local vs remote sinks; never block the session |
| Consolidate | `sessionEnd` | `flush-session.mjs` | Read the session's local events and write a local summary; remote flush only if the signed gate passes; clear `.botz/.canary-active.json` |
| Session-end nudge | `sessionEnd` (after flush) | `nudge-session-end.mjs` | Count this session's skill loads; emit an advisory token/speed notice when any skill guid meets `BOTZ_OPT_NUDGE_LOADS` (default 5) |
| Session-start nudge | `sessionStart` | `nudge-session-start.mjs` | Roll up local traces for the trailing 7 days; emit an advisory notice when any skill guid meets `BOTZ_OPT_NUDGE_WEEKLY` (default 15); debounce via `.botz/nudges.json` |

Claude Code equivalents (not registered; Claude does not load `hooks/hooks.json`):

- Capture / persist ≈ Claude `PostToolUse` for MCP tools
- Consolidate ≈ Claude `Stop` or session-end equivalent when the host provides one
- Nudge ≈ Claude session-start / stop equivalents when the host provides them
- Canary steer ≈ Claude `PreToolUse` for MCP skill-load tools when the host
  exposes a rewrite field; otherwise use the skill-side fallback below

Codex does not load Cursor `hooks/hooks.json` and does not fire
`afterMCPExecution`, `sessionEnd`, `sessionStart`, or `beforeMCPExecution`.
No Codex mapping is registered. Until a real mapping exists, Codex sessions
do not capture traces through these hooks.

The real Cursor pre-MCP event is `beforeMCPExecution`. Do not register
`beforeToolCall`; that name is not a Cursor hook event.

## Canary A/B steer lifecycle

The hook is **inert** unless the optimisation workflow has already written
`.botz/canary/<guid>.json` after paired-eval passed **and** the user affirmed
the A/B start. The hook never creates that file.

Cohort file schema:

```json
{
  "skill_guid": "...",
  "skill_name": "optional-slug-for-matching",
  "live_version": 2,
  "canary_version": 3,
  "started_at": 1767110400.0,
  "sample_target": 20,
  "sessions": {
    "<session-id>": { "cohort": "live", "assigned_at": 1767110400.1, "events": 1 }
  },
  "state": "active"
}
```

`state` is `active` | `completed` | `aborted`. Optional `skill_name` lets the
hook match loads that pass a slug instead of the permanent guid.

Assignment is client-side and deterministic:
`cohort = (hash(session_id) % 2 == 0) ? "live" : "canary"`. The same session
never flips cohort mid-window. Assignment is session-sticky: hash-mod-2 per
session is deterministic, and there is no cross-session leak path. A canary
variant cannot observe traffic assigned to the live cohort, and vice versa.
Only read-path skill loads are steered
(`skill_get`, `skill_get_compressed`, `skill_resources_get`). `skill_feedback`,
`skill_request`, and `skill_promote` are left untouched.

Rewrite rules (subtask 03 API):

- `live` cohort: pin `version=<live_version>` (`canary=false` on get tools)
- `canary` cohort: `canary=true` on `skill_get` / `skill_get_compressed`;
  `skill_resources_get` has no `canary` flag, so pin `version=<canary_version>`

On each **new** session assignment the hook appends one JSONL line to
`.botz/canary/<guid>.events.jsonl`: `{ts, session_id, cohort, event_count}`.

Auto-stop: when the sum of `sessions[*].events` reaches `sample_target`
(default 20, override `BOTZ_OPT_CANARY_SAMPLES`), the hook sets
`state: "completed"` and stops steering. Later loads resolve `@live` until the
user promotes or discards. Cursor fires both `beforeMCPExecution` and
`preToolUse` for one MCP skill load; the hook counts that pair as **one**
event so `sample_target` matches the intended number of loads. Abort with
`BOTZ_OPT_CANARY_ABORT=<guid>` (or the skill slug): the hook sets
`state: "aborted"` and leaves `@live` resolution untouched.

The cohort file is the authoritative A/B record for the promotion gate.
This hook only emits `cohort` tags on local traces. Promotion reads those
local traces (project + user-dir). Query `metrics_session_report` only after
authenticated remote ingest was explicitly enabled.

### Host rewrite fallback

Cursor `beforeMCPExecution` returns a permission decision (`permission`,
`user_message`, `agent_message`). It does not rewrite MCP `tool_input`.
Returning extra fields on that event can fail schema checks and block the
call, so `canary-steer.mjs` answers `{ "permission": "allow" }` there and
stashes the rewritten args in `.botz/.canary-active.json`.

Cursor `preToolUse` **does** accept `updated_input`. The plugin registers the
same script on `preToolUse` with matcher
`skill_get|skill_get_compressed|skill_resources_get` so all three skill-load
tools are rewritten when that event fires. The matcher is a JavaScript regex;
`skill_get` alone does not match `skill_resources_get`.

If a host lacks both a pre-MCP rewrite event and `preToolUse.updated_input`,
skill-side fallback: before `skill_get` / `skill_get_compressed` /
`skill_resources_get`, read `.botz/.canary-active.json` for the current
session and pass the stashed `rewritten` args (`version` or `canary=true`).
Do not invent other hook event names.

`sessionEnd` deletes `.botz/.canary-active.json`. Cohort files under
`.botz/canary/` stay until the user deletes them after promotion or discard.
`.gitignore` covers `.botz/`, `.botz/canary/`, and the stash file.

## Default sinks

Default path dual-writes the same redacted event (schema in
[`trace-schema.json`](trace-schema.json)):

```text
.botz/traces/<session-id>.jsonl
<user-log-root>/<project-id>/<session-id>.jsonl
```

Files are created with mode `0600`. Directories use `0700`. `.botz/` is
gitignored.

### User-dir root

| Env | Path |
| --- | --- |
| `BOTZ_USER_LOG_DIR` set | `$BOTZ_USER_LOG_DIR/<project-id>/` (overrides the others) |
| else `XDG_STATE_HOME` set | `$XDG_STATE_HOME/botz/logs/<project-id>/` |
| else | `~/.botz/logs/<project-id>/` |

`<project-id>` is the first 16 hex characters of SHA-256 over the resolved
project root. Filenames never include the absolute path.

Analyse / optimizer reads local stores first via
`node hooks/read-traces.mjs --project <dir> [--session <id>] [--all-projects]`.
Cross-project listing walks only directories owned by the current OS user.
`metrics_session_report` is used only after authenticated remote ingest was
explicitly enabled.

## Sink-selection decision table

`sink-lib.mjs` is shared by capture (`afterMCPExecution`) and flush
(`sessionEnd`). Capture dual-writes locally, then consults
`remoteWriteAllowed()` before any per-event `BOTZ_PLUGIN_TRACE_STREAM`
flush. Flush calls `selectSinks()` for ingest and hosted OTEL.

| Condition | Project cache | User-dir | Remote ingest | Hosted OTEL |
| --- | --- | --- | --- | --- |
| Default (no opt-in, no OTEL endpoint) | write | write | refuse | refuse |
| `BOTZ_METRICS_REMOTE_INGEST=true` or `BOTZ_PLUGIN_TRACE_STREAM=true`, missing/unsigned/expired/invalid credentials | write | write | refuse | refuse |
| Opt-in + signed credentials, MCP unreachable | write | write | refuse | refuse |
| Opt-in + access + signed credentials, MCP reachable | write | write | allow | only if OTEL also qualifies |
| OTEL endpoint set, credentials missing/unsigned | write | write | refuse | refuse (fallback user-dir) |
| OTEL endpoint set, signed credentials, probe timeout (~1.5s) or unreachable | write | write | refuse unless ingest also qualifies | refuse (fallback user-dir) |
| OTEL endpoint set, reachable, signed credentials | write | write | per ingest row | allow |

`BOTZ_PLUGIN_TRACE_STREAM=true` never bypasses the credential check.

Accepted credentials are the same data-plane secrets the server already uses:
MCP OAuth access token, a `BOTZ_AUTH_TOKENS` bearer, or an IAM `bzt_` / console
`bzs_` bearer. Present them as `BOTZ_AUTH_TOKEN`, `BOTZ_MCP_TOKEN`,
`BOTZ_IAM_TOKEN`, `BOTZ_OAUTH_ACCESS_TOKEN`, or `BOTZ_AUTH_TOKENS`. Tokens are
never written to user-dir logs, summaries, or OTEL payloads.

Default flush **does not** call `metrics_session_record`, **does not** post to
`mcp.botz.ai`, and **does not** export hosted OTEL.

## Nudge lifecycle

Nudges make the optimisation loop discoverable. They mention token and wall-time
cost and point at `/z-botz-optimize`. They are advisory only: they never call
`skill_evolve`, `skill_fork`, or `skill_request`, and confirmation is still
required before generate.

`sessionEnd` runs `nudge-session-end.mjs` **after** `flush-session.mjs`. The
hook reads the current session's local traces, counts skill-load tools
(`skill_get`, `skill_get_compressed`, `skill_resource_get`,
`skill_resources_get`, `skill_install`) per skill guid, and emits a notice
when `loads >= BOTZ_OPT_NUDGE_LOADS` (default 5):

> You used `{skill-name}` {N} times this session, costing about {tokens} tokens
> and {wall} ms. Run `/z-botz-optimize {skill-name}` to measure that cost and
> (after you confirm) consider an eval-proven cheaper version at equal or higher
> quality.

`sessionStart` runs `nudge-session-start.mjs`. It reads **local** user-dir logs
and project traces for the trailing 7 days and does **not** call
`metrics_session_report` by default. The rollup is cached in
`.botz/nudges-rollup.json` for 15 minutes. A notice fires when
`loads >= BOTZ_OPT_NUDGE_WEEKLY` (default 15), using the same token/speed
wording with a 7-day window. The same skill guid is not re-nudged more than
once per `BOTZ_OPT_NUDGE_DEBOUNCE_HOURS` (default 48). Last-nudge timestamps
live in `.botz/nudges.json`:

```json
{ "<skill_guid>": { "last_nudge_at": 1767110400.0, "times_nudged": 1 } }
```

Cursor `sessionEnd` currently logs hook stdout and does not display it, so the
session-end notice is also stashed in `.botz/nudges-pending.json` and surfaced
on the next `sessionStart` through `user_message` (and `additional_context`).
`sessionStart` returns `user_message` as the host notification channel.

Notices stay off when any of these is true:

- `BOTZ_OPT_NUDGE_DISABLED=true`
- `.botz/policy.json` sets `optimise_nudges: false`
- optimize steering sets `nudge_enable: false` (`~/.botz/optimize-steering.json`,
  then project `.botz/optimize-steering.json`; `BOTZ_OPT_STEERING_PATH` overrides
  those paths). Missing steering files leave nudges enabled.

Nudge hooks fail open: crashes, bad JSON, and disk errors exit 0 and print `{}`.

## Disable switch

Trace hooks are a no-op when either is true:

- `BOTZ_PLUGIN_TRACE_DISABLED=true`
- `.botz/policy.json` sets `trace: false`, `tracing: false`,
  `plugin_trace: false`, `plugin_trace_disabled: true`, or
  `tracing.enabled: false`

Nudge hooks use the switches in **Nudge lifecycle** above.

## Fail-open / fail-closed

- **Fail open** for the user session: hook crashes, bad JSON, disk errors, or a
  slow OTEL/MCP probe never block the agent. Scripts exit 0 and print `{}`.
  `hooks.json` sets `failClosed: false`. Probe timeout is 1.5s
  (`BOTZ_OTEL_PROBE_TIMEOUT_MS`).
- **Fail closed** for secret leakage: args/result bodies are redacted before
  write. If a secret pattern would still appear in the JSONL line, the event is
  dropped.
- **Fail closed** for unauthenticated remote export: unsigned, missing, expired,
  or invalid credentials keep capture local and refuse the remote write.

## Secret redaction

At capture time, before disk write, the recorder scrubs:

- `sk-…` API keys
- `ghp_…` (and other `gh[pousr]_`) GitHub tokens
- `bzt_…` Botz IAM tokens
- `bzp_…` Botz platform API keys
- `AKIA…` AWS access key ids
- `Bearer …` authorization values
- `crsr_…` Cursor API keys and PEM private-key blocks (superset of server
  `safety` redact patterns)
- secret assignments (`password` / `secret` / `api_key` / `access_token` /
  `client_secret`)
- any object value whose key matches `/secret|password|token|key|authorization/i`

Parity audit (subtask 13): plugin `SECRET_VALUE_PATTERNS` and leak-scan
patterns are a **strict superset** of `src/botz_mcp/safety/guards.py`.
The server previously knew `bzp_` (`botz_platform_key`) and
`secret_assignment` leak-scan labels that this helper did not. Those gaps
are closed here. Plugin extras kept on purpose: `crsr_`, and shorter
`sk-` / `bzt_` / `bzp_` bodies than the server minima.

Raw args/result bodies are **not** persisted. Each event stores `args_bytes`,
`result_bytes`, and a `summary` string of at most 160 characters with secrets
masked.

## Size caps, rotation, retention

- Per-event line ≤ 4 KB. Oversize events shrink `summary` and drop optional
  fields; if still over cap, the event is dropped.
- Per-session file ≤ 2 MB. When the next line would exceed the cap, the current
  file rotates to `<session-id>.jsonl.1`, previous `.1` becomes `.2`, and so on.
- After rotation the newest events stay in `<session-id>.jsonl`. If any file
  would still exceed 2 MB, oldest lines are discarded until it fits.
- User-dir retention defaults to 30 days (`BOTZ_TRACE_RETENTION_DAYS`). Files
  older than the cutoff in the current project partition are deleted. The same
  caps apply to the user-dir copy.

## Session id

`afterMCPExecution` payloads often omit `session_id`. Resolution order:

1. `session_id` on the payload (`sessionEnd` provides this)
2. `conversation_id` (stable Cursor conversation id)
3. `BOTZ_PLUGIN_SESSION_ID`
4. Mint a UUID on first fire and cache it in `.botz/.session-id`

## Token counts

When the host payload includes `tokens_in` / `tokens_out` (or `usage`), those
values are stored with `tokens_source: "host"`. Otherwise the recorder estimates
`ceil(len(str(args))/4)` and `ceil(len(str(result))/4)` and sets
`tokens_source: "estimate"`.

## Trace event schema

Canonical schema: [`trace-schema.json`](trace-schema.json) (JSON Schema draft-07).

| Field | Type | Notes |
| --- | --- | --- |
| `event_id` | ULID string | 26-char Crockford base32 |
| `ts` | number | Unix epoch seconds, 6 decimal places |
| `session_id` | string | See session id rules above |
| `tool` | string | e.g. `skill_get_compressed`, `skill_feedback`, `agent_get` |
| `skill_name` | string \| null | From args/result when present |
| `skill_version` | int \| string \| null | From args/result when present |
| `skill_guid` | string \| null | Permanent guid when present |
| `cohort` | `"live"` \| `"canary"` \| null | Filled from `.botz/.canary-active.json` while a canary A/B window is active for that skill |
| `wall_ms` | number | Hook `duration` when provided |
| `tokens_in` / `tokens_out` / `tokens_total` | int | Host or estimate |
| `tokens_source` | `"host"` \| `"estimate"` | How token counts were derived |
| `args_bytes` / `result_bytes` | int | Raw payload sizes; bodies are not stored |
| `outcome` | `"ok"` \| `"warn"` \| `"error"` | Derived from the tool result |
| `reason_code` | string | Optional |
| `summary` | string | Redacted, ≤160 chars |
| `mcp_server_name` | string \| null | mcp.json server key when present |

## Worked example

One recorded `skill_get_compressed` event and one `skill_feedback` event from
the same session (also in `tests/fixtures/trace-sample-events.json`):

```json
{"event_id":"01JABCDEFGHJKMNPQRSTVWXYZ0","ts":1767110400.123456,"session_id":"sess-example-01","tool":"skill_get_compressed","skill_name":"botz-mcp","skill_version":9,"skill_guid":"e15acdf95d3e485a93845e01468bb679","cohort":null,"wall_ms":42,"tokens_in":18,"tokens_out":220,"tokens_total":238,"tokens_source":"estimate","args_bytes":72,"result_bytes":880,"outcome":"ok","summary":"args={\"name\":\"botz-mcp\",\"version\":9} result={\"name\":\"botz-mcp\",\"version\":9}","mcp_server_name":"botz"}
{"event_id":"01JABCDEFGHJKMNPQRSTVWXYZ1","ts":1767110401.654321,"session_id":"sess-example-01","tool":"skill_feedback","skill_name":"botz-mcp","skill_version":9,"skill_guid":"e15acdf95d3e485a93845e01468bb679","cohort":null,"wall_ms":17,"tokens_in":24,"tokens_out":12,"tokens_total":36,"tokens_source":"estimate","args_bytes":96,"result_bytes":48,"outcome":"ok","reason_code":"accepted","summary":"args={\"name\":\"botz-mcp\",\"outcome\":\"worked\"} result={\"ok\":true}","mcp_server_name":"botz"}
```

Remote ingest, when later enabled, accepts the same fields and dedupes by
`(session_id, event_id)`.

## Registration

`hooks/hooks.json` registers `canary-steer.mjs` on Cursor `beforeMCPExecution`
and `preToolUse`, capture on `afterMCPExecution`, flush then
`nudge-session-end.mjs` on `sessionEnd`, and `nudge-session-start.mjs` on
`sessionStart`. Dialect manifests (`hooks` / `agents` keys) are owned by a later
plugin-conventions subtask. This tree does not change `mcp.json`.
