#!/usr/bin/env node
/**
 * Default headline judge for a scored prompt-suite results file.
 *
 * Self-adjudication still writes behaviour labels. This script then asks Jev
 * for the reproducible pass/fail verdict and promotes it with
 * aggregate-metrics.mjs --adjudicator-mode jev.
 *
 * Usage:
 *   apply-jev-headline.mjs --results <results.json> [--run-dir <out-run>]
 *     [--suite <suite.json>] [--dry-run] [--write]
 *
 * --dry-run plans the Jev calls and prints the estimate. No network call.
 * A paid run needs TYPESAFE_API_KEY or JEV_API_KEY. --max-calls is set to the
 * planned call count so a normal suite is not blocked by the CLI default of 10.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const JEV = join(HERE, "jev-judge.mjs");
const AGGREGATE = join(HERE, "aggregate-metrics.mjs");

const USAGE =
  "Usage: apply-jev-headline.mjs --results <results.json> [--run-dir <out-run>] [--suite <suite.json>] [--dry-run] [--write]\n";

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(USAGE);
  process.exit(2);
}

function optionValue(argv, index, option) {
  const value = argv[index + 1];
  if (value == null || value.startsWith("--")) usage(`Missing value for ${option}`);
  return value;
}

function parseArgs(argv) {
  const opts = { results: null, runDir: null, suite: null, dryRun: false, write: false };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--results") opts.results = optionValue(argv, i++, arg);
    else if (arg === "--run-dir") opts.runDir = optionValue(argv, i++, arg);
    else if (arg === "--suite") opts.suite = optionValue(argv, i++, arg);
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--write") opts.write = true;
    else usage(`Unknown option ${arg}`);
  }
  if (!opts.results) usage();
  if (!opts.dryRun && !opts.write) usage("Pass --write to update the results file, or --dry-run to estimate only");
  return opts;
}

function runNode(script, args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: "utf8",
    env: process.env,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return result.status ?? 1;
}

function main() {
  const opts = parseArgs(process.argv);
  const resultsPath = resolve(opts.results);
  if (!existsSync(resultsPath)) {
    process.stderr.write(`Results not found: ${resultsPath}\n`);
    process.exit(1);
  }

  const shared = ["--results", opts.results];
  if (opts.runDir) shared.push("--run-dir", opts.runDir);
  if (opts.suite) shared.push("--suite", opts.suite);

  const plan = spawnSync(process.execPath, [JEV, ...shared, "--dry-run"], {
    encoding: "utf8",
    env: process.env,
  });
  if (plan.stderr) process.stderr.write(plan.stderr);
  if (plan.status !== 0) {
    if (plan.stdout) process.stdout.write(plan.stdout);
    process.exit(plan.status ?? 1);
  }
  let estimate;
  try {
    estimate = JSON.parse(plan.stdout);
  } catch {
    process.stderr.write("Jev dry-run did not return a plan.\n");
    process.exit(1);
  }
  if (opts.dryRun) {
    process.stdout.write(`${JSON.stringify(estimate, null, 2)}\n`);
    return;
  }

  const calls = Number(estimate.calls) || 0;
  const judgeStatus = runNode(JEV, [...shared, "--max-calls", String(calls), "--write"]);
  if (judgeStatus !== 0) process.exit(judgeStatus);

  const aggregateArgs = ["--results", opts.results, "--adjudicator-mode", "jev", "--write"];
  if (opts.runDir) aggregateArgs.push("--run-dir", opts.runDir);
  if (opts.suite) aggregateArgs.push("--suite", opts.suite);
  const aggregateStatus = runNode(AGGREGATE, aggregateArgs);
  process.exit(aggregateStatus);
}

main();
