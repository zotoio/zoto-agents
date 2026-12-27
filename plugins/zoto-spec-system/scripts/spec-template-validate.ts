#!/usr/bin/env tsx
/**
 * Validate a Spec System inception template YAML file against the JSON schema.
 *
 * Usage:
 *   pnpm exec tsx scripts/spec-template-validate.ts --template path/to/template.yml
 */

import { loadInceptionTemplateFile } from "../src/inception-template.js";

function main(): void {
  const idx = process.argv.indexOf("--template");
  const path = idx >= 0 ? process.argv[idx + 1] : undefined;
  if (!path) {
    console.error("Usage: spec-template-validate --template <path.yml>");
    process.exit(2);
  }

  const result = loadInceptionTemplateFile(path);
  if (!result.ok) {
    console.error(JSON.stringify({ ok: false, issues: result.issues }, null, 2));
    process.exit(1);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        id: result.template?.id,
        displayName: result.template?.displayName,
        minSpecSystemVersion: result.template?.minSpecSystemVersion,
        stageCount: result.template?.stages.length,
        fieldCount: result.template?.briefFields.length,
      },
      null,
      2,
    ),
  );
}

main();