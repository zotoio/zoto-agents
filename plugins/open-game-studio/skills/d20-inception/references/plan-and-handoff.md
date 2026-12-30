# Plan approval and handoff

Use when: getting plan approval, then handing off to `/z-spec-create` and `/z-spec-execute`.

## Plan approval

Before `/z-spec-create`, obtain explicit user approval of `artifacts/d20-inception-plan.md` (`execution.requiresPlanApproval` in the template).

## Spec create, bind, execute

1. Write handoff JSON via `spec-inception-handoff` to `.zoto/spec-system/inception/d20-game-inception.handoff.json` (`--plan-approved`).
2. Run `/z-spec-create` with `@artifacts/d20-inception-brief.md` and `@.zoto/spec-system/inception/d20-game-inception.handoff.json`.
3. As soon as the spec folder exists under the workspace `specsDir`, bind inception to **that spec only**:

```bash
node <specPluginRoot>/scripts/spec-run.mjs spec-inception-bind -- \
  --handoff .zoto/spec-system/inception/d20-game-inception.handoff.json \
  --spec-dir <specsDir>/<yyyymmdd>-<game-slug>
```

`<specPluginRoot>` is `pluginRoot` (or the installed path) in the JSON from `scripts/ensure-spec-system.mjs`.

4. After the spec is **Ready for Review**, run `/z-spec-execute` on that spec path. Template stages and checkpoints come from `{specDir}/.zoto/spec-system/inception.spec-binding.json`, even in a **new chat or session** without re-attaching the handoff file.
