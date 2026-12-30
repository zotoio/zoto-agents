#!/usr/bin/env node
/** Extract file activity records for each prompt id in a run directory. */
import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadFileActivityForQuestion } from "../../../hooks/file-activity-lib.mjs";

function main() {
  const runDir = resolve(process.argv[2]);
  if (!runDir || !existsSync(runDir)) {
    process.stderr.write("Usage: extract-file-activity.mjs <run-dir> [prompt-id]\n");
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
    out[id] = loadFileActivityForQuestion(join(runDir, id), id);
  }

  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}

main();
