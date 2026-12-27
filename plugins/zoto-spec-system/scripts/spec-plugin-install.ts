#!/usr/bin/env tsx
/**
 * Install or upgrade Zoto Spec System from the official GitHub release.
 *
 * Usage:
 *   spec-plugin-install --required 0.10.0 [--ref v0.10.0] [--dry-run] [--host cursor|claude-code|codex]
 *   spec-plugin-install --required 0.10.0 --source-dir /path/to/plugins/zoto-spec-system
 */

import { installSpecPlugin } from "../src/plugin-install.js";

async function main(): Promise<void> {
  const reqIdx = process.argv.indexOf("--required");
  const required = reqIdx >= 0 ? process.argv[reqIdx + 1]! : "0.10.0";
  const refIdx = process.argv.indexOf("--ref");
  const releaseRef = refIdx >= 0 ? process.argv[refIdx + 1] : undefined;
  const srcIdx = process.argv.indexOf("--source-dir");
  const sourceDir = srcIdx >= 0 ? process.argv[srcIdx + 1] : undefined;
  const hostIdx = process.argv.indexOf("--host");
  const hostArg = hostIdx >= 0 ? process.argv[hostIdx + 1] : undefined;
  const host =
    hostArg === "cursor" || hostArg === "claude-code" || hostArg === "codex"
      ? hostArg
      : undefined;
  const dryRun = process.argv.includes("--dry-run");
  const repoIdx = process.argv.indexOf("--repo-root");
  const repoRoot = repoIdx >= 0 ? process.argv[repoIdx + 1] : undefined;

  const result = await installSpecPlugin({
    requiredVersion: required,
    releaseRef,
    sourceDir,
    host,
    dryRun,
    repoRoot,
  });

  console.log(
    JSON.stringify(
      {
        action: result.action,
        host: result.host,
        installPath: result.installPath,
        releaseRef: result.releaseRef,
        message: result.message,
        probe: result.probe,
      },
      null,
      2,
    ),
  );
  process.exit(result.probe.status === "ok" ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
});