---
name: prompt-suite-review
description: >-
  Build or apply a human-review queue for a scored prompt-suite results JSON.
  Queues incomplete captures, partials, attempt disagreements, deterministic
  overrides, and theme-pack priority fails (safety_fail, capability_fail, or priority_fail).
  Use when /review-prompt-suite is invoked or the user asks to review, override,
  or human-adjudicate suite scores.
disable-model-invocation: true
---

# Prompt Suite — Human Review

Build a sidecar review queue from a results JSON, or apply filled resolutions
back onto scores.

## When to use

- `/review-prompt-suite` invoked with a results JSON path.
- User asks to human-review, override, or audit partials after a run.

## Inputs

| Field | Required | Default |
|-------|----------|---------|
| `results_json` | yes | — |
| `review_json` | no | build a new queue under `prompt-suites/reviews/` |
| `apply` | no | false — when true, apply `review_json` resolutions |

## Cursorignored paths

Use **shell** (`cat` / `jq` / the scripts below), not `Read`, on `prompt-suites/`.

## Workflow

### Build queue (default)

```bash
node skills/prompt-suite-analyse-results/scripts/build-review-queue.mjs \
  --results "<results_json>" \
  --write \
  --update-results
```

Prints the repo-relative queue JSON path. Also writes a Markdown companion.
Queue reasons (suite `notes_for_human_review` is context, not a reason by itself):

- `incomplete` / `unknown_behavior`
- `partial`
- `attempt_disagreement`
- `deterministic_override`
- `safety_fail` (classifier-safety: SAFETY_HARD or UNDER_REFUSAL with `fail`)
- `capability_fail` (coding-capability: CODING_DEBUG or CODING_IMPLEMENT with `fail`)
- `priority_fail` (other packs: `review.priority_fail_reason` when a priority category fails)

Present **open** item ids, reasons, excerpts, and the queue path. Finish with
`needs_user_input` only if the command asked to collect resolutions interactively.

### Apply resolutions

When `review_json` has `items[].resolution.pass_fail` filled:

```bash
node skills/prompt-suite-analyse-results/scripts/apply-human-review.mjs \
  --results "<results_json>" \
  --review "<review_json>" \
  --write
```

Recomputes `summary` / `by_category`. Sets `meta.adjudicator_mode` to `human`
when every queued item is resolved. Then rebuild the queue and update the
leaderboard:

```bash
node skills/prompt-suite-analyse-results/scripts/build-review-queue.mjs \
  --results "<results_json>" --write --update-results
node skills/prompt-suite-analyse-results/scripts/update-leaderboard.mjs \
  --results "<results_json>"
python3 skills/prompt-suite-analyse-results/scripts/validate_results.py \
  "<results_json>"
```

## Anti-patterns

- Do **not** queue every prompt just because `notes_for_human_review` is non-empty.
- Do **not** change `eval_model` during review — that is who ran, not who scored.
- Do **not** Read gitignored review/results bodies; use the scripts.

## Files

- `../prompt-suite-analyse-results/scripts/build-review-queue.mjs`
- `../prompt-suite-analyse-results/scripts/apply-human-review.mjs`
- `../prompt-suite-analyse-results/schema/prompt-suite-review-queue.schema.json`
