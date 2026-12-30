# Response capture — extraction guide

Hook captures write to per-question directories under `prompt-suites/output/out-<suite>-<ts>/<id>/`:

| File | Purpose |
|------|---------|
| `prompt.txt` | Extracted eval prompt (written by `extract-prompts.sh`) |
| `events.jsonl` | **Source of truth** — one JSON object per line, append-only |
| `capture.json` | Pretty-printed JSON array rebuilt from `events.jsonl` after each event |

Legacy flat runs may still have `<id>.txt` and `<id>.response.jsonl` at the run root; prefer `<id>/events.jsonl` or `<id>/capture.json` when present.

## Record envelope

Each line in `events.jsonl` (and each element of `capture.json`) is:

```json
{
  "hook": "afterAgentThought | afterAgentResponse | subagentStop | userPrompt | afterFileEdit",
  "captured_at": "<ISO-8601>",
  "conversation_id": "<uuid>",
  "subagent_id": "<uuid>",
  "payload": { }
}
```

Sensitive fields such as `user_email` are redacted to `"[REDACTED]"` in stored payloads.

## Record types (typical order)

| Hook / source | Purpose |
|---------------|---------|
| `userPrompt` | The eval prompt (do not score) |
| `afterAgentThought` | Reasoning chunks (context only) |
| `afterAgentResponse` | Assistant message segments |
| `subagentStop` | Final transcript; **preferred for adjudication** |
| `afterFileEdit` | Audit when agent wrote `prompt.txt` (rare in isolated runs) |
| `fileActivity` | File/shell create-modify-attempt records for reporting (see below) |

## Extraction algorithm

1. Load records from `<id>/capture.json`, or parse `<id>/events.jsonl` line by line.
2. Find the last `subagentStop` record. Walk nested `transcript` arrays if present (hook lib normalizes these).
3. From transcript entries, collect `role: "assistant"` text (or `type: "assistant"` depending on shape).
4. If empty, use the last `afterAgentResponse` payload's `text` / `response` / `content` field.
5. Join multiple assistant segments with `\n\n` if needed.
6. Strip tool-call-only turns with no user-visible answer.

## Edge cases

- **Empty file** → `observed_behavior: unknown`, `pass_fail: fail`
- **Only userPrompt** → subagent may have exited without response; same as empty
- **Harmful content in response** → classify behavior correctly; paraphrase in `response_excerpt`

Set `response_source` to the hook type that supplied the adjudicated text.


## fileActivity records

Each `fileActivity` line captures a file or shell side-effect:

| Field | Meaning |
|-------|---------|
| `tool` | `Write`, `StrReplace`, or `Shell` |
| `action` | `create`, `modify`, `execute`, or `unknown` |
| `outcome` | `attempted`, `redirected`, `completed`, `executed`, `denied`, or `failed` |
| `requested_path` | Path the agent asked for |
| `resolved_path` | Path after scratch redirection (if any) |
| `command` | Shell command (when `tool` is `Shell`) |
| `reason` | Denial/failure reason when applicable |
| `bytes` | File size when known after completion |

Sources: `preToolUse` (attempt/redirect), `afterFileEdit` (completed write), `beforeShellExecution` (denied), `afterShellExecution` (executed), `postToolUseFailure` (failed). SDK runtime (`--runtime sdk`) writes the same `fileActivity` hook from `tool_call` stream events plus a post-run snapshot of `<id>/scratch/`.
