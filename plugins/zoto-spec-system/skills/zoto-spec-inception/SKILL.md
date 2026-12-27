---
name: zoto-spec-inception
description: Run a template-guided inception interview that captures a structured brief and plan, then hands off to /z-spec-create. Consuming plugins supply a YAML template; the host runs deterministic planning CLIs and uses askQuestion for gaps. Use when starting a spec-backed initiative with a domain template.
---

# Spec System — template-guided inception

Generic engine for **interview → captured brief → plan → spec handoff**. Domain specifics live in the template YAML supplied by the consuming plugin (for example D20's game inception template).

## Preconditions

1. **`.zoto/spec-system/config.yml`** exists (`/z-spec-init` if missing).
2. **Template path** is provided (absolute or repo-relative).
3. Run **`pnpm exec tsx <pluginRoot>/scripts/spec-plugin-probe.ts --required <minVersion>`** (substitute `minVersion` from the template's `minSpecSystemVersion`). If status is not `ok`, stop and follow **Plugin installation** below.

## Workflow

### Progress (mandatory)

Use `TodoWrite` for: probe plugin, validate template, plan interview, capture answers, write artifacts, handoff.

### Step 1 — Validate template (deterministic)

```bash
pnpm exec tsx <pluginRoot>/scripts/spec-template-validate.ts --template <template.yml>
```

Abort if `ok` is false.

### Step 2 — Seed brief

- If the user passed `$ARGUMENTS` or a detailed brief file, treat that as the seed text.
- Run planning CLI:

```bash
pnpm exec tsx <pluginRoot>/scripts/spec-inception-plan.ts \
  --template <template.yml> \
  --brief "<seed text>"
```

Parse JSON: `tier`, `coverage`, `questions`.

### Step 3 — Interview (adaptive)

- For each entry in `questions` (already tier-limited), ask **one** `askQuestion` at a time with 2–4 concrete options plus "Other".
- Map answers onto `mapsTo` brief field ids.
- If the user supplied a rich brief and `questions` is empty, confirm accuracy with a single `askQuestion` before writing artifacts.

Subagents must **not** call `askQuestion`; return `needs_user_input` per Spec System contract.

### Step 4 — Write artifacts

Write under the repository (paths from template `plan`):

- `plan.briefArtifact` — use `renderBriefMarkdown` content (assemble from captured fields + seed).
- `plan.planArtifact` — use `renderPlanMarkdown` content.

### Step 5 — Handoff

Present the plan summary and ask whether to run **`plan.handoffCommand`** (usually `/z-spec-create`) with:

- `@<briefArtifact>` reference, or
- quoted summary block labeled `REQUIREMENTS_GATE: satisfied`.

Continue into the normal spec-creation workflow without re-asking questions already captured unless the user edits the brief.

## Plugin installation

When `spec-plugin-probe` reports `missing` or `outdated`:

1. Tell the user you will install **Zoto Spec System** from **https://github.com/zotoio/zoto-agents** (official source only), pinned to at least the template's `minSpecSystemVersion`.
2. Recommended: `cursor plugin install zoto-spec-system` from the Cursor marketplace (sourced from zoto-agents).
3. Alternate: shallow clone `https://github.com/zotoio/zoto-agents.git` at tag `plugins/zoto-spec-system/v<version>` or `main`, then copy `plugins/zoto-spec-system/` into the host plugins directory.
4. After install, instruct a **host reload** (`reloadRequired: true` in probe JSON) before continuing.

## Related

- `/z-spec-inception` — command entry
- `zoto-create-spec` — post-handoff spec authoring
- Template schema: `templates/schema/inception-template.schema.json`