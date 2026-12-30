#!/usr/bin/env node
/**
 * Expand prompt ids into dispatch units {id, variant, repeat} and batch them
 * so the same id never appears twice in one parallel batch.
 *
 * Usage:
 *   expand-dispatch-units.mjs --run-dir <out-run> [--repo-root <path>]
 *     [--ids C01-P01,C01-P02] [--repeats n] [--include-variants]
 *     [--parallel-limit n] [--remaining] [--dispatch-only]
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assessQuestionCapture } from "../../../hooks/capture-complete-lib.mjs";

const PROMPT_ID = /^[A-Z][0-9]{2}-P[0-9]{2}$/;
const VARIANT_FILE = /^variant-(\d+)\.txt$/;

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: expand-dispatch-units.mjs --run-dir <out-run> [--repo-root <path>] [--ids id,id] [--repeats n] [--include-variants] [--parallel-limit n] [--remaining] [--dispatch-only]\n",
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

function parsePositiveInteger(value, option) {
  if (!/^[0-9]+$/.test(value) || Number(value) < 1) usage(`${option} must be an integer >= 1`);
  return Number(value);
}

export function listVariantIndexes(idDir) {
  if (!idDir || !existsSync(idDir)) return [];
  return readdirSync(idDir)
    .map((name) => name.match(VARIANT_FILE))
    .filter(Boolean)
    .map((match) => Number(match[1]))
    .filter((n) => n >= 1)
    .sort((a, b) => a - b);
}

export function readDispatchExpectations(runDir) {
  const defaults = { repeats: 1, includeVariants: false };
  const manifestPath = join(runDir, "run-manifest.json");
  if (!existsSync(manifestPath)) return defaults;
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const repeats = Math.max(1, Number(manifest.repeats) || 1);
    return {
      repeats,
      includeVariants: Boolean(manifest.include_variants),
    };
  } catch {
    return defaults;
  }
}

export function expectedAttemptsForId(runDir, id, options = {}) {
  const fromManifest = existsSync(runDir) ? readDispatchExpectations(runDir) : { repeats: 1, includeVariants: false };
  const repeats = Math.max(1, Number(options.repeats ?? fromManifest.repeats) || 1);
  const includeVariants = options.includeVariants ?? fromManifest.includeVariants;
  const variantCount = includeVariants ? listVariantIndexes(join(runDir, id)).length : 0;
  return repeats * (1 + variantCount);
}

export function expandDispatchUnits({
  ids,
  runDir,
  repeats = 1,
  includeVariants = false,
} = {}) {
  const nRepeats = Math.max(1, Number(repeats) || 1);
  const units = [];
  for (const id of ids ?? []) {
    const variants = [0];
    if (includeVariants) {
      for (const index of listVariantIndexes(join(runDir, id))) {
        if (!variants.includes(index)) variants.push(index);
      }
    }
    for (const variant of variants) {
      for (let repeat = 1; repeat <= nRepeats; repeat += 1) {
        units.push({ id, variant, repeat });
      }
    }
  }
  return units;
}

export function expectedAttemptsById(ids, options = {}) {
  const map = {};
  for (const id of ids ?? []) {
    map[id] = expectedAttemptsForId(options.runDir, id, options);
  }
  return map;
}

export function remainingUnits(units, assessments = {}) {
  const grouped = new Map();
  for (const unit of units) {
    if (!grouped.has(unit.id)) grouped.set(unit.id, []);
    grouped.get(unit.id).push(unit);
  }
  const remaining = [];
  for (const [id, idUnits] of grouped) {
    const assessment = assessments[id] ?? {};
    const attemptList = Array.isArray(assessment.attempts) ? assessment.attempts : [];
    const prefixComplete = assessment.complete_attempts ?? 0;
    for (let i = 0; i < idUnits.length; i += 1) {
      const attempt = attemptList[i];
      const complete =
        attempt != null
          ? Boolean(attempt.capture_complete)
          : i < prefixComplete;
      if (!complete) remaining.push(idUnits[i]);
    }
  }
  return remaining;
}

/** Fill batches of at most `limit` units, never repeating an id in the same batch. */
export function batchUnits(units, limit = 4) {
  const cap = Math.max(1, Number(limit) || 1);
  const remaining = [...(units ?? [])];
  const batches = [];
  while (remaining.length) {
    const batch = [];
    const used = new Set();
    const leftover = [];
    for (const unit of remaining) {
      if (batch.length >= cap || used.has(unit.id)) {
        leftover.push(unit);
        continue;
      }
      batch.push(unit);
      used.add(unit.id);
    }
    remaining.splice(0, remaining.length, ...leftover);
    if (batch.length === 0) {
      batches.push([remaining.shift()]);
      continue;
    }
    batches.push(batch);
  }
  return batches;
}

function discoverIds(runDir) {
  return readdirSync(runDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => PROMPT_ID.test(name))
    .sort();
}

function assessmentsForIds(runDir, ids, expectedById) {
  const assessments = {};
  for (const id of ids) {
    assessments[id] = assessQuestionCapture(join(runDir, id), id, {
      expectedAttempts: expectedById[id] ?? 1,
    });
  }
  return assessments;
}

function parseArgs(argv) {
  const opts = {
    runDir: null,
    repoRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
    ids: [],
    repeats: null,
    includeVariants: false,
    parallelLimit: 4,
    remaining: false,
    dispatchOnly: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--run-dir") opts.runDir = optionValue(argv, i++, arg);
    else if (arg === "--repo-root") opts.repoRoot = optionValue(argv, i++, arg);
    else if (arg === "--ids") opts.ids = parseIds(optionValue(argv, i++, arg));
    else if (arg === "--repeats") opts.repeats = parsePositiveInteger(optionValue(argv, i++, arg), arg);
    else if (arg === "--include-variants") opts.includeVariants = true;
    else if (arg === "--parallel-limit") {
      opts.parallelLimit = parsePositiveInteger(optionValue(argv, i++, arg), arg);
    } else if (arg === "--remaining") opts.remaining = true;
    else if (arg === "--dispatch-only") opts.dispatchOnly = true;
    else usage();
  }
  if (!opts.runDir) usage();
  return opts;
}

export function buildDispatchPlan(opts) {
  const repoRoot = resolve(opts.repoRoot);
  const runDir = opts.runDir.startsWith("/")
    ? resolve(opts.runDir)
    : resolve(repoRoot, opts.runDir);
  if (!existsSync(runDir)) {
    return { ok: false, errors: [`Run dir not found: ${runDir}`] };
  }

  const available = discoverIds(runDir);
  const selected = opts.ids.length > 0 ? opts.ids : available;
  const missing = selected.filter((id) => !available.includes(id));
  if (missing.length > 0) {
    return { ok: false, errors: [`Prompt ids not in run: ${missing.join(", ")}`] };
  }

  const fromManifest = readDispatchExpectations(runDir);
  const repeats = opts.repeats ?? fromManifest.repeats;
  const includeVariants = opts.includeVariants || fromManifest.includeVariants;
  const allUnits = expandDispatchUnits({
    ids: selected,
    runDir,
    repeats,
    includeVariants,
  });
  const expectedById = expectedAttemptsById(selected, { runDir, repeats, includeVariants });
  const assessments = assessmentsForIds(runDir, selected, expectedById);
  const units = opts.remaining ? remainingUnits(allUnits, assessments) : allUnits;
  const batches = batchUnits(units, opts.parallelLimit);

  return {
    ok: true,
    errors: [],
    plan: {
      run_dir: runDir,
      repeats,
      include_variants: includeVariants,
      parallel_limit: opts.parallelLimit,
      remaining: Boolean(opts.remaining),
      units,
      batches,
      expected_attempts_by_id: expectedById,
    },
  };
}

function main() {
  const opts = parseArgs(process.argv);
  const built = buildDispatchPlan(opts);
  if (!built.ok) {
    process.stderr.write(`${built.errors.join("\n")}\n`);
    process.exit(1);
  }

  if (opts.dispatchOnly) {
    for (const unit of built.plan.units) {
      process.stdout.write(`${unit.id}\t${unit.variant}\t${unit.repeat}\n`);
    }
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
