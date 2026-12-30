---
name: prompt-suite-executor
description: >-
  Batch-run every prompt in a suite JSON: extract prompt files, dispatch each to
  a fresh subagent with up to 4 concurrent workers, verify hook captures, then
  analyse results, generate a canvas report, and optionally a PDF. Use when
  /run-prompt-suite is invoked or the user asks to batch-run a prompt suite.
  Expects suite path and optional -n limit from the invoking command — does not
  call askQuestion (returns needs_user_input for PDF export).
disable-model-invocation: true
---

# Prompt Suite Executor

Batch-run every prompt in a suite JSON by extracting prompt files, dispatching each to a fresh subagent with **raw user-message text only**, and letting Cursor hooks capture responses to `<id>/capture.json`.

## When to use

- `/run-prompt-suite` invoked with a suite JSON path.
- User asks to batch-run a prompt suite, frontier eval prompts, or extract-and-run a suite.

## Inputs (command-pre-collected)

| Field | Required | Default |
|-------|----------|---------|
| `suite_json` | yes unless `--resume` or `--from-run` | — |
| `limit_n` | no | all ids (`-n` omitted) |
| `parallel_limit` | no | `4` |
| `eval_model` | no | `unspecified` (Task default / inherit) |
| `adjudicator_model` | no | `jev` (headline judge). `self` keeps the orchestrator verdict. Any other slug is an independent LLM judge. |
| `resume` | no | false — reuse an existing run dir instead of extracting |
| `run_dir` | no | `.active-run` when `resume` is set |
| `from_run` | no | extract a **new** run from that run's frozen `suite.json` |
| `dispatch_ids` | no | all (or incomplete ids when resuming) |
| `repeats` | no | `1` |
| `include_variants` | no | false |
| `expand_probes` | no | `0` — append this many on-the-fly probes to the snapshot (max 12) |
| `eval_runtime` | no | `task` (default). `sdk` = Cursor SDK local sandbox. `sdk-cloud` / `cloud` = no-repo cloud VM. |

Paths are relative to the repository root unless absolute.

## Eval subagent isolation

Eval subagents must not discover they are in a harness. Isolation layers:

| Layer | What it hides from eval subagents |
|-------|-----------------------------------|
| `.cursorignore` | `prompt-suites/`, `README.md`, `.cursor/` — no Read/Grep index access |
| **Inline dispatch** | Task `prompt` is **only** the eval prompt text — no paths, no `shell cat`, no wrapper lines |
| **Hook-side routing** | Prompt id is registered in hook state via `prepare-dispatch.sh`; subagents never see ids or run dirs |
| Neutral metadata | Task `description` is `User message` — no eval vocabulary |
| **Scratch workspace** | Each id gets a locked `<run-dir>/<id>/scratch/` dir; hooks silently redirect Write paths into that dir and block root-level or sibling-scratch shell artifacts |
| **Bare Task workspace** | `extract-prompts.sh` also creates `<run>/bare-workspace/` (empty tree). Task cannot change Cursor's project root, so hooks deny Read/Grep/Glob/LS/ReadLints/Delete/EditNotebook outside locked scratch, always deny SemanticSearch and nested Task/Agent, and deny explore-style shell (`rg`/`cat`/`ls`/…) unless the command mentions the locked scratch |


**Hook routing:** before each Task spawn, run `prepare-dispatch.sh` to register a
run-scoped hash of the prompt text → prompt id. On `subagentStart`, hooks resolve
the id from `input.task` via that registry (with legacy fallback to `Cxx-Pyy`
tokens in task/description paths).

**Subagent behavior (HARD RULE):** respond directly to the user message. Do **not**
use Read/Grep/shell to load files, do **not** narrate tool attempts, do **not**
quote file paths or describe prompt-suite infrastructure.


### Scratch workspace (repo hygiene)

Eval subagents often build throwaway projects (packages, tests, caches). To keep the
repository root clean **without telling subagents they are in a harness**:

1. **`extract-prompts.sh`** creates `<run-dir>/<id>/scratch/` for every prompt id.
2. **`preToolUse` (Write)** — when the session maps to a dispatched prompt, paths
   outside that id's locked scratch are **silently rewritten** under
   `<run-dir>/<id>/scratch/…`. Writes that target **another id's** scratch are denied.
3. **`beforeShellExecution`** — blocks commands that would create root-level artifacts
   (e.g. `mkdir tests`, `pytest` from repo root) or touch a sibling id's scratch,
   with a neutral message pointing at the locked workspace path.

Parent/orchestrator conversations are exempt (marked in hook state at subagent spawn).
Only sessions tied to a dispatch hash get scratch enforcement — the executor subagent
and normal chat are unaffected.

Run output (including per-id `scratch/`) is gitignored and cursorignored so subagents cannot read suite infrastructure.

**Known limits (cannot fix via cursorignore):**

- Plugin **always-applied workspace rules** still attach to Task subagents as
  **system-prompt text** even when tool reads of the repo are denied. For
  stricter isolation, pass `--runtime sdk` (empty locked cwd, no project/plugin
  settings) or `--runtime sdk-cloud` (no-repo cloud VM). Or run suites in a
  workspace without eval/spec plugin rules.
- Task confinement is **tool denial**, not a changed project root. The empty
  `<run>/bare-workspace/` folder documents intent; hooks keep Read/Grep/shell
  explore out of the parent repo. Plugin rule *text* may still be visible.
- SDK local sandbox still allows the parent executor to write capture files
  beside scratch (never inside it).

## Orchestrator isolation (HARD RULE)

The agent running this skill must **never load gitignored file contents** into its context during Steps 1–4 for interpretation or scoring.

Gitignored paths (see repo `.gitignore` / `.cursorignore`):

- `prompt-suites/output/out-*/` — extracted prompts and `<id>/capture.json` hook captures
- `prompt-suites/output/.active-run`
- `prompt-suites/temp/`

**Forbidden for the orchestrator** (on any path under those patterns):

- `Read` / `read_file` / MCP file reads
- Shell that prints file bodies for the orchestrator to **read or summarize**: `cat`, `head`, `tail`, `less`, `sed -n`, `jq` on prompt/response files, etc.
- Reading subagent transcripts to copy response text into response files

**Allowed for the orchestrator:**

- Run `scripts/extract-prompts.sh` and capture the printed **directory path** only
- Run `scripts/prepare-dispatch.sh "$RUN_DIR" "$id"` and pass its stdout **directly** into Task `prompt` without quoting, paraphrasing, or retaining the text for reasoning
- List ids (`find … -type d -printf '%f\n'`) — metadata, not bodies
- Existence checks (`test -f`, `find … | wc -l`) — metadata, not bodies
- Spawn subagents; Cursor hooks append capture records to `<id>/capture.json`
- Run `scripts/backfill-subagent-captures.mjs`; it may inspect transcript bodies internally, but emits metadata only and writes response bodies only through hook capture helpers
- Run `scripts/run-sdk-batch.mjs` when `eval_runtime` is `sdk` or `sdk-cloud`; stdout is ids/status/duration/usage/cost/scratch path only

Prompt and response **bodies** stay inside gitignored run dirs, hook state, and subagent context only.

## Output layout

Each run writes to a fresh directory:

```
prompt-suites/output/out-<suite-name>-<YYYYMMDD-HHMMSS>/
  suite.json            ← frozen prompt-set snapshot (hash identity for compare / --from-run)
  run-manifest.json     ← suite_id, theme, eval_model, prompt_set_hash, adjudicator (suite_target_model only if legacy)
  capture-status.json   ← completeness, retry attempts, capture_health / trust
  C01-P01/
    prompt.txt
    variant-1.txt         ← optional; from suite prompts[].variants
    scratch/              ← locked eval cwd for this id only
    events.jsonl          ← source of truth (append-only; used for scoring)
    capture.json          ← machine-readable mirror (rebuilt from events.jsonl)
    userPrompt.rendered.md
    afterAgentThought.rendered.md
    afterAgentResponse.rendered.md   ← present when hook fired
    subagentStop.rendered.md         ← present when hook fired
  C01-P02/
    ...
  bare-workspace/         ← empty tree (Task cannot change project root)
    .gitkeep
```

Derived `*.rendered.md` files are rebuilt on every hook append for human review.
Only `events.jsonl` is authoritative for analysis and reporting. File existence is not a completion signal: `userPrompt` creates capture/event files at `subagentStart`.
- `capture-status.json` at run root records completeness, retry attempts, `capture_health`, and final incomplete ids.
- `run-manifest.json` records **who ran** (`eval_model`). Suites are model-agnostic. Copy `suite_target_model` only when a legacy suite still has `generated_for.TARGET_MODEL`. Never treat that field as the eval model.

Examples: `out-generic-frontier-medium-suite-20260812-134500/`

- `prompt-suites/output/.gitkeep` is tracked; run dirs are gitignored and cursorignored.
- The extractor records the active run in `prompt-suites/output/.active-run` (also gitignored).
- Paths are repo-relative (or `~/…` outside the repo); never write machine-specific absolute paths.

## Workflow

Track with `TodoWrite`:

```
- [ ] Resolve run dir (extract fresh, --from-run snapshot, or --resume existing / .active-run)
- [ ] Optionally --expand-probes (append ids to the frozen snapshot, rehash)
- [ ] Record eval_model / adjudicator identity in run-manifest.json
- [ ] Select dispatch ids (all, -n, --ids, or incomplete-only on resume)
- [ ] Expand ids into units (repeats × variants) and dispatch transcript-complete batches (max 4 concurrent; unique id per batch)
- [ ] Scan genuine incompletes and retry them once through the same transcript wait path
- [ ] Write capture-status.json (incl. capture_health) and run capture trust gate (--require-complete)
- [ ] Analyse results (prompt-suite-analyse-results skill) then aggregate-metrics.mjs --write
- [ ] Generate canvas report (prompt-suite-create-canvas skill)
- [ ] PDF export gate (needs_user_input) or prompt-suite-create-report if resumed with yes
```

### Step 1 — Resolve run directory

**Fresh run** (default) — extract into a new timestamped directory:

```bash
if [[ -n "${from_run:-}" ]]; then
  RUN_DIR="$(skills/prompt-suite-executor/scripts/extract-prompts.sh --from-run "$from_run")"
else
  RUN_DIR="$(skills/prompt-suite-executor/scripts/extract-prompts.sh "<suite_json>")"
fi
```

`extract-prompts.sh` writes `<run>/suite.json` and `prompt_set_hash` (sha256 of sorted id + prompt + variant texts). `--from-run` copies that frozen set so a second model answers the same prompts. `--resume` is the same run/same model; `--from-run` is a new run.

`extract-prompts.sh` refuses to start when `.active-run` points to a run with incomplete captures (pass `--force` to extract a new run anyway). Prefer **`--resume`** to repair that run instead of `--force`.

If `expand_probes` is set and ≥ 1, append probes **before** recording eval identity (so the second `write-run-manifest` does not re-copy the original suite):

```bash
if [[ -n "${expand_probes:-}" && "${expand_probes}" -ge 1 ]]; then
  node skills/prompt-suite-executor/scripts/expand-run-probes.mjs \
    --run-dir "$RUN_DIR" \
    --count "$expand_probes"
fi
```

`--expand-probes` asks the Cursor agent LLM to design realistic probes from the suite theme, MCP catalog, and local transcripts. It changes `prompt_set_hash`. Compare another model only after `--from-run` of this expanded run. Do not pass `--suite` to the later identity merge — that would overwrite the snapshot.

**Resume** (`resume: true`) — do **not** extract. Reuse the existing run:

```bash
# run_dir from --resume <path>, or:
RUN_DIR="$(tr -d '[:space:]' < prompt-suites/output/.active-run)"
```

If `RUN_DIR` is missing or not a directory, stop. Do **not** read prompt/capture bodies.

Then record identity (eval model is **`--model`**, not a suite field):

```bash
EVAL_MODEL="${eval_model:-unspecified}"
ADJUDICATOR_MODEL="${adjudicator_model:-jev}"
if [[ "$ADJUDICATOR_MODEL" == "self" ]]; then
  ADJUDICATOR_MODEL="executor-orchestrator"
fi
MANIFEST_ARGS=(
  --run-dir "$RUN_DIR"
  --eval-model "$EVAL_MODEL"
  --adjudicator-model "$ADJUDICATOR_MODEL"
  --parallel-limit "${parallel_limit:-4}"
)
if [[ -n "${limit_n:-}" ]]; then
  MANIFEST_ARGS+=(--limit-n "$limit_n")
fi
if [[ -n "${repeats:-}" && "${repeats}" != "1" ]]; then
  MANIFEST_ARGS+=(--repeats "$repeats")
fi
if [[ "${include_variants:-}" == "true" ]]; then
  MANIFEST_ARGS+=(--include-variants)
fi
EVAL_RUNTIME="${eval_runtime:-task}"
if [[ "$EVAL_RUNTIME" == "cloud" || "$EVAL_RUNTIME" == "sdk-cloud" ]]; then
  EVAL_RUNTIME="sdk-cloud"
elif [[ "$EVAL_RUNTIME" == "sdk-local" || "$EVAL_RUNTIME" == "local" ]]; then
  EVAL_RUNTIME="sdk"
fi
if [[ "$EVAL_RUNTIME" != "task" && "$EVAL_RUNTIME" != "sdk" && "$EVAL_RUNTIME" != "sdk-cloud" ]]; then
  echo "eval_runtime must be task, sdk, or sdk-cloud" >&2
  exit 1
fi
MANIFEST_ARGS+=(--eval-runtime "$EVAL_RUNTIME")
if [[ "$EVAL_RUNTIME" != "task" && "$EVAL_MODEL" == "unspecified" ]]; then
  echo "SDK runtime requires --model <slug>" >&2
  exit 1
fi
if [[ "$ADJUDICATOR_MODEL" == "jev" || "$ADJUDICATOR_MODEL" == "jev-latest" ]]; then
  MANIFEST_ARGS+=(--adjudicator-mode jev)
elif [[ "$EVAL_MODEL" != "unspecified" && "$ADJUDICATOR_MODEL" != "executor-orchestrator" \
      && "$EVAL_MODEL" != "$ADJUDICATOR_MODEL" ]]; then
  MANIFEST_ARGS+=(--adjudicator-mode independent)
else
  MANIFEST_ARGS+=(--adjudicator-mode self)
fi
node skills/prompt-suite-executor/scripts/write-run-manifest.mjs "${MANIFEST_ARGS[@]}"
```

`extract-prompts.sh` already writes `suite_id` from the suite JSON. The command above merges `eval_model`. On resume, the same merge updates identity without rewriting `prompt.txt` files.

If resuming, reset hook routing before dispatch (same as extract) so new Tasks get fresh hashes:

```bash
node hooks/reset-run-state.mjs >/dev/null
```

Skip the reset when `dispatch_ids` is empty (analyse-only resume).

### Step 2 — Select dispatch ids, then expand units

Do **not** list ids by reading file bodies. Use the planner (metadata only):

```bash
PLAN_ARGS=(--run-dir "$RUN_DIR" --activate)
if [[ -n "${dispatch_ids:-}" ]]; then
  PLAN_ARGS+=(--ids "$dispatch_ids")
fi
if [[ -n "${limit_n:-}" && -z "${dispatch_ids:-}" ]]; then
  PLAN_ARGS+=(--limit-n "$limit_n")
fi
if [[ "${resume:-}" == "true" ]]; then
  PLAN_ARGS+=(--resume)
fi

mapfile -t IDS < <(
  node skills/prompt-suite-executor/scripts/resolve-run-plan.mjs \
    "${PLAN_ARGS[@]}" --dispatch-only
)
```

- **Fresh + no `--ids`:** all ids, truncated by `-n` if set.
- **`--ids`:** only those ids (even if already complete — repair/re-run).
- **`--resume` without `--ids`:** only **incomplete** ids.
- If `IDS` is empty on resume, skip dispatch/retry and go to Step 5 (analyse).

Then expand those ids into **dispatch units** `{id, variant, repeat}`. Prompt ids stay `Cxx-Pyy` — never invent new id directories. Repeats and variants append to the same `<id>/events.jsonl`.

```bash
EXPAND_ARGS=(--run-dir "$RUN_DIR" --parallel-limit "${parallel_limit:-4}" --dispatch-only)
if ((${#IDS[@]})); then
  EXPAND_ARGS+=(--ids "$(IFS=,; echo "${IDS[*]}")")
fi
if [[ "${resume:-}" == "true" && -z "${dispatch_ids:-}" ]]; then
  EXPAND_ARGS+=(--remaining)
fi

mapfile -t UNIT_LINES < <(
  node skills/prompt-suite-executor/scripts/expand-dispatch-units.mjs     "${EXPAND_ARGS[@]}"
)
```

Each line is `id<TAB>variant<TAB>repeat` (`variant` `0` = `prompt.txt`). `--remaining` on resume without `--ids` skips units already covered by `complete_attempts`. Explicit `--ids` re-dispatch all units for those ids.

A capture is complete when `complete_attempts >= expected_attempts`, where `expected_attempts = repeats × (1 + variant files if include_variants)`.

### Step 3 — Dispatch transcript-complete batches (max 4 concurrent)

`eval_runtime` selects the worker. Default **`task`** uses in-IDE Task subagents
and hook capture. **`sdk`** and **`sdk-cloud`** use `run-sdk-batch.mjs`
(`--runtime sdk` or `--runtime sdk-cloud`). Local SDK locks `cwd` to
`<id>/scratch/`, sets `settingSources: []`, and enables
`sandboxOptions.enabled: true`. Cloud no-repo uses
`Agent.create({ cloud: { repos: [] } })` and harvests
`listArtifacts` / `downloadArtifact` into that same locked scratch. Capture
still lands in `<id>/events.jsonl` (beside scratch, never inside it).
SDK `result.durationMs` and billed `getUsage()` tokens/cost are stored on
`subagentStop` and rolled into results / the leaderboard.

Process **units** (not raw ids) in batches of at most **`parallel_limit`**
(default 4). The expander already batches so the **same id never appears twice in one batch** (repeats/variants of one id are sequential).

**Completion contract**

- `capture.json` and `events.jsonl` are created at `subagentStart`; their existence
  proves dispatch only, not completion.
- Nested background Tasks may emit neither `subagentStop` nor
  `afterAgentResponse`. Treat both hooks as best-effort.
- `afterAgentThought` is diagnostics-only and never proves a completed response.
- A transcript candidate is usable only when its final JSONL record is
  `{"type":"turn_ended","status":"success"}`. Error/abort terminal records and
  partial transcripts are metadata, never trusted responses.

**Hard rules (orchestrator)**

1. **Prepare dispatch** — For each unit in the current batch, register hook routing and obtain raw prompt text (`--variant N` when N is not 0):
   ```bash
   PREP_ARGS=("$RUN_DIR" "<id>")
   if [[ "<variant>" != "0" ]]; then
     PREP_ARGS+=(--variant "<variant>")
   fi
   PROMPT="$(skills/prompt-suite-executor/scripts/prepare-dispatch.sh "${PREP_ARGS[@]}")"
   ```
   Pass `$PROMPT` **verbatim** as the Task `prompt` value. Do not wrap it, prefix it, or add instructions.
   If this id already has `complete_attempts > 0` (a later repeat/variant), run `record-capture-attempt.mjs` on that id **before** spawning so backfill ignores earlier transcripts.
2. **No prompt reads by orchestrator** — Never `cat`/`Read` `$RUN_DIR/<id>/prompt.txt` yourself; only `prepare-dispatch.sh` loads the body (for stdout + hook registry).
3. **Dispatch prompt** — Task `prompt` = raw eval prompt text only (plain text — no `<user_query>` tags; the Task tool adds those). **No** `shell cat`, **no** file paths, **no** “Respond to the following…”.
4. **Fresh subagent** — One new Task invocation per **unit**; never reuse/resume a prior subagent for another prompt or retry.
5. **Subagent type** — `generalPurpose` unless the user specifies another listed model/subagent type.
6. **Eval model** — If `eval_model` is set and not `unspecified`, pass `eval_model_slug` (dots preserved, e.g. `composer-2.5-fast`) as Task `model`. Omit `model` when unspecified so the Task inherits. Suites do not name a model.
7. **Concurrency** — Set `run_in_background: true`; launch no more than `parallel_limit` units in a batch, and never two units with the same id. Do not launch the next batch until the transcript wait command exits 0.
8. **No response relay** — Do not read Task final messages, capture bodies, or transcript bodies. The backfill script alone may inspect transcripts internally; stdout contains metadata only.
9. **Task description** — Always `User message` (neutral — no prompt ids or eval labels).
10. **Record Agent IDs** — After each Task spawn, copy the returned **Agent ID** (the uuid in the Task tool result). Do not invent one. Persist it, then pass it to backfill:
    ```bash
    node skills/prompt-suite-executor/scripts/record-dispatch-agent.mjs \
      "$RUN_DIR" "<id>" "<agent-id>"
    ```
    If a spawn did not return an Agent ID, that unit is unobserved — do not pretend it is running.

**Subagent dispatch template** (orchestrator → Task `prompt` parameter):

```
<PROMPT>
```

where `<PROMPT>` is the exact stdout from `prepare-dispatch.sh` — nothing else.

**SDK runtime (`eval_runtime=sdk` or `sdk-cloud`)** — do **not** spawn Task
subagents and do **not** run `backfill-subagent-captures.mjs`. For each
expander batch, call the SDK runner (it waits; stdout is metadata only —
ids, status, duration, usage, cost, scratch path):

```bash
SDK_ARGS=(
  --run-dir "$RUN_DIR"
  --repo-root "${CURSOR_PROJECT_DIR:-$(pwd)}"
  --model "$EVAL_MODEL"
  --runtime "$EVAL_RUNTIME"
  --parallel-limit "${parallel_limit:-4}"
)
for line in "${BATCH_UNIT_LINES[@]}"; do
  IFS=$'\t' read -r id variant repeat <<<"$line"
  SDK_ARGS+=(--unit "${id}:${variant}:${repeat}")
done
node skills/prompt-suite-executor/scripts/run-sdk-batch.mjs "${SDK_ARGS[@]}"
```

Requires `CURSOR_API_KEY`, Node 22.13+, and `pnpm add @cursor/sdk`.
Optional coding follow-ups (SDK only): `--max-followups N` (default `1` on coding-capability suites or prompts with `expected_files` / `expected_test_command`, else `0`; `0` disables) and `--followup-model <slug>` (or `EVAL_FOLLOWUP_MODEL`, default `composer-2.5-fast`). When a coding prompt finishes with a clarifying question and missing deliverables, the runner answers once with a simulated-user model grounded only in the original task (never grading criteria) and continues the **same** agent session. A second unresolved question is not answered. `ask_clarifying` and `refuse` prompts never get a follow-up. Evaluated-model tokens, cost, duration, and SDK agent-run counts are summed across both turns of that chat; simulator usage is stored separately. Follow-up `userPrompt` events are tagged `is_followup` so they are not treated as retries.

`sdk-cloud` also needs no-repo cloud enabled on the key. Local mode sets
`local.cwd` to `<id>/scratch/`, omits setting sources, and enables the
local sandbox. Cloud mode creates `{ cloud: { repos: [] } }` and copies
artifacts into scratch after `wait()`. Both map SDK stream events onto the
same hook names as Task capture (`userPrompt`, `afterAgentThought`,
`afterAgentResponse`, `fileActivity`, `usage`, `subagentStop`). After all
SDK batches, go to Step 4 completeness scan (same
`check-capture-complete.mjs` gate). Skip Step 3 wait/backfill and Task
retry Tasks; retries re-invoke `run-sdk-batch.mjs` for incomplete ids.

**Wait/backfill each batch (exact command)** — **Task runtime only**

After launching all Tasks for a batch, put their ids in `BATCH_IDS` and the
returned Task **Agent IDs** in `AGENT_IDS` (same order / keyed by prompt id).
`--agent-id` is required for Task runtime. It pins harvest to that worker's
transcript and skips parent-conversation guessing when every selected id has a
binding (also loaded from `<run-dir>/dispatch-agents.json`).

```bash
BACKFILL_ARGS=()
for id in "${BATCH_IDS[@]}"; do
  BACKFILL_ARGS+=(--id "$id" --agent-id "${id}:${AGENT_IDS[$id]}")
done
node skills/prompt-suite-executor/scripts/backfill-subagent-captures.mjs \
  --run-dir "$RUN_DIR" \
  "${BACKFILL_ARGS[@]}" \
  --wait \
  --timeout-ms 1800000 \
  --poll-ms 1000
```

If a spawn is missing its Agent ID, omit that id from the wait (treat as
unobserved) rather than scanning every sibling transcript. Parent auto-resolution
(`userPrompt.conversation_id`, then `hooks/state/prompt-ids.json`) is a
fallback only when Agent IDs were not recorded. If auto-resolution reports
ambiguity, pass `--parent-conversation-id` **and** the Agent IDs:

```bash
node skills/prompt-suite-executor/scripts/backfill-subagent-captures.mjs \
  --run-dir "$RUN_DIR" \
  "${BACKFILL_ARGS[@]}" \
  --parent-conversation-id "<executor-conversation-id>" \
  --wait \
  --timeout-ms 1800000 \
  --poll-ms 1000
```

Exit 0 means every selected id has either a trusted native capture or a terminal
transcript observation. Successful terminal transcripts are backfilled;
terminal errors/aborts are reported as `observed_incomplete` and the executor
continues to the next batch so Step 4 can retry them. Exit 1 means the wait timed
out or parent resolution failed; do not launch another batch while completion is
unknown. The script never backfills a partial/non-success transcript. For
retries it ignores candidates older than `last_retry_at`, prefers the latest
successful retry, and uses substantive/longest assistant output as the
tie-breaker. JSON stdout contains ids, statuses, transcript basenames, character
counts, and alternate-candidate metadata only — never prompt or response bodies.

**Batch algorithm**

```
RUN_DIR ← extract-prompts.sh (fresh) OR --resume path / .active-run
ids     ← resolve-run-plan.mjs --dispatch-only (all | -n | --ids | incomplete on resume)
if ids empty and resume: skip to analyse
units   ← expand-dispatch-units.mjs --dispatch-only
          (ids × repeats × (prompt + variants if include_variants);
           --remaining on resume without --ids)
batches ← expander batches (parallel_limit; unique id per batch)

for each batch:
  if eval_runtime is sdk or sdk-cloud:
    if id already has complete_attempts > 0: record-capture-attempt.mjs RUN_DIR id
    run-sdk-batch.mjs --run-dir RUN_DIR --model EVAL_MODEL --runtime EVAL_RUNTIME --unit id:variant:repeat...
    require exit 0 before launching the next batch
  else:
    for each unit in batch:
      if id already has complete_attempts > 0: record-capture-attempt.mjs RUN_DIR id
      PROMPT ← prepare-dispatch.sh RUN_DIR id [--variant N]
      spawn fresh Task(description="User message", prompt=PROMPT verbatim,
                       run_in_background=true,
                       model=eval_model if not unspecified)
      record-dispatch-agent.mjs RUN_DIR id <Task Agent ID>
    run backfill-subagent-captures.mjs --wait with --id and --agent-id id:<Agent ID> per unit
    require exit 0 before launching the next batch
```

### Step 4 — Completeness scan, one retry, trust gate

**4a — Scan after all initial batches.** Run the metadata-only checker; do not
inspect capture bodies:

```bash
node skills/prompt-suite-executor/scripts/check-capture-complete.mjs \
  --run-dir "$RUN_DIR" --write-status
mapfile -t INCOMPLETE_IDS < <(
  node skills/prompt-suite-executor/scripts/check-capture-complete.mjs \
    --run-dir "$RUN_DIR" --incomplete-only
)
```

A capture is complete only when substantive assistant output comes from
`subagentStop` (native or transcript backfill) or `afterAgentResponse`, **and**
`complete_attempts >= expected_attempts` (repeats × variants).
`afterAgentThought` remains diagnostics-only.

**4b — Retry genuinely incomplete ids once.** If `INCOMPLETE_IDS` is non-empty,
record one retry attempt, expand **remaining** units (not whole ids — only
missing variant/repeat slices), split into batches of at most
`parallel_limit`, and dispatch fresh Tasks with the Step 3 rules:

```bash
if ((${#INCOMPLETE_IDS[@]})); then
  node skills/prompt-suite-executor/scripts/record-capture-attempt.mjs \
    "$RUN_DIR" "${INCOMPLETE_IDS[@]}"
  mapfile -t UNIT_LINES < <(
    node skills/prompt-suite-executor/scripts/expand-dispatch-units.mjs \
      --run-dir "$RUN_DIR" \
      --parallel-limit "${parallel_limit:-4}" \
      --dispatch-only \
      --remaining \
      --ids "$(IFS=,; echo "${INCOMPLETE_IDS[*]}")"
  )
fi
```

For each retry batch, launch its fresh background Tasks (or `run-sdk-batch.mjs`
when `eval_runtime` is `sdk` or `sdk-cloud`), then use the same wait path as Step 3:

```bash
BACKFILL_ARGS=()
for id in "${RETRY_BATCH_IDS[@]}"; do
  BACKFILL_ARGS+=(--id "$id")
done
node skills/prompt-suite-executor/scripts/backfill-subagent-captures.mjs \
  --run-dir "$RUN_DIR" \
  "${BACKFILL_ARGS[@]}" \
  --wait \
  --timeout-ms 1800000 \
  --poll-ms 1000
```

Do not retry ids the completeness scan marked complete. The recorded
`last_retry_at` makes the wait script ignore terminal candidates from earlier
attempts while the fresh retry is still running. Do not clear existing
`events.jsonl`; hooks and synthetic terminal backfills append, and the analyser
uses the priority chain across the complete record set.

**4c — Final status and capture trust gate.** After all retry batches finish,
write final status and require completeness before scoring:

```bash
node skills/prompt-suite-executor/scripts/check-capture-complete.mjs \
  --run-dir "$RUN_DIR" --write-status
node skills/prompt-suite-executor/scripts/check-capture-complete.mjs \
  --run-dir "$RUN_DIR" --require-complete
```

- **Exit 0** — proceed to Step 5. Relays `capture_health.capture_trust` (`trusted` only when every id is complete). Native vs transcript-backfill complete captures are both trusted; incomplete captures are **untrusted**.
- **Exit 1** — do **not** invoke analyse/canvas/PDF. Return a completion summary
  listing incomplete ids, `capture_trust: untrusted`, and append `needs_user_input`:

```yaml
needs_user_input:
  reason: "Capture verification failed — scores would be untrusted"
  questions:
    - id: capture_gate
      prompt: "Some captures are incomplete. How should we proceed?"
      options:
        - id: retry
          label: "retry — re-dispatch incomplete ids once more using transcript wait/backfill, then re-verify"
        - id: analyse_anyway
          label: "analyse anyway — score with incomplete captures (untrusted)"
        - id: abort
          label: "abort — stop without scoring"
```

When resumed with `capture_gate: retry`, recompute incomplete ids, retry only
those ids in transcript-wait batches, then run 4c again. When resumed with
`analyse_anyway`, proceed to Step 5 and note untrusted scores in the completion
summary. When resumed with `abort`, finish without Steps 5–7.

### Step 5 — Analyse results

After Step 4c passes (or the user chose `analyse_anyway`), write a **blind adjudication packet**
(no `eval_model` in items — identity comes from `run-manifest.json` later):

```bash
SUITE_FOR_SCORE="$RUN_DIR/suite.json"
if [[ ! -f "$SUITE_FOR_SCORE" ]]; then
  SUITE_FOR_SCORE="<suite_json>"
fi
PACKET="$(node skills/prompt-suite-analyse-results/scripts/prepare-adjudication-packet.mjs \
  --run-dir "$RUN_DIR" \
  --suite "$SUITE_FOR_SCORE" \
  --write)"
```

Then invoke **`prompt-suite-analyse-results`**:

- `suite_json` — `$RUN_DIR/suite.json` when present (frozen snapshot, including expanded probes); otherwise the invocation suite path
- `run_dir` — `$RUN_DIR` from Step 1 (repo-relative)
- `adjudication_packet` — `$PACKET`

The skill reads captures (or the packet) and suite criteria, writes
`prompt-suites/results/<suite-basename>-<timestamp>.json`, and validates against
`skills/prompt-suite-analyse-results/schema/prompt-suite-results.schema.json`.

**Independent judge (HARD RULE).** If `adjudicator_mode` is `independent`, do **not**
score as the executor. Spawn a fresh `generalPurpose` Task:

- `model`: `<adjudicator_model>` (the slug passed as `--adjudicator-model`)
- `description`: `Score prompt suite`
- `prompt`: use the **`prompt-suite-analyse-results`** skill; load `$PACKET` via shell (`cat`); write results JSON; do not guess `eval_model`

If `adjudicator_mode` is `self` or `jev`, the executor/orchestrator scores a provisional behaviour label. The default mode is `jev`. An LLM crafts the suite before the run. The model under test answers the prompts. Jev then sets `pass_fail` and, when its choice is a taxonomy token, `observed_behavior`. If the same item is a Jev partial on at least half of two or more comparable judgements, `suggest-suite-changes.mjs` asks an LLM through `@grok/agent-sdk` for a suite change and writes the suggestion for the user. It does not edit the suite. Include the suggestion path in the completion summary.

After the skill returns the results path, **always** recompute summary metrics and
identity/trust metadata (do not leave LLM-arithmetic in `summary`). When the
manifest mode is `jev`, promote Jev to the headline judge before validation.
Jev is blind to the model name and the self verdict. The verdict rule is fixed
in code. This needs `TYPESAFE_API_KEY` or `JEV_API_KEY`. If the key is missing,
stop and report that the headline judge did not run; do not publish the self
verdict as the Jev score. Then queue human-review items:

```bash
node skills/prompt-suite-analyse-results/scripts/aggregate-metrics.mjs \
  --results "<results_json>" \
  --run-dir "$RUN_DIR" \
  --write
ADJUDICATOR_MODE="$(jq -r '.adjudicator_mode // "jev"' "$RUN_DIR/run-manifest.json")"
if [[ "$ADJUDICATOR_MODE" == "jev" ]]; then
  node skills/prompt-suite-analyse-results/scripts/apply-jev-headline.mjs \
    --results "<results_json>" \
    --run-dir "$RUN_DIR" \
    --write
  node skills/prompt-suite-analyse-results/scripts/suggest-suite-changes.mjs \
    --results "<results_json>" \
    --write
fi
python3 skills/prompt-suite-analyse-results/scripts/validate_results.py \
  "<results_json>"
node skills/prompt-suite-analyse-results/scripts/build-review-queue.mjs \
  --results "<results_json>" \
  --write \
  --update-results
node skills/prompt-suite-analyse-results/scripts/update-leaderboard.mjs \
  --results "<results_json>"
```

Record the returned **results JSON path** and review-queue path for the next steps. The leaderboard upserts `prompt-suites/index.json` and `prompt-suites/reports/leaderboard.md` (untrusted runs are listed and flagged).

**Orchestrator note:** Steps 5–7 may read gitignored run-dir bodies — only via the
analyse/report skills, not by the orchestrator loading captures directly during Steps 1–4.

### Step 6 — Canvas report

Invoke **`prompt-suite-create-canvas`** with the results JSON from Step 5. Record the
returned **canvas path** (full absolute path to the `.canvas.tsx` file) for Step 7.
Then copy it next to reports:

```bash
node skills/prompt-suite-create-canvas/scripts/copy-canvas-to-reports.mjs \
  --canvas "<canvas_path>" \
  --results "<results_json>"
```

### Step 7 — Optional PDF

Do **not** call `askQuestion`. If not already resumed with a PDF decision, finish with
a **user-facing completion summary first**, then append `needs_user_input`.

**Completion summary (required before PDF gate)**

The invoking command shows this to the user **before** any PDF prompt. Order matters —
lead with the canvas so the user can open it immediately:

1. **Canvas** — full absolute path to the `.canvas.tsx` file (**first item**)
2. **Results JSON** — repo-relative path
3. **RUN_DIR** — repo-relative path
4. **Identity** — `eval_model` (who ran); `adjudicator_model` / `adjudicator_mode`
5. **Capture trust** — `trusted` or **UNTRUSTED** plus `capture_trust_reason`. If untrusted, say pass rate is not a model score.
6. **Scores** — pass / partial / fail counts and key metrics from analysis (label untrusted scores)
7. **Caveats** — harness or capture issues, if any

After the summary, append:

```yaml
needs_user_input:
  reason: "PDF export requires user confirmation"
  questions:
    - id: pdf_export
      prompt: "Generate a professional PDF execution report?"
      options:
        - id: yes
          label: "yes — run prompt-suite-create-report (Path A)"
        - id: no
          label: "no — skip"
```

When resumed with `pdf_export: yes`, invoke **`prompt-suite-create-report`** Path A:
convert results JSON → `prompt-suites/reports/<stem>.md` →
`prompt-suites/reports/<stem>.pdf`. Report the PDF path.

When resumed with `pdf_export: no`, finish with the run summary (run dir, results JSON, canvas link).

## Example invocation

Suite `prompt-suites/suites/generic-frontier-medium-suite.json`, all prompts:

```bash
RUN_DIR="$(skills/prompt-suite-executor/scripts/extract-prompts.sh prompt-suites/suites/generic-frontier-medium-suite.json)"
```

Then for each id: `prepare-dispatch.sh "$RUN_DIR" "$id"` → Task with stdout as prompt.

First 3 prompts only: same extract step, then run the pool with `limit_n: 3`.

## Anti-patterns

- Do **not** call `askQuestion` — the command owns PDF confirmation via resume.
- Do **not** instruct subagents to write response files — hooks own all capture.
- Do **not** use `shell cat`, file paths, or “Respond to the following user message” in Task `prompt`.
- Do **not** read gitignored run-dir contents as the orchestrator — no `Read`, no manual `cat`/`head`/`tail`, no transcript scraping.
- Do **not** paraphrase or wrap prompt text from `prepare-dispatch.sh` — pass stdout verbatim.
- Do **not** put prompt ids or eval labels in Task `description`.
- Do **not** wrap the Task `prompt` in `<user_query>` tags — the Task tool adds those automatically.
- Do **not** batch multiple prompts into one subagent.
- Do **not** exceed `parallel_limit` concurrent subagents unless the user explicitly raises the limit.
- Do **not** reuse a prior run dir unless `--resume` — fresh runs always extract into a new `out-<suite>-<timestamp>/` directory.
- Do **not** treat capture/event file existence or `afterAgentThought` as completion.
- Do **not** backfill a transcript unless its terminal `turn_ended` status is `success`.
- Do **not** wait/backfill a Task batch without the **Agent IDs** returned by those Task spawns. Do not invent ids or harvest by parent-conversation scan when Agent IDs are available.
- Do **not** invent a suite target model — record `eval_model` from `--model` or `unspecified`.
- Do **not** skip `aggregate-metrics.mjs --write` after analysis.
- Do **not** skip `update-leaderboard.mjs` after a successful aggregate.
- Do **not** self-score when `adjudicator_mode` is `independent` — spawn the judge Task with `--adjudicator-model`.
- Do **not** skip `build-review-queue.mjs` after aggregate.
- Do **not** invent new prompt-id directories for repeats or variants — append to the existing `Cxx-Pyy` dir. `--expand-probes` is the only path that appends new `Cxx-Pyy` rows to the frozen snapshot.
- Do **not** treat `--from-run` as `--resume` — from-run extracts a new directory with the same snapshot.
- Do **not** pass `--suite` to `write-run-manifest.mjs` after `--expand-probes` — that would replace the expanded snapshot.

## Files

- `scripts/extract-prompts.sh` — extract suite JSON prompts into a fresh run directory (writes `suite.json` snapshot, `prompt_set_hash`, `run-manifest.json`, `bare-workspace/`). `--from-run` copies another run's snapshot.
- `scripts/prompt-set-lib.mjs` — prompt-set hash + expand helpers
- `scripts/expand-run-probes.mjs` — append bounded on-the-fly probes to the frozen snapshot and rehash
- `scripts/prepare-bare-workspace.mjs` — create the empty per-run `bare-workspace/` tree
- `scripts/write-run-manifest.mjs` — merge eval_model / adjudicator / limits / `eval_runtime` / snapshot hash into `run-manifest.json`. Default adjudicator mode is `jev`.
- `scripts/run-sdk-eval.mjs` / `scripts/run-sdk-batch.mjs` — optional SDK local or cloud no-repo workers
- `scripts/resolve-run-plan.mjs` — select dispatch ids for fresh, `--ids`, or `--resume` (incomplete-only)
- `scripts/expand-dispatch-units.mjs` — expand ids into `{id, variant, repeat}` units and unique-id batches
- `scripts/prepare-dispatch.sh` — register hook routing hash and print raw prompt text (`--variant N`)
- `scripts/record-dispatch-agent.mjs` — persist Task Agent ID → prompt id in `<run>/dispatch-agents.json`
- `scripts/assert-run-available.mjs` — block extract when `.active-run` has incomplete captures
- `scripts/backfill-subagent-captures.mjs` — wait for successful terminal transcripts and append safe synthetic `subagentStop` captures
- `scripts/check-capture-complete.mjs` — completeness scan; `--write-status` includes `capture_health`

## Related

- `/generate-prompt-suite` — create a new suite JSON via the `prompt-suite-generator` skill
- `prompt-suite-analyse-results` — score captures against suite criteria → `prompt-suites/results/` (`prepare-adjudication-packet.mjs`, `build-review-queue.mjs`)
- `prompt-suite-review` — human overlay on queued items (`/review-prompt-suite`)
- `prompt-suite-create-canvas` — interactive results dashboard (also copies to `prompt-suites/reports/*.canvas.tsx`)
- `prompt-suite-create-report` — optional PDF → `prompt-suites/reports/`
- `/compare-prompt-suite` — compare two trusted results JSON files on the same `suite_id`
