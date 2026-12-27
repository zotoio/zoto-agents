#!/usr/bin/env node
/**
 * Run Spec System TypeScript CLIs without requiring pnpm in the consumer workspace.
 * Uses prebuilt cli/*.mjs when present, else tsx from this plugin's node_modules.
 *
 * Usage: node <pluginRoot>/scripts/spec-run.mjs <script-base> -- [args...]
 * Example: node ~/.cursor/plugins/local/zoto-spec-system/scripts/spec-run.mjs spec-plugin-probe -- --required 0.10.0
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pluginRoot = join(__dirname, "..");

function run() {
  const dash = process.argv.indexOf("--");
  const scriptBase = process.argv[2];
  const args = dash >= 0 ? process.argv.slice(dash + 1) : process.argv.slice(3);
  if (!scriptBase) {
    console.error("Usage: spec-run.mjs <script-base> -- [args]");
    process.exit(2);
  }

  const tsxCli = join(pluginRoot, "node_modules", "tsx", "dist", "cli.mjs");
  const tsScript = join(pluginRoot, "scripts", `${scriptBase}.ts`);
  if (existsSync(tsxCli) && existsSync(tsScript)) {
    const res = spawnSync(process.execPath, [tsxCli, tsScript, ...args], {
      stdio: "inherit",
      cwd: process.cwd(),
      env: { ...process.env, ZOTO_SPEC_PLUGIN_ROOT: pluginRoot },
    });
    process.exit(res.status ?? 1);
  }

  const bundled = join(pluginRoot, "cli", `${scriptBase}.mjs`);
  if (existsSync(bundled)) {
    const res = spawnSync(process.execPath, [bundled, ...args], {
      stdio: "inherit",
      cwd: process.cwd(),
      env: { ...process.env, ZOTO_SPEC_PLUGIN_ROOT: pluginRoot },
    });
    process.exit(res.status ?? 1);
  }

  console.error(
    `Cannot run ${scriptBase}: missing tsx at ${tsxCli} and bundled CLI at ${bundled}. Reinstall zoto-spec-system.`,
  );
  process.exit(2);
}

run();