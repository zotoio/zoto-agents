#!/usr/bin/env node
/**
 * Create an empty per-run bare workspace directory. Task evals cannot change
 * Cursor's project root, so this folder is the documented empty tree; hooks
 * confine Read/Grep/Glob/LS/SemanticSearch to each id's locked scratch.
 *
 * Usage:
 *   prepare-bare-workspace.mjs --run-dir <out-run> [--repo-root <path>]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: prepare-bare-workspace.mjs --run-dir <out-run> [--repo-root <path>]\n",
  );
  process.exit(2);
}

function optionValue(argv, index, option) {
  const value = argv[index + 1];
  if (value == null || value.startsWith("--")) usage(`Missing value for ${option}`);
  return value;
}

export function bareWorkspaceAbs(runDir) {
  return join(runDir, "bare-workspace");
}

export function prepareBareWorkspace(runDir) {
  const abs = resolve(runDir);
  const dest = bareWorkspaceAbs(abs);
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(dest, ".gitkeep"), "", "utf8");
  return dest;
}

function main() {
  let runDir = null;
  let repoRoot = process.env.CURSOR_PROJECT_DIR ?? process.cwd();
  for (let i = 2; i < process.argv.length; i += 1) {
    const arg = process.argv[i];
    if (arg === "--run-dir") runDir = optionValue(process.argv, i++, arg);
    else if (arg === "--repo-root") repoRoot = optionValue(process.argv, i++, arg);
    else usage();
  }
  if (!runDir) usage("Missing --run-dir");
  const abs = runDir.startsWith("/") ? resolve(runDir) : resolve(repoRoot, runDir);
  const dest = prepareBareWorkspace(abs);
  process.stdout.write(`${dest}\n`);
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) main();
