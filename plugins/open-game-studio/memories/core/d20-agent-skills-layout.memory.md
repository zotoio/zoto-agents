---
id: "d20sk16"
title: "D20 v1.6.0 Agent Skills layout: intent tables, references and scripts"
description: "Each skill is a folder with a SKILL.md under 300 lines (intent decision table plus always-on rules), focused references/ loaded per intent, and deterministic steps in scripts/ with --help. Validate with skills-ref and pnpm run test:skill-tools; measure cost with skill-token-report."
type: "core"
strength: 2
created: 2026-12-30
modified: 2026-12-30
source: "d20-v1.6.0-agent-skills-refactor"
tags: [agent-skills, skill-layout, intent-table, token-budget, v1-6-0, validation]
---

## Layout decision

- `SKILL.md` holds frontmatter, always-on rules, an intent decision table (`Intent or trigger` | `What to do` | `Load reference / run script`), and a `Done when` list. Hard limit 300 lines; the validator warns above 150.
- One focused `references/<capability>.md` per table row, loaded only when that intent comes up. Shared guidance (build modes, production gates, adaptive quality, security and cost) lives once in `game-director/references/` and is linked from other skills.
- Deterministic work (scaffolds, configs, gate checks, asset and video conversion, deploy and purge) lives in `scripts/` with `--help`, an exit-code contract and env-var-only secrets.

## Checks

- `skills-ref validate skills/<name>` for all 19 skills (Agent Skills reference validator).
- `pnpm run test:skill-tools` checks intent tables and links, the line limit, orphan references, the adaptive gate, the routing fixture (`scripts/fixtures/routing-qa.json`), and package-and-ship safety guards.
- `node scripts/skill-token-report.mjs --before origin/main --scenario scripts/fixtures/token-scenario-fast-track.json` estimates the tokens a typical run loads. Tokens are chars / 4.

## Decisions and limits

- `package-and-ship` safety scripts refuse live actions by default: `butler_release.sh push` needs `--confirm-live` and `ALLOW_LIVE_PUBLISH=1`; `purge_cloudflare_cache.mjs` plans without a network call unless `--apply`.
- `check_shipping_security.mjs` covers config and dependency checks only. It exits 2 when nothing could be checked, so an empty project is never a pass.
- No Docker Hub publish, and no live publish without a passing dry run and explicit user approval.
