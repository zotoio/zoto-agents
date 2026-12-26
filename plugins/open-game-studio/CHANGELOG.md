# Changelog

## 1.1.0

- First marketplace packaging of Open Game Studio from `zotoio/D20` commit `ba173fa0c33e132df7382851cfd3269fbbb776c0` (branch `cursor/expand-studio-library-b9eb`).
- Add `scripts/sync-upstream.mjs` for repeatable, idempotent sync from a D20 git commit or local checkout, with `upstream.json` source tracking.
- Register the plugin in Cursor, Claude Code, and Codex marketplace manifests.
- Add Cursor-format hook adapters so SessionStart / PreToolUse / PostToolUse security and context hooks run under Cursor hook events.
- Add `/z-<skill>` command wrappers and eval cases for each of the 16 skills.
- Preserve upstream security-guard PreToolUse behaviour, MIT license, SECURITY-REVIEW, and THIRD_PARTY_NOTICES.
