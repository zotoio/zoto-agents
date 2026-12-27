---
name: z-spec-inception
description: Template-guided inception interview that captures a brief and plan, then hands off to spec creation.
---

# z-spec-inception

Run a **template-guided inception**: validate a consuming plugin's YAML template, adapt interview depth to project complexity, capture answers, write brief/plan artifacts, then continue into `/z-spec-create`.

## Usage

```
/z-spec-inception --template path/to/template.yml
/z-spec-inception --template path/to/template.yml "detailed user brief"
/z-spec-inception --template path/to/template.yml @notes.md
```

## Instructions

### Preconditions

If **`.zoto/spec-system/config.yml`** is missing, abort with *Run `/z-spec-init` first.*

### Required arguments

- **`--template <path>`** — inception template YAML (`spec-inception-template/v1`). Reject invocations without it.

### Optional brief

- Trailing `$ARGUMENTS` after the template path, or an `@file`, seed the interview. The engine asks only about **gaps** (see `zoto-spec-inception`).

### Execution

1. Load and follow **`zoto-spec-inception`**.
2. Resolve the installed plugin root via `scripts/spec-plugin-probe.ts` using the template's `minSpecSystemVersion`.
3. Use **`askQuestion`** for every interactive choice (never free-form Yes/No prompts).
4. After artifacts are written, offer **`askQuestion`** to launch **`/z-spec-create`** with the captured brief.

## Related

- Skill: `zoto-spec-inception`
- `/z-spec-create`, `/z-spec-init`