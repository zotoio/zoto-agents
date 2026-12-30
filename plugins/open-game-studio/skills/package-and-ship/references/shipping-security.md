# Shipping Security Scan

Use when: about to package, deploy or publish a game.

Script paths are relative to the `package-and-ship` skill folder. Run commands from the game project and prefix them with that folder.

## Run all of these

1. Secret scan: `pnpm run scan-secrets`.
2. Agent-surface scan: `pnpm run scan:agent-surface`.
3. Dependency audit: `pnpm audit`.
4. Static config checks: `scripts/check_shipping_security.mjs` on the game project.
5. Confirm a strict CSP (never `"csp": null`), loopback-only servers and zero `.ckpt`/`.pt`/`.bin` LoRAs.

The two `pnpm run scan...` commands are the D20 plugin's own `package.json` scripts. If the game project has no equivalent, say so in the report rather than counting the scan as passed.

Credential, licence and approval rules: `../../game-director/references/security-and-cost.md`. Version floors and why: `tauri-capacitor-butler.md`.

## Script

```bash
node scripts/check_shipping_security.mjs <project-dir> [--json] [--allow-live-reload]
```

Run `node scripts/check_shipping_security.mjs --help` for the check list. It exits 1 on any FAIL and 2 when nothing could be checked. This script covers config and dependency checks only; also run `pnpm run scan-secrets` and `pnpm run scan:agent-surface` in the plugin repo before release. A SKIP means the file was not there, so read the list and confirm nothing expected was skipped. A loose range such as `"2"` fails the Tauri floor unless `Cargo.lock` shows the resolved version. `--allow-live-reload` is for local development only.
