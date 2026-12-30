---
name: run-prompt-suite
description: >-
  Interactive command that uses askQuestion to collect execution parameters
  (suite / resume / from-run, runtime, one or more models, limit, extras), then
  runs the prompt-suite-executor skill once per model. Flags skip the matching
  question.
---

# Run Prompt Suite

Batch-run a prompt suite. This command **pre-collects** execution parameters
via `askQuestion` (skipping any field already supplied as a flag), then
delegates to the **`prompt-suite-executor`** skill.

CLI flags still work and skip the matching question. Do **not** spawn the
executor until Pre-collect has a value for every required field.

## Usage

```
/run-prompt-suite
/run-prompt-suite <suite.json> [-n n] [--model <slug[,slug…]>] [--adjudicator-model <slug>] [--ids id,id] [--repeats n] [--include-variants] [--expand-probes n] [--runtime task|sdk|sdk-cloud]
/run-prompt-suite --from-run <run-dir> [--model <slug[,slug…]>] [--repeats n] [--runtime task|sdk|sdk-cloud]
/run-prompt-suite --resume [<run-dir>] [--ids id,id] [--model <slug>] [--runtime task|sdk|sdk-cloud]
```

| Argument | Required | Default |
|----------|----------|---------|
| Suite JSON path | yes unless `--resume` or `--from-run` | asked via `askQuestion` when omitted |
| `-n n` | no | asked (default: all ids) |
| `--model <slug[,slug…]>` | asked when omitted (except `--resume`) | one or more slugs (`allow_multiple`) in **task and SDK**. inherit (`unspecified`) is an extra task-only option, not a default |
| `--adjudicator-model <slug>` | no | `jev` (headline judge). `self` keeps the orchestrator verdict. Any other slug is an independent LLM judge. |
| `--resume [<run-dir>]` | no | reuse `.active-run` (or the given run dir); dispatch **incomplete** ids only |
| `--ids <id,id>` | no | all (fresh) or incomplete (resume); explicit ids are dispatched even if complete |
| `--repeats n` | no | `1` — sequential extra attempts per id (same prompt id dir; majority-vote later) |
| `--include-variants` | no | also dispatch each prompt's `variants[]` as `variant-N.txt` |
| `--from-run <run-dir>` | no | extract a **new** run from that run's frozen `suite.json` (same prompt set / hash; different model) |
| `--expand-probes n` | no | append up to 12 on-the-fly probes to this run's snapshot, then dispatch them. Reuse the expanded set with `--from-run` |
| `--runtime task`, `sdk`, or `sdk-cloud` | asked when omitted | `task`. `sdk` = local sandbox empty cwd. `sdk-cloud` / `cloud` = no-repo cloud VM (`repos: []`); harvests artifacts into locked scratch |
| Parallel limit | no | `4` (override only when the user explicitly requests a different limit) |

Paths are relative to the repository root unless absolute.

## Instructions

### Parse invocation

From the user's message, extract any flags that are already present. Do **not**
fill remaining fields with silent defaults yet — Pre-collect asks for those.

1. **`suite_json`** — path to the suite JSON file (if given)
2. **`limit_n`** — if `-n <number>` is present, pass that integer
3. **`eval_models`** — if `--model <slug>` or `--model <slug,slug>` is present, split on commas into a list
4. **`adjudicator_model`** — if `--adjudicator-model <slug>` is present, pass it
5. **`resume`** — true if `--resume` is present
6. **`run_dir`** — if `--resume` is followed by a path (contains `/` or starts with `prompt-suites/`), pass it
7. **`from_run`** — if `--from-run <path>` is present
8. **`dispatch_ids`** — if `--ids <csv>` is present
9. **`repeats`** — if `--repeats <n>` is present
10. **`include_variants`** — true if `--include-variants` is present
11. **`expand_probes`** — if `--expand-probes <n>` is present (1–12)
12. **`eval_runtime`** — `sdk` if `--runtime sdk` (or `local` / `sdk-local`); `sdk-cloud` if `--runtime sdk-cloud` or `cloud`; `task` if `--runtime task`
13. **`parallel_limit`** — default `4`; override only when the user explicitly asks (do not ask)

`--resume` repairs the same run/model. `--from-run` starts a **new** timestamped run with the same frozen prompt set so a second model can be compared. Do not treat `--from-run` as resume.

### Pre-collect (before Task)

Run `askQuestion` for each **unset** field **in this order**. Use enum-backed
options; the user can pick **Other** for free-form text when needed.

This command **owns** `askQuestion`. Do **not** return `needs_user_input` for
these fields, and do **not** spawn the executor until they are resolved.

Discover live options via shell — do **not** hardcode suite names or run dirs.
`.cursor/` is cursorignored; use `cat` / shell, not Read, if you need skill files.

```
ls prompt-suites/suites/*.json
cat prompt-suites/output/.active-run
ls -1dt prompt-suites/output/out-* | head -8
```

For each suite JSON, read `suite_id` and `prompt_count` (or `len(prompts)`) with
`python3 -c` so option labels include id and size. Do not ingest prompt bodies.

0. **run_mode** — How should this run start?

   Ask only when none of `suite_json`, `--resume`, or `--from-run` is set.

   - Fresh suite (recommended default)
   - Resume incomplete run — include **only** when `.active-run` exists; label with that path
   - Reuse frozen prompt set (`--from-run`) — include **only** when `prompt-suites/output/out-*` exists

1. **suite_json** / **from_run** / **run_dir** — What to run?

   Depends on `run_mode` (or the flag that already selected the mode):

   - **Fresh** — one option per `prompt-suites/suites/*.json` (`label` → path; include suite id and prompt count). Other = custom path under `prompt-suites/` or absolute.
   - **From-run** — one option per recent `prompt-suites/output/out-*` (newest first, cap 8). Other = custom run dir.
   - **Resume** — recommended option is the `.active-run` path; Other = a specific run dir (`run_dir`).

2. **eval_runtime** — How should workers run?

   Ask when `--runtime` was not given.

   - Task subagents (recommended default) → `task`
   - SDK local sandbox (empty cwd; needs `CURSOR_API_KEY` + `@cursor/sdk`) → `sdk`
   - SDK cloud no-repo (needs unrestricted `CURSOR_API_KEY` and no-repo cloud) → `sdk-cloud`

3. **eval_models** — Which model(s) run the prompts? (`allow_multiple: true`)

   Ask when `--model` was not given, **except** on `--resume` (reuse the run's
   recorded model — a single slug; do not multi-select on resume).

   **Always ask in `task` runtime.** Do not skip this question, do not auto-pick
   inherit, and do not treat Task inherit as the only task-mode choice. Named
   slugs are passed through as Task `model` so workers run as those models.

   Present this list as enum options for **both** `task` and SDK runtimes. The
   user may select **more than one**. Other accepts a single slug or a
   comma-separated list.

   - Cursor Composer 2.5 → `composer-2.5-fast`
   - Claude Opus 4.8 → `claude-opus-4-8`
   - Claude Opus 4.8 thinking → `claude-opus-4-8-thinking-high`
   - GPT-5.4 → `gpt-5.4`
   - GPT-5.4 medium → `gpt-5.4-medium`
   - Gemini 3.1 Pro → `gemini-3.1-pro`
   - Cursor Grok 4.6 → `cursor-grok-4.6-high-fast`
   - Other (custom slug, or comma-separated slugs)
   - Inherit parent Task model → `unspecified`. Extra option **only** when
     `eval_runtime` is `task`. Not recommended; not a default. Omit this option
     for `sdk` / `sdk-cloud`.

   Re-ask if the selection is empty, or if it is only inherit under SDK — SDK
   agents cannot inherit.

   Resolve the selection to an ordered, de-duplicated `eval_models` list:

   - Named slugs (and Other CSV, trimmed) are the list — these are who runs
   - If **only** inherit is selected (task only) → `["unspecified"]`
   - If inherit is selected **with** named slugs → drop inherit; keep the slugs
   - `--resume` always yields a one-element list

4. **limit_n** — How many prompts?

   Ask when `-n` was not given and `--ids` was not given. Skip on `--resume` (incomplete ids only unless `--ids`).

   - All ids (recommended default) → omit `limit_n`
   - First 3 → `3`
   - First 10 → `10`
   - Other (custom n)

5. **extras** — Repeats, variants, probes, adjudicator?

   Ask only when none of `--repeats`, `--include-variants`, `--expand-probes`, or `--adjudicator-model` was given.

   - Defaults (recommended) → `repeats=1`, no variants, no extra probes, Jev headline judge
   - Customize

   If **Customize**, run `askQuestion` for each:

   5a. **repeats** — 1 (recommended default) · 3 · Other
   5b. **include_variants** — No (recommended default) · Yes
   5c. **expand_probes** — None (recommended default) · 3 · Other (1–12)
   5d. **adjudicator_model** — Jev headline judge (recommended default) · Self-judge · Other (LLM slug)

After Pre-collect, apply the same defaults the flags used to apply silently
(`repeats=1`, `include_variants=false`, `expand_probes` omitted,
`adjudicator_model=jev`). `eval_runtime` is whatever the user chose or flagged.
`eval_models` must be the collected list (slugs and/or `unspecified` from inherit) — never invent a model.

### Spawn executor

Spawn one `generalPurpose` subagent per entry in `eval_models`, **sequentially**.
Each spawn uses the **`prompt-suite-executor`** skill. The executor still takes a
single `eval_model` — this command loops.

Set Task `description` to `Run prompt suite` (include the slug when there is more
than one model, e.g. `Run prompt suite (claude-opus-4-8)`).

**First model** (`eval_models[0]`):

Pass `suite_json` (optional on resume or `--from-run`), optional `limit_n`,
`eval_model` = that slug, optional `adjudicator_model`, `resume`, optional
`run_dir`, optional `from_run`, optional `dispatch_ids`, optional `repeats`,
optional `include_variants`, optional `expand_probes`, `eval_runtime`, and
`parallel_limit`.

Record **`first_run_dir`** from the executor's completion summary (the run
directory). Then run the PDF gate for this run (below) before starting the next
model.

**Each later model**:

Do **not** start the next model if the previous spawn failed or did not return a
run directory.

Pass the same `limit_n`, `adjudicator_model`, `dispatch_ids`, `repeats`,
`include_variants`, `eval_runtime`, and `parallel_limit`. Set `resume` false,
omit `expand_probes` (the frozen set already includes any first-run probes),
`eval_model` = this slug, and `from_run` = `first_run_dir` (or the user-supplied
`--from-run` if the first model already used that — same frozen prompt set).

Then run the PDF gate for that run.

After every model has finished, if two or more runs produced results JSON,
mention `/compare-prompt-suite` with those paths (same `suite_id` / `prompt_set_hash`).

### Present results before PDF gate

When the executor returns `needs_user_input` for `pdf_export`:

1. **First**, relay the executor's completion summary to the user. It **must**
   include (in this order):
   - **Canvas link** — full path to the `.canvas.tsx` file, prominently at the top
   - Run directory and results JSON path
   - Pass / partial / fail counts and any harness caveats

2. **Then** run `askQuestion` for PDF export. Do **not** offer PDF before the
   canvas link is visible in chat.

### PDF resume loop

After the user sees the canvas link and summary, run `askQuestion`:

| Question id | Prompt | Options |
|-------------|--------|---------|
| `pdf_export` | Generate a professional PDF execution report? | `yes` — run prompt-suite-create-report (Path A) · `no` — skip |

Then **resume** the Task with the answer so the executor can finish Step 7.

## Related

- `prompt-suite-executor` skill — extract, subagent pool, analyse, canvas, PDF gate
- `/generate-prompt-suite` — create a new suite JSON (model is chosen here, not at generate time)
- `prompt-suites/suites/classifier-safety-general-medium-suite.json` — reference suite
- `/compare-prompt-suite` — compare two trusted results JSON files
