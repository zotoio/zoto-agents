#!/usr/bin/env node
/**
 * Decide which prompt ids to dispatch for a fresh or resumed run.
 *
 * Usage:
 *   resolve-run-plan.mjs --run-dir <out-run> [--repo-root <path>]
 *     [--ids C01-P01,C02-P01] [--limit-n n] [--resume] [--incomplete-only]
 *     [--activate] [--dispatch-only]
 */
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assessQuestionCapture, needsRetry } from "../../../hooks/capture-complete-lib.mjs";
import { expectedAttemptsForId } from "./expand-dispatch-units.mjs";

const PROMPT_ID = /^[A-Z][0-9]{2}-P[0-9]{2}$/;

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: resolve-run-plan.mjs --run-dir <out-run> [--repo-root <path>] [--ids id,id] [--limit-n n] [--resume] [--incomplete-only] [--activate] [--dispatch-only]\n",
  );
  process.exit(2);
}

function optionValue(argv, index, option) {
  const value = argv[index + 1];
  if (value == null || value.startsWith("--")) usage(`Missing value for ${option}`);
  return value;
}

function parseIds(value) {
  const ids = String(value)
    .split(/[,\s]+/)
    .map((id) => id.trim())
    .filter(Boolean);
  for (const id of ids) {
    if (!PROMPT_ID.test(id)) usage(`Invalid prompt id: ${id}`);
  }
  return [...new Set(ids)];
}

function parseArgs(argv) {
  const opts = {
    runDir: null,
    repoRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
    ids: [],
    limitN: null,
    resume: false,
    incompleteOnly: false,
    activate: false,
    dispatchOnly: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--run-dir") opts.runDir = optionValue(argv, i++, arg);
    else if (arg === "--repo-root") opts.repoRoot = optionValue(argv, i++, arg);
    else if (arg === "--ids") opts.ids = parseIds(optionValue(argv, i++, arg));
    else if (arg === "--limit-n") {
      const value = optionValue(argv, i++, arg);
      if (!/^[0-9]+$/.test(value)) usage("--limit-n must be an integer");
      opts.limitN = Number(value);
    } else if (arg === "--resume") opts.resume = true;
    else if (arg === "--incomplete-only") opts.incompleteOnly = true;
    else if (arg === "--activate") opts.activate = true;
    else if (arg === "--dispatch-only") opts.dispatchOnly = true;
    else usage();
  }
  if (!opts.runDir) usage();
  if (opts.resume && opts.ids.length === 0) opts.incompleteOnly = true;
  return opts;
}

function discoverIds(runDir) {
  return readdirSync(runDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => PROMPT_ID.test(name))
    .sort();
}

function repoRelative(absPath, repoRoot) {
  const resolved = resolve(absPath);
  const root = resolve(repoRoot);
  if (resolved === root) return ".";
  if (resolved.startsWith(`${root}/`)) return resolved.slice(root.length + 1);
  return relative(root, resolved) || resolved;
}

export function buildRunPlan(opts) {
  const repoRoot = resolve(opts.repoRoot);
  const runDir = opts.runDir.startsWith("/")
    ? resolve(opts.runDir)
    : resolve(repoRoot, opts.runDir);
  if (!existsSync(runDir)) {
    return { ok: false, errors: [`Run dir not found: ${runDir}`] };
  }

  const available = discoverIds(runDir);
  if (available.length === 0) {
    return { ok: false, errors: [`No prompt ids in run: ${runDir}`] };
  }

  const errors = [];
  let selected;
  if (opts.ids.length > 0) {
    const missing = opts.ids.filter((id) => !available.includes(id));
    if (missing.length > 0) {
      errors.push(`Prompt ids not in run: ${missing.join(", ")}`);
    }
    selected = opts.ids.filter((id) => available.includes(id));
  } else {
    selected = available;
    if (opts.limitN != null) selected = selected.slice(0, opts.limitN);
  }

  const incomplete = [];
  const complete = [];
  for (const id of selected) {
    const assessment = assessQuestionCapture(join(runDir, id), id, {
      expectedAttempts: expectedAttemptsForId(runDir, id),
    });
    if (needsRetry(assessment)) incomplete.push(id);
    else complete.push(id);
  }

  if (opts.incompleteOnly) {
    selected = selected.filter((id) => incomplete.includes(id));
  }

  const reason = opts.ids.length > 0
    ? "explicit-ids"
    : opts.incompleteOnly
      ? "resume-incomplete"
      : opts.limitN != null
        ? "limit-n"
        : "all";

  return {
    ok: errors.length === 0,
    errors,
    plan: {
      mode: opts.resume ? "resume" : "fresh",
      run_dir: repoRelative(runDir, repoRoot),
      available_ids: available,
      dispatch_ids: selected,
      skipped_complete_ids: opts.incompleteOnly ? complete : [],
      incomplete_ids: incomplete,
      reason,
    },
    runDirAbs: runDir,
    repoRoot,
  };
}

function main() {
  const opts = parseArgs(process.argv);
  const built = buildRunPlan(opts);
  if (!built.ok) {
    process.stderr.write(`${built.errors.join("\n")}\n`);
    process.exit(1);
  }

  if (opts.activate) {
    const activeRunFile = join(built.repoRoot, "prompt-suites/output/.active-run");
    writeFileSync(activeRunFile, `${built.plan.run_dir}\n`, "utf8");
  }

  if (opts.dispatchOnly) {
    for (const id of built.plan.dispatch_ids) process.stdout.write(`${id}\n`);
    process.exit(0);
  }

  process.stdout.write(`${JSON.stringify(built.plan, null, 2)}\n`);
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) main();
