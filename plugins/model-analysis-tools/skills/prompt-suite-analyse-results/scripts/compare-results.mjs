#!/usr/bin/env node
/**
 * Compare two or more prompt-suite results JSON files.
 *
 * Refuses suite_id mismatch, missing eval_model, and untrusted captures
 * unless --allow-legacy / --allow-untrusted is set.
 *
 * Usage:
 *   compare-results.mjs --results a.json --results b.json
 *     [--out-json compare.json] [--out-md compare.md]
 *     [--allow-untrusted] [--allow-legacy]
 *     [--allow-prompt-set-diff] [--allow-repeat-mismatch]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assertComparable, compareDocuments, comparisonMarkdown } from "./metrics-lib.mjs";

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: compare-results.mjs --results <a.json> --results <b.json> [--results <c.json> ...] [--out-json <file>] [--out-md <file>] [--allow-untrusted] [--allow-legacy] [--allow-prompt-set-diff] [--allow-repeat-mismatch]\n",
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
    results: [],
    outJson: null,
    outMd: null,
    allowUntrusted: false,
    allowLegacy: false,
    allowPromptSetDiff: false,
    allowRepeatMismatch: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--results") opts.results.push(optionValue(argv, i++, arg));
    else if (arg === "--out-json") opts.outJson = optionValue(argv, i++, arg);
    else if (arg === "--out-md") opts.outMd = optionValue(argv, i++, arg);
    else if (arg === "--allow-untrusted") opts.allowUntrusted = true;
    else if (arg === "--allow-legacy") opts.allowLegacy = true;
    else if (arg === "--allow-prompt-set-diff") opts.allowPromptSetDiff = true;
    else if (arg === "--allow-repeat-mismatch") opts.allowRepeatMismatch = true;
    else usage();
  }
  if (opts.results.length < 2) usage("compare requires at least two --results files");
  return opts;
}

function loadJson(path) {
  if (!existsSync(path)) {
    process.stderr.write(`Results not found: ${path}\n`);
    process.exit(1);
  }
  return JSON.parse(readFileSync(path, "utf8"));
}

function writeOutput(path, contents) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents, "utf8");
}

function main() {
  const opts = parseArgs(process.argv);
  const paths = opts.results.map((path) => resolve(path));
  const docs = paths.map(loadJson);

  const compareOpts = {
    allowUntrusted: opts.allowUntrusted,
    allowLegacy: opts.allowLegacy,
    allowPromptSetDiff: opts.allowPromptSetDiff,
    allowRepeatMismatch: opts.allowRepeatMismatch,
  };
  const gate = assertComparable(docs, compareOpts);
  if (gate.errors.length > 0) {
    const payload = { ok: false, errors: gate.errors, warnings: gate.warnings };
    process.stderr.write(`${gate.errors.map((err) => `compare refused: ${err}`).join("\n")}\n`);
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    process.exit(1);
  }

  const compared = compareDocuments(docs, paths, compareOpts);
  if (!compared.ok) {
    process.stderr.write(`${compared.errors.map((err) => `compare refused: ${err}`).join("\n")}\n`);
    process.stdout.write(`${JSON.stringify(compared, null, 2)}\n`);
    process.exit(1);
  }

  if (opts.outJson) {
    writeOutput(resolve(opts.outJson), `${JSON.stringify(compared.comparison, null, 2)}\n`);
  }
  if (opts.outMd) {
    writeOutput(resolve(opts.outMd), comparisonMarkdown(compared.comparison));
  }

  process.stdout.write(`${JSON.stringify(compared.comparison, null, 2)}\n`);
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) main();
