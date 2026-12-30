#!/usr/bin/env node
/**
 * Copy a Cursor canvas file into prompt-suites/reports/<results-stem>.canvas.tsx
 * so the dashboard lives next to PDF/Markdown reports.
 *
 * Usage:
 *   copy-canvas-to-reports.mjs --canvas <path.canvas.tsx> --results <results.json>
 *     [--repo-root <path>]
 */
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: copy-canvas-to-reports.mjs --canvas <path.canvas.tsx> --results <results.json> [--repo-root <path>]\n",
  );
  process.exit(2);
}

function optionValue(argv, index, option) {
  const value = argv[index + 1];
  if (value == null || value.startsWith("--")) usage(`Missing value for ${option}`);
  return value;
}

function parseArgs(argv) {
  const opts = {
    canvas: null,
    results: null,
    repoRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--canvas") opts.canvas = optionValue(argv, i++, arg);
    else if (arg === "--results") opts.results = optionValue(argv, i++, arg);
    else if (arg === "--repo-root") opts.repoRoot = optionValue(argv, i++, arg);
    else usage();
  }
  if (!opts.canvas || !opts.results) usage();
  return opts;
}

function repoRelative(absPath, repoRoot) {
  const resolved = resolve(absPath);
  const root = resolve(repoRoot);
  if (resolved === root) return ".";
  if (resolved.startsWith(`${root}/`)) return resolved.slice(root.length + 1);
  return relative(root, resolved) || resolved;
}

function main() {
  const opts = parseArgs(process.argv);
  const repoRoot = resolve(opts.repoRoot);
  const canvasPath = opts.canvas.startsWith("/") ? resolve(opts.canvas) : resolve(repoRoot, opts.canvas);
  const resultsPath = opts.results.startsWith("/")
    ? resolve(opts.results)
    : resolve(repoRoot, opts.results);
  if (!existsSync(canvasPath)) {
    process.stderr.write(`Canvas not found: ${canvasPath}\n`);
    process.exit(1);
  }

  const stem = String(resultsPath).split("/").at(-1).replace(/\.json$/i, "");
  const dest = join(repoRoot, "prompt-suites/reports", `${stem}.canvas.tsx`);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(canvasPath, dest);
  process.stdout.write(`${repoRelative(dest, repoRoot)}\n`);
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) main();
