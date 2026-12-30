# Spec System setup

Use when: ensuring the Zoto Spec System is installed or upgraded before an inception.

## Ensure the Spec System (install or upgrade)

The **plugin root** is the D20 plugin directory (the one containing `plugin.json`).

Default behaviour **installs or upgrades** from <https://github.com/zotoio/zoto-agents> at pinned tag `v0.10.0` when the Spec System is missing or outdated. The script prints JSON including `message`, `installResult`, and `reloadRequired`.

- Tell the user what version is being installed and from which official URL.
- When `reloadRequired` is true, pause until the user reloads the host, then re-run the script before continuing.
- Development override: `ZOTO_SPEC_INSTALL_SOURCE_DIR=/path/to/plugins/zoto-spec-system`.

## Host preconditions

If `.zoto/spec-system/config.yml` is missing in the **game workspace**, run `/z-spec-init` there.

## Script

From the skill root:

```bash
node scripts/ensure-spec-system.mjs --required 0.10.0
```

Run `node scripts/ensure-spec-system.mjs --help` for options, environment variables, and exit codes.
