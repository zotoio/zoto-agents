#!/usr/bin/env tsx
/**
 * Bind an approved inception handoff to one engineering spec directory.
 *
 * Usage:
 *   spec-inception-bind --handoff .zoto/.../handoff.json --spec-dir specs/20251227-my-game [--repo-root .]
 */

import { bindHandoffToSpec } from "../src/inception-spec-binding.js";

function main(): void {
  const handoffIdx = process.argv.indexOf("--handoff");
  const specIdx = process.argv.indexOf("--spec-dir");
  const repoIdx = process.argv.indexOf("--repo-root");
  if (handoffIdx < 0 || specIdx < 0) {
    console.error(
      "Usage: spec-inception-bind --handoff <handoff.json> --spec-dir <specs/feature-dir> [--repo-root <repo>]",
    );
    process.exit(2);
  }

  const repoRoot = repoIdx >= 0 ? process.argv[repoIdx + 1]! : process.cwd();
  const handoffPath = process.argv[handoffIdx + 1]!;
  const specDirectory = process.argv[specIdx + 1]!;

  const result = bindHandoffToSpec(repoRoot, specDirectory, handoffPath);
  if (!result.ok) {
    console.error(JSON.stringify({ ok: false, error: result.error }, null, 2));
    process.exit(1);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        specDirectory: result.binding.specDirectory,
        bindingPath: result.binding.specDirectory + "/.zoto/spec-system/inception.spec-binding.json",
        templateId: result.binding.templateId,
        executionEnabled: result.binding.executionEnabled,
      },
      null,
      2,
    ),
  );
}

main();