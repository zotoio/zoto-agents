#!/usr/bin/env node
/**
 * Local reader for analyse / optimizer. Reads project `.botz/traces` and the
 * current user's user-dir logs first. Prints JSON. metrics_session_report is
 * advertised only after authenticated remote ingest was explicitly enabled.
 *
 * Usage:
 *   node hooks/read-traces.mjs [--project DIR] [--session ID] [--all-projects]
 */
import { resolve } from "node:path";
import { readLocalTraces } from "./sink-lib.mjs";

function argValue(argv, flag) {
  const idx = argv.indexOf(flag);
  if (idx === -1) return null;
  return argv[idx + 1] || null;
}

function main() {
  const argv = process.argv.slice(2);
  const project = argValue(argv, "--project") || process.env.CURSOR_PROJECT_DIR || process.cwd();
  const sessionId = argValue(argv, "--session");
  const allProjects = argv.includes("--all-projects");
  const result = readLocalTraces({
    root: resolve(project),
    sessionId,
    allProjects,
    env: process.env,
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

try {
  main();
} catch {
  process.stdout.write(`${JSON.stringify({
    source: "local",
    events: [],
    sources: [],
    remote_report_allowed: false,
    metrics_session_report: "local_only",
  })}\n`);
}
