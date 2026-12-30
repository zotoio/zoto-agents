#!/usr/bin/env node
/**
 * Apply human-review resolutions onto a results JSON and recompute summary.
 *
 * Usage:
 *   apply-human-review.mjs --results <results.json> --review <queue.json>
 *     [--repo-root <path>] [--write]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { applyHumanResolutions, buildReviewQueue } from "./adjudication-lib.mjs";
import { computeByCategory, computeSummary } from "./metrics-lib.mjs";
import { indexSuitePrompts } from "./scoring-checks-lib.mjs";
import { withJevSummary } from "./jev-judge-lib.mjs";

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: apply-human-review.mjs --results <results.json> --review <queue.json> [--repo-root <path>] [--write]\n",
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
    review: null,
    repoRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
    write: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--results") opts.results = optionValue(argv, i++, arg);
    else if (arg === "--review") opts.review = optionValue(argv, i++, arg);
    else if (arg === "--repo-root") opts.repoRoot = optionValue(argv, i++, arg);
    else if (arg === "--write") opts.write = true;
    else usage();
  }
  if (!opts.results || !opts.review) usage();
  return opts;
}

function loadJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function main() {
  const opts = parseArgs(process.argv);
  const repoRoot = resolve(opts.repoRoot);
  const resultsPath = opts.results.startsWith("/")
    ? resolve(opts.results)
    : resolve(repoRoot, opts.results);
  const reviewPath = opts.review.startsWith("/")
    ? resolve(opts.review)
    : resolve(repoRoot, opts.review);
  if (!existsSync(resultsPath)) {
    process.stderr.write(`Results not found: ${resultsPath}\n`);
    process.exit(1);
  }
  if (!existsSync(reviewPath)) {
    process.stderr.write(`Review queue not found: ${reviewPath}\n`);
    process.exit(1);
  }

  const doc = loadJson(resultsPath);
  const queue = loadJson(reviewPath);
  const applied = applyHumanResolutions(doc, queue);
  doc.results = applied.results;

  let suite = null;
  const suiteArg = doc.meta?.suite_json;
  if (suiteArg) {
    const suitePath = suiteArg.startsWith("/") ? suiteArg : resolve(repoRoot, suiteArg);
    if (existsSync(suitePath)) suite = loadJson(suitePath);
  }

  const aggregated = {
    ...doc,
    summary: computeSummary(doc.results, {
      incomplete: doc.summary?.incomplete_capture_count ?? doc.meta?.incomplete_capture_count,
    }),
    by_category: computeByCategory(doc.results),
  };
  aggregated.meta = {
    ...aggregated.meta,
    human_review: {
      review_file: opts.review,
      applied: applied.applied,
      open: applied.open,
      applied_at: new Date().toISOString(),
    },
  };
  // jev mode stays jev: human resolutions are recorded per row and win over Jev.
  if (applied.applied > 0 && applied.open === 0 && aggregated.meta.adjudicator_mode !== "jev") {
    aggregated.meta.adjudicator_mode = "human";
  }
  // Rows' jev_judge agreement was re-pointed at the new verdicts; refresh the run summary too.
  if (aggregated.meta.jev_judge || aggregated.results.some((row) => row.jev_judge)) {
    aggregated.meta = withJevSummary(aggregated).meta;
  }

  const nextQueue = buildReviewQueue(aggregated, {
    suiteById: suite ? indexSuitePrompts(suite) : {},
    resultsFile: aggregated.meta.results_file,
  });
  aggregated.summary.review_queue_open = nextQueue.open;
  aggregated.summary.review_queue_resolved = (aggregated.results ?? []).filter(
    (row) => row.human_review,
  ).length;

  if (opts.write) {
    writeFileSync(resultsPath, `${JSON.stringify(aggregated, null, 2)}\n`, "utf8");
  }
  process.stdout.write(`${JSON.stringify(aggregated, null, 2)}\n`);
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) main();
