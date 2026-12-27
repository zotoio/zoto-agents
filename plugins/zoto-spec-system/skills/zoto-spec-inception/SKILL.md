---
name: zoto-spec-inception
description: Template-guided inception interview with adaptive branches, save/resume, plan approval, spec creation, and execution handoff. Consuming plugins supply YAML templates. Use node scripts/spec-run.mjs for CLIs in game repos without pnpm.
---

# Spec System — template-guided inception

Generic engine for **interview → captured brief → approved plan → spec creation → spec execution**. Domain content stays in the template YAML (for example D20 `d20-game-inception`).

## Preconditions

1. **`.zoto/spec-system/config.yml`** exists (`/z-spec-init` if missing).
2. **Template path** is provided (absolute or repo-relative).
3. Probe / install (official source only):

```bash
node <pluginRoot>/scripts/spec-run.mjs spec-plugin-probe -- --required <minVersion>
```

If status is not `ok`, install or upgrade automatically:

```bash
node <pluginRoot>/scripts/spec-run.mjs spec-plugin-install -- --required <minVersion>
```

When the plugin is missing entirely, consuming wrappers (for example D20 `ensure-spec-system.mjs`) download **https://github.com/zotoio/zoto-agents** at a pinned release tag, install into the host-local plugins folder (`~/.cursor/plugins/local/zoto-spec-system` for Cursor, `~/.codex/plugins/local/...` for Codex, Claude registration when present), then require a **host reload** when `reloadRequired` is true.

`<minVersion>` comes from the template's `minSpecSystemVersion`.

## CLI runner (fresh game workspaces)

Do **not** require `pnpm` in the game repo. Always prefer:

```bash
node <pluginRoot>/scripts/spec-run.mjs <script-base> -- [args]
```

Scripts: `spec-plugin-probe`, `spec-plugin-install`, `spec-template-validate`, `spec-inception-plan`, `spec-inception-handoff`, `spec-inception-bind`.

## Workflow

### Progress (mandatory)

Use `TodoWrite` for: probe/install, validate template, plan interview, capture answers, write artifacts, plan approval, spec handoff, execution handoff.

### Step 1 — Validate template

```bash
node <pluginRoot>/scripts/spec-run.mjs spec-template-validate -- --template <template.yml>
```

### Step 2 — Plan interview (deterministic)

```bash
node <pluginRoot>/scripts/spec-run.mjs spec-inception-plan -- \
  --template <template.yml> \
  --brief "<seed>" \
  [--resume] [--save-session] [--session-file path]
```

Parse JSON: `tier`, `coverage`, `questions`, `followUpCount`, `sessionFile`.

Re-run with:

```json
{
  "captured": { "pitch_sentence": "..." },
  "answeredQuestionIds": ["pitch_core"],
  "answersByQuestionId": { "pitch_core": "user answer text" }
}
```

Use **`captureAs`** fields from the template so follow-up answers stay in separate brief fields (do not overwrite parent fields). After each answer, replan with `--answers-json` so **answer-triggered follow-ups** enqueue. Save with `--save-session` for **save/resume**.

For a **detailed user brief**, read it for meaning first, map content into `captured` fields (the planner also runs sentence-level `extractBriefFieldsFromText`), then run `spec-inception-plan` again before asking questions.

### Step 3 — Interview (adaptive branches)

- Ask one `askQuestion` per queued question (parent + follow-ups).
- Follow-ups appear based on brief signals, captured field patterns, and complexity tier (`followUpCount` > 0 for complex briefs).
- Subagents return `needs_user_input` instead of `askQuestion`.

### Step 4 — Write artifacts

Write under the game workspace:

- `plan.briefArtifact`
- `plan.planArtifact` (includes execution stages when `execution.enabled`)

### Step 5 — Plan approval (mandatory when `execution.requiresPlanApproval`)

Use `askQuestion` before any `/z-spec-create` invocation. Only continue when the user approves the plan.

### Step 6 — Handoff record

```bash
node <pluginRoot>/scripts/spec-run.mjs spec-inception-handoff -- \
  --template <template.yml> \
  --tier <tier> \
  --answers-json '<captured fields>' \
  --plan-approved \
  --out .zoto/spec-system/inception/<template-id>.handoff.json
```

Or use `persistence.handoffRecord` from the template when set.

### Step 7 — Spec creation

Run **`plan.handoffCommand`** (usually `/z-spec-create`) with `@briefArtifact` and:

```markdown
REQUIREMENTS_GATE: satisfied

Gathered requirements:
- (bullets from captured brief)

Inception handoff: @.zoto/spec-system/inception/<id>.handoff.json
```

When `execution.createGuidance.generatorPreamble` is present, prepend it to the generator prompt.

Immediately after the spec directory is created, **bind** the handoff to that spec (required for automatic execution guidance in later sessions):

```bash
node <pluginRoot>/scripts/spec-run.mjs spec-inception-bind -- \
  --handoff .zoto/spec-system/inception/<template-id>.handoff.json \
  --spec-dir <specsDir>/<yyyymmdd>-<feature>
```

### Step 8 — Spec execution

After the spec is **Ready for Review** and the user approves execution, run **`plan.executionHandoffCommand`** (usually `/z-spec-execute`) targeting **only that spec directory**. The executor loads `inception.spec-binding.json` from inside the spec — **no handoff `@` required** in a new session. Follow bound `executeGuidance` stages, skills, and verification checkpoints.

## Plugin installation

Official source: **https://github.com/zotoio/zoto-agents** (plugin `zoto-spec-system`), pinned to at least `minSpecSystemVersion` / release tag `v0.10.0+`. Installs are written to host-local plugin paths; existing marketplace/cache copies are not deleted (local install is preferred by probe when newer).

## Related

- `/z-spec-inception` — command entry
- `zoto-create-spec` / `zoto-execute-spec` — post-handoff workflows
- Template schema: `templates/schema/inception-template.schema.json`