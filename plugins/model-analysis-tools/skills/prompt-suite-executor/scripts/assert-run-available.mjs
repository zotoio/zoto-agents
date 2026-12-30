#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { assessQuestionCapture, needsRetry } from "../../../hooks/capture-complete-lib.mjs";
import { expectedAttemptsForId } from "./expand-dispatch-units.mjs";

function usage() {
  process.stderr.write(
    "Usage: assert-run-available.mjs [--force] [--repo-root <path>]\n",
  );
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { force: false, repoRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd() };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--force") opts.force = true;
    else if (arg === "--repo-root") opts.repoRoot = argv[++i];
    else usage();
  }
  return opts;
}

function discoverIds(runDir) {
  return readdirSync(runDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => /^[A-Z][0-9]{2}-P[0-9]{2}$/.test(name))
    .sort();
}

function resolveActiveRunDir(repoRoot) {
  const activeRunFile = join(repoRoot, "prompt-suites", "output", ".active-run");
  if (!existsSync(activeRunFile)) return null;

  const rel = readFileSync(activeRunFile, "utf8").trim();
  if (!rel) return null;

  const absolute = rel.startsWith("/") ? rel : join(repoRoot, rel);
  return existsSync(absolute) ? absolute : null;
}

function main() {
  const opts = parseArgs(process.argv);
  const repoRoot = resolve(opts.repoRoot);
  const runDir = resolveActiveRunDir(repoRoot);

  if (!runDir) {
    process.exit(0);
  }

  const ids = discoverIds(runDir);
  if (ids.length === 0) {
    process.exit(0);
  }

  const incomplete = [];
  for (const id of ids) {
    const assessment = assessQuestionCapture(join(runDir, id), id, {
      expectedAttempts: expectedAttemptsForId(runDir, id),
    });
    if (needsRetry(assessment)) incomplete.push(id);
  }

  if (incomplete.length === 0) {
    process.exit(0);
  }

  const runRel = runDir.startsWith(repoRoot)
    ? runDir.slice(repoRoot.length).replace(/^\//, "")
    : runDir;

  process.stderr.write(
    `Active prompt-suite run still has incomplete captures (${incomplete.length}/${ids.length}): ${runRel}\n` +
      `Incomplete ids: ${incomplete.join(", ")}\n` +
      "Wait for the current run to finish, pass --force to extract a new run, or /run-prompt-suite --resume to repair incomplete ids.\n",
  );

  if (opts.force) {
    process.stderr.write("Continuing because --force was set.\n");
    process.exit(0);
  }

  process.exit(1);
}

main();
