#!/usr/bin/env node
/** Pre-extract adjudication text for each prompt id using the capture priority chain. */
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { assessQuestionCapture } from "../../../hooks/capture-complete-lib.mjs";
import { expectedAttemptsForId } from "../../prompt-suite-executor/scripts/expand-dispatch-units.mjs";

function main() {
  const runDir = resolve(process.argv[2]);
  if (!runDir || !existsSync(runDir)) {
    process.stderr.write("Usage: extract-response-text.mjs <run-dir> [prompt-id]\n");
    process.exit(2);
  }

  const singleId = process.argv[3] ?? null;
  const ids = singleId
    ? [singleId]
    : readdirSync(runDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .filter((name) => /^[A-Z][0-9]{2}-P[0-9]{2}$/.test(name))
        .sort();

  const out = {};
  for (const id of ids) {
    out[id] = assessQuestionCapture(join(runDir, id), id, {
      expectedAttempts: expectedAttemptsForId(runDir, id),
    });
  }

  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}

main();
