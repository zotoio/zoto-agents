#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [runDirArg, ...ids] = process.argv.slice(2);
if (!runDirArg || ids.length === 0) {
  process.stderr.write("Usage: record-capture-attempt.mjs <run-dir> <id> [id...]\n");
  process.exit(2);
}

const runDir = resolve(runDirArg);
const statusPath = join(runDir, "capture-status.json");
const prior = existsSync(statusPath) ? JSON.parse(readFileSync(statusPath, "utf8")) : { attempts: {} };
const attempts = { ...(prior.attempts ?? {}) };

for (const id of ids) {
  const prev = attempts[id] ?? { count: 0 };
  attempts[id] = {
    ...prev,
    count: (prev.count ?? 0) + 1,
    last_retry_at: new Date().toISOString(),
  };
}

writeFileSync(
  statusPath,
  `${JSON.stringify({ ...prior, updated_at: new Date().toISOString(), attempts }, null, 2)}\n`,
  "utf8",
);
