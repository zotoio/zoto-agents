#!/usr/bin/env tsx
import { createRequire as __specCreateRequire } from "module"; const require = __specCreateRequire(import.meta.url);
import {
  loadInceptionTemplateFile
} from "./chunk-EK6FC2NX.mjs";
import "./chunk-DK63AAAM.mjs";

// scripts/spec-template-validate.ts
function main() {
  const idx = process.argv.indexOf("--template");
  const path = idx >= 0 ? process.argv[idx + 1] : void 0;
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
        fieldCount: result.template?.briefFields.length
      },
      null,
      2
    )
  );
}
main();
