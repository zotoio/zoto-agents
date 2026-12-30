# itch.io Release with `butler`

Use when: uploading or publishing a build to itch.io.

Script paths are relative to the `package-and-ship` skill folder. Run commands from the game project and prefix them with that folder.

## Release workflow (Rung 8, human approval required before any live publish)

1. **No Docker Hub publish.** Never build-and-push or publish container images to Docker Hub. Keep local GPU and dev workflows local and loopback-only.
2. **Security scans first** (see `shipping-security.md`): secret scan, agent-surface scan, dependency audits, strict CSP (never `"csp": null`), zero `.ckpt`/`.pt`/`.bin` LoRAs.
3. **Authenticate with the `BUTLER_API_KEY` environment variable.** Never commit `butler_creds`, never enable `BUTLER_DEBUG_PORT` on non-localhost.
4. **Validate** the build folder (checks symlinks, permissions, reserved Windows names): `butler validate dist/`.
5. **Preview** without mutating itch.io:

```bash
butler push --dry-run --if-changed --userversion 1.0.0 dist/ youruser/your-game:html5
# Or inspect the exact diff against the live channel:
butler push-preview dist/ youruser/your-game:html5
```

6. **Get approval.** Show the user the dry-run summary (target channel, version, file count and size) and wait for explicit approval.
7. **Publish** only after approval. The plugin's pre-tool hook requires `ALLOW_LIVE_PUBLISH=1` on a live push:

```bash
ALLOW_LIVE_PUBLISH=1 butler push --if-changed --userversion 1.0.0 dist/ youruser/your-game:html5
butler status youruser/your-game
```

8. Never run `butler upgrade --force` unattended in CI; pin official `butler` release checksums instead.

## Channel names

Standard names let itch.io detect platforms automatically:

- Web playable: `user/game:html5` (directory containing `index.html`, built with `base: "./"`)
- Windows: `user/game:windows`
- macOS: `user/game:osx`
- Linux: `user/game:linux`

## Script

```bash
bash scripts/butler_release.sh validate <dir>
bash scripts/butler_release.sh dry-run <dir> <user/game:channel> <version>
ALLOW_LIVE_PUBLISH=1 bash scripts/butler_release.sh push <dir> <user/game:channel> <version> --confirm-live
```

Run `bash scripts/butler_release.sh --help` for options and exit codes. `push` refuses without `--confirm-live`, `BUTLER_API_KEY` and `ALLOW_LIVE_PUBLISH=1`. The hook cannot see inside the script, so the script enforces the same approval variable.
