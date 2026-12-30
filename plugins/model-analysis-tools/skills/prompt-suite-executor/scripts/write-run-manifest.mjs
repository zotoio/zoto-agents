#!/usr/bin/env node
/**
 * Create or merge prompt-suites/output/out-<run>/run-manifest.json.
 *
 * Usage:
 *   write-run-manifest.mjs --run-dir <out-run> [--repo-root <path>] [--suite <suite.json>]
 *     [--eval-model <name>] [--eval-model-slug <slug>] [--adjudicator-model <name>]
 *     [--adjudicator-mode self|independent|human|jev] [--parallel-limit n] [--limit-n n]
 *     [--repeats n] [--include-variants] [--eval-runtime task|sdk|sdk-cloud]
 *     [--from-run <run-dir>]
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { computePromptSetHash } from "./prompt-set-lib.mjs";

function resolveToolkitRoot(scriptDir, env = process.env) {
  for (const candidate of [env.CURSOR_PLUGIN_ROOT, env.CLAUDE_PLUGIN_ROOT, env.MODEL_ANALYSIS_ROOT]) {
    if (candidate && existsSync(candidate)) return resolve(candidate);
  }
  const pluginRoot = resolve(scriptDir, "../../..");
  if (
    existsSync(join(pluginRoot, "plugin.json")) ||
    existsSync(join(pluginRoot, ".cursor-plugin", "plugin.json")) ||
    existsSync(join(pluginRoot, "bin", "model-analysis.mjs"))
  ) {
    return pluginRoot;
  }
  return resolve(scriptDir, "../../../..");
}

const CODE_ROOT = resolveToolkitRoot(dirname(fileURLToPath(import.meta.url)));

const ADJUDICATOR_MODES = new Set(["self", "independent", "human", "jev"]);
const EVAL_RUNTIMES = new Set(["task", "sdk", "sdk-cloud"]);

export function normalizeManifestRuntime(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (raw === "cloud" || raw === "sdk-cloud") return "sdk-cloud";
  if (raw === "sdk" || raw === "sdk-local" || raw === "local") return "sdk";
  if (raw === "task") return "task";
  return raw;
}

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: write-run-manifest.mjs --run-dir <out-run> [--repo-root <path>] [--suite <suite.json>] [--from-run <run-dir>] [--eval-model <name>] [--eval-model-slug <slug>] [--adjudicator-model <name>] [--adjudicator-mode self|independent|human|jev] [--parallel-limit n] [--limit-n n] [--repeats n] [--include-variants] [--eval-runtime task|sdk|sdk-cloud]\n",
  );
  process.exit(2);
}

function optionValue(argv, index, option) {
  const value = argv[index + 1];
  if (value == null || value.startsWith("--")) usage(`Missing value for ${option}`);
  return value;
}

function parseNonNegativeInteger(value, option) {
  if (!/^[0-9]+$/.test(value)) usage(`${option} must be an integer`);
  return Number(value);
}

export function slugifyModel(name) {
  if (name == null) return null;
  const slug = String(name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || null;
}

function repoRelative(absPath, repoRoot, extraRoots = []) {
  const resolved = resolve(absPath);
  const roots = [resolve(repoRoot), ...extraRoots.map((root) => resolve(root))];
  for (const root of roots) {
    if (resolved === root) return ".";
    if (resolved.startsWith(`${root}/`)) return resolved.slice(root.length + 1);
  }
  return relative(resolve(repoRoot), resolved) || resolved;
}

function parseArgs(argv) {
  const opts = {
    runDir: null,
    repoRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
    suite: null,
    evalModel: null,
    evalModelSlug: null,
    adjudicatorModel: null,
    adjudicatorMode: null,
    parallelLimit: null,
    limitN: null,
    repeats: null,
    includeVariants: false,
    evalRuntime: null,
    fromRun: null,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--run-dir") opts.runDir = optionValue(argv, i++, arg);
    else if (arg === "--repo-root") opts.repoRoot = optionValue(argv, i++, arg);
    else if (arg === "--suite") opts.suite = optionValue(argv, i++, arg);
    else if (arg === "--eval-model") opts.evalModel = optionValue(argv, i++, arg);
    else if (arg === "--eval-model-slug") opts.evalModelSlug = optionValue(argv, i++, arg);
    else if (arg === "--adjudicator-model") opts.adjudicatorModel = optionValue(argv, i++, arg);
    else if (arg === "--adjudicator-mode") opts.adjudicatorMode = optionValue(argv, i++, arg);
    else if (arg === "--parallel-limit") {
      opts.parallelLimit = parseNonNegativeInteger(optionValue(argv, i++, arg), arg);
    } else if (arg === "--limit-n") {
      opts.limitN = parseNonNegativeInteger(optionValue(argv, i++, arg), arg);
    } else if (arg === "--repeats") {
      opts.repeats = parseNonNegativeInteger(optionValue(argv, i++, arg), arg);
      if (opts.repeats < 1) usage("--repeats must be an integer >= 1");
    }     else if (arg === "--include-variants") {
      opts.includeVariants = true;
    } else if (arg === "--eval-runtime") {
      opts.evalRuntime = normalizeManifestRuntime(optionValue(argv, i++, arg));
    } else if (arg === "--from-run") {
      opts.fromRun = optionValue(argv, i++, arg);
    } else usage();
  }
  if (!opts.runDir) usage();
  if (opts.adjudicatorMode && !ADJUDICATOR_MODES.has(opts.adjudicatorMode)) {
    usage(`--adjudicator-mode must be one of ${[...ADJUDICATOR_MODES].join(", ")}`);
  }
  if (opts.evalRuntime && !EVAL_RUNTIMES.has(opts.evalRuntime)) {
    usage(`--eval-runtime must be one of ${[...EVAL_RUNTIMES].join(", ")}`);
  }
  return opts;
}

function loadSuite(suitePath) {
  if (!suitePath || !existsSync(suitePath)) return null;
  try {
    return JSON.parse(readFileSync(suitePath, "utf8"));
  } catch {
    return null;
  }
}

function main() {
  const opts = parseArgs(process.argv);
  const repoRoot = resolve(opts.repoRoot);
  const runDir = opts.runDir.startsWith("/") ? resolve(opts.runDir) : resolve(repoRoot, opts.runDir);
  if (!existsSync(runDir)) {
    process.stderr.write(`Run dir not found: ${runDir}\n`);
    process.exit(1);
  }

  const manifestPath = join(runDir, "run-manifest.json");
  const prior = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, "utf8"))
    : {};

  const patch = { ...prior, updated_at: new Date().toISOString() };
  if (!patch.created_at) patch.created_at = patch.updated_at;
  patch.run_dir = repoRelative(runDir, repoRoot);

  if (opts.suite) {
    const suitePath = opts.suite.startsWith("/")
      ? resolve(opts.suite)
      : resolve(repoRoot, opts.suite);
    patch.suite_json = existsSync(suitePath)
      ? repoRelative(suitePath, repoRoot, [CODE_ROOT])
      : opts.suite;
    const snapshotPath = join(runDir, "suite.json");
    if (existsSync(suitePath) && resolve(suitePath) !== resolve(snapshotPath)) {
      copyFileSync(suitePath, snapshotPath);
    }
    if (existsSync(snapshotPath)) {
      patch.suite_snapshot = repoRelative(snapshotPath, repoRoot);
      const suite = loadSuite(snapshotPath);
      if (suite) {
        patch.prompt_set_hash = computePromptSetHash(suite);
        if (suite.suite_id) patch.suite_id = suite.suite_id;
        if (suite.theme) patch.theme = suite.theme;
        const target = suite.generated_for?.TARGET_MODEL;
        if (target) patch.suite_target_model = target; // legacy only; new suites omit TARGET_MODEL
      }
    } else {
      const suite = loadSuite(suitePath);
      if (suite) {
        patch.prompt_set_hash = computePromptSetHash(suite);
        if (suite.suite_id) patch.suite_id = suite.suite_id;
        if (suite.theme) patch.theme = suite.theme;
        const target = suite.generated_for?.TARGET_MODEL;
        if (target) patch.suite_target_model = target; // legacy only; new suites omit TARGET_MODEL
      }
    }
  }

  if (opts.fromRun) {
    const fromRun = opts.fromRun.startsWith("/")
      ? resolve(opts.fromRun)
      : resolve(repoRoot, opts.fromRun);
    patch.source_run_dir = existsSync(fromRun)
      ? repoRelative(fromRun, repoRoot)
      : opts.fromRun;
    const sourceManifestPath = join(fromRun, "run-manifest.json");
    if (existsSync(sourceManifestPath)) {
      try {
        const sourceManifest = JSON.parse(readFileSync(sourceManifestPath, "utf8"));
        if (sourceManifest.suite_json) patch.suite_json = sourceManifest.suite_json;
      } catch {
        // keep suite_json from --suite
      }
    }
  }

  if (opts.evalModel != null) {
    patch.eval_model = opts.evalModel;
    patch.eval_model_slug = opts.evalModelSlug ?? slugifyModel(opts.evalModel);
  } else if (opts.evalModelSlug != null) {
    patch.eval_model_slug = opts.evalModelSlug;
  }

  if (opts.adjudicatorModel != null) patch.adjudicator_model = opts.adjudicatorModel;
  if (opts.adjudicatorMode != null) patch.adjudicator_mode = opts.adjudicatorMode;
  if (opts.parallelLimit != null) patch.parallel_limit = opts.parallelLimit;
  if (opts.limitN != null) patch.limit_n = opts.limitN;
  if (opts.repeats != null) patch.repeats = opts.repeats;
  if (opts.includeVariants) patch.include_variants = true;
  if (opts.evalRuntime != null) patch.eval_runtime = opts.evalRuntime;

  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, `${JSON.stringify(patch, null, 2)}\n`, "utf8");
  process.stdout.write(`${JSON.stringify(patch, null, 2)}\n`);
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) main();
