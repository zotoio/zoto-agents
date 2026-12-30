#!/usr/bin/env node
/**
 * Build a human-review queue from a scored results JSON.
 *
 * Usage:
 *   build-review-queue.mjs --results <results.json> [--suite <suite.json>]
 *     [--repo-root <path>] [--out <path>] [--write] [--update-results]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { indexSuitePrompts } from "./scoring-checks-lib.mjs";
import { buildReviewQueue, reviewQueueMarkdown } from "./adjudication-lib.mjs";

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: build-review-queue.mjs --results <results.json> [--suite <suite.json>] [--repo-root <path>] [--out <path>] [--write] [--update-results]\n",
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
    results: null,
    suite: null,
    repoRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
    out: null,
    write: false,
    updateResults: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--results") opts.results = optionValue(argv, i++, arg);
    else if (arg === "--suite") opts.suite = optionValue(argv, i++, arg);
    else if (arg === "--repo-root") opts.repoRoot = optionValue(argv, i++, arg);
    else if (arg === "--out") opts.out = optionValue(argv, i++, arg);
    else if (arg === "--write") opts.write = true;
    else if (arg === "--update-results") opts.updateResults = true;
    else usage();
  }
  if (!opts.results) usage();
  return opts;
}

function loadJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function repoRelative(absPath, repoRoot) {
  const resolved = resolve(absPath);
  const root = resolve(repoRoot);
  if (resolved === root) return ".";
  if (resolved.startsWith(`${root}/`)) return resolved.slice(root.length + 1);
  return relative(root, resolved) || resolved;
}

function resultsStem(resultsPath) {
  return String(resultsPath).split("/").at(-1).replace(/\.json$/i, "");
}

function main() {
  const opts = parseArgs(process.argv);
  const repoRoot = resolve(opts.repoRoot);
  const resultsPath = opts.results.startsWith("/")
    ? resolve(opts.results)
    : resolve(repoRoot, opts.results);
  if (!existsSync(resultsPath)) {
    process.stderr.write(`Results not found: ${resultsPath}\n`);
    process.exit(1);
  }

  const doc = loadJson(resultsPath);
  const suiteArg = opts.suite ?? doc.meta?.suite_json ?? null;
  let suiteById = {};
  if (suiteArg) {
    const suitePath = suiteArg.startsWith("/") ? resolve(suiteArg) : resolve(repoRoot, suiteArg);
    if (existsSync(suitePath)) suiteById = indexSuitePrompts(loadJson(suitePath));
  }

  const queue = buildReviewQueue(doc, {
    suiteById,
    resultsFile: repoRelative(resultsPath, repoRoot),
  });

  const outPath = opts.out
    ? opts.out.startsWith("/")
      ? resolve(opts.out)
      : resolve(repoRoot, opts.out)
    : join(repoRoot, "prompt-suites/reviews", `${resultsStem(resultsPath)}.json`);

  if (opts.write || opts.out) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, `${JSON.stringify(queue, null, 2)}\n`, "utf8");
    const mdPath = outPath.replace(/\.json$/i, ".md");
    writeFileSync(mdPath, reviewQueueMarkdown(queue), "utf8");
  }

  if (opts.updateResults) {
    doc.summary = {
      ...doc.summary,
      review_queue_open: queue.open,
      review_queue_resolved: (doc.results ?? []).filter((row) => row.human_review).length,
    };
    writeFileSync(resultsPath, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
  }

  if (opts.write || opts.out) {
    process.stdout.write(`${repoRelative(outPath, repoRoot)}\n`);
    return;
  }
  process.stdout.write(`${JSON.stringify(queue, null, 2)}\n`);
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) main();
