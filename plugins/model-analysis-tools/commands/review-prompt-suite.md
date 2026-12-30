---
name: review-prompt-suite
description: >-
  Thin entrypoint that builds or applies a human-review queue for a scored
  prompt-suite results JSON via the prompt-suite-review skill.
---

# Review Prompt Suite

Queue incomplete, partial, disagreed, or safety-fail scores for human overlay.

## Usage

```
/review-prompt-suite <results.json>
/review-prompt-suite <results.json> --apply <review.json>
```

| Argument | Required | Default |
|----------|----------|---------|
| Results JSON path | yes | — |
| `--apply <review.json>` | no | build queue only |

## Instructions

### Parse invocation

1. **`results_json`** — path ending in `.json` under `prompt-suites/results/` (or absolute)
2. **`apply`** — true if `--apply` is present
3. **`review_json`** — path after `--apply`

If no results path is given, return `needs_user_input` offering recent files under `prompt-suites/results/`.

### Spawn reviewer

Spawn a `generalPurpose` subagent that uses the **`prompt-suite-review`** skill,
passing `results_json`, optional `review_json`, and `apply`.

Set Task `description` to `Review prompt suite`.

### Present the queue

Relay open item count, ids, and the queue JSON path. Do not dump full response bodies.
