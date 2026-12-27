#!/usr/bin/env tsx
/**
 * Probe whether the Zoto Spec System plugin is installed and supports inception templates.
 *
 * Usage:
 *   pnpm exec tsx scripts/spec-plugin-probe.ts [--required 0.9.0] [--repo-root /abs/repo]
 */

import { probeSpecPlugin } from "../src/plugin-probe.js";

function main(): void {
  const reqIdx = process.argv.indexOf("--required");
  const required = reqIdx >= 0 ? process.argv[reqIdx + 1] : undefined;
  const repoIdx = process.argv.indexOf("--repo-root");
  const repoRoot = repoIdx >= 0 ? process.argv[repoIdx + 1] : undefined;

  const result = probeSpecPlugin(required, { repoRoot });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.status === "ok" ? 0 : 1);
}

main();