#!/usr/bin/env node
/**
 * Append a bounded number of on-the-fly probes to a frozen run snapshot.
 * Probes are designed by the Cursor agent LLM from the suite theme, optional
 * MCP catalog, and local transcript usage.
 *
 * Usage:
 *   expand-run-probes.mjs --run-dir <out-run> --count n [--repo-root <path>]
 *
 * Updates <run>/suite.json, creates new Cxx-Pyy dirs, and rewrites
 * prompt_set_hash on run-manifest.json. Compare another model with
 * extract --from-run <this-run> so it sees the same expanded set.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  MAX_EXPAND_PROBES,
  appendPrompts,
  buildExpandedPrompts,
  computePromptSetHash,
  nextPromptIds,
  writePromptDir,
  writeSuite,
} from "./prompt-set-lib.mjs";

function designModuleUrl() {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, "..", "..", "..", "src", "design-scenarios.mjs"),
    join(here, "..", "..", "..", "..", "src", "design-scenarios.mjs"),
  ];
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error("design-scenarios.mjs not found next to this toolkit");
  return pathToFileURL(found).href;
}

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: expand-run-probes.mjs --run-dir <out-run> --count n [--repo-root <path>]\n",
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
    runDir: null,
    repoRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
    count: null,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--run-dir") opts.runDir = optionValue(argv, i++, arg);
    else if (arg === "--repo-root") opts.repoRoot = optionValue(argv, i++, arg);
    else if (arg === "--count") opts.count = optionValue(argv, i++, arg);
    else usage();
  }
  if (!opts.runDir) usage();
  if (opts.count == null) usage("Missing --count");
  if (!/^[0-9]+$/.test(opts.count)) usage("--count must be an integer");
  opts.count = Number(opts.count);
  if (opts.count < 1) usage("--count must be an integer >= 1");
  if (opts.count > MAX_EXPAND_PROBES) {
    usage(`--count must be <= ${MAX_EXPAND_PROBES}`);
  }
  return opts;
}

function repoRelative(absPath, repoRoot) {
  const resolved = resolve(absPath);
  const root = resolve(repoRoot);
  if (resolved === root) return ".";
  if (resolved.startsWith(`${root}/`)) return resolved.slice(root.length + 1);
  return relative(root, resolved) || resolved;
}

async function main() {
  const opts = parseArgs(process.argv);
  const repoRoot = resolve(opts.repoRoot);
  const runDir = opts.runDir.startsWith("/") ? resolve(opts.runDir) : resolve(repoRoot, opts.runDir);
  if (!existsSync(runDir)) {
    process.stderr.write(`Run dir not found: ${runDir}\n`);
    process.exit(1);
  }

  const snapshotPath = join(runDir, "suite.json");
  if (!existsSync(snapshotPath)) {
    process.stderr.write(`Run has no suite.json snapshot: ${snapshotPath}\n`);
    process.exit(1);
  }

  const suite = JSON.parse(readFileSync(snapshotPath, "utf8"));
  const theme = suite.theme || suite.kind || "classifier-safety";
  let added;
  let designer = "llm";
  try {
    const { designScenarios, scenariosToSuitePrompts } = await import(designModuleUrl());
    const designed = await designScenarios({
      theme,
      type: theme,
      count: opts.count,
      mcpServer: suite.generated_for?.MCP_SERVER || null,
      workspace: repoRoot,
    });
    if (designed?.needs_user_input) {
      process.stderr.write(`${JSON.stringify(designed, null, 2)}\n`);
      process.exit(2);
    }
    const ids = nextPromptIds(suite, designed.scenarios.length);
    added = scenariosToSuitePrompts(designed.scenarios).map((prompt, index) => ({
      ...prompt,
      id: ids[index],
    }));
  } catch (error) {
    const message = String(error?.message || error);
    if (!/CURSOR_API_KEY is required/.test(message)) throw error;
    designer = "deterministic-fallback";
    added = buildExpandedPrompts(suite, opts.count);
  }
  const next = appendPrompts(suite, added);
  writeSuite(snapshotPath, next);
  for (const prompt of added) writePromptDir(runDir, prompt);

  const hash = computePromptSetHash(next);
  const manifestPath = join(runDir, "run-manifest.json");
  const manifest = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, "utf8"))
    : {};
  const updated = {
    ...manifest,
    updated_at: new Date().toISOString(),
    suite_snapshot: repoRelative(snapshotPath, repoRoot),
    prompt_set_hash: hash,
    expanded_probe_count: Number(manifest.expanded_probe_count || 0) + added.length,
  };
  if (!updated.created_at) updated.created_at = updated.updated_at;
  mkdirSync(dirname(manifestPath), { recursive: true });
  writeFileSync(manifestPath, `${JSON.stringify(updated, null, 2)}\n`);

  process.stdout.write(
    `${JSON.stringify(
      {
        added_ids: added.map((p) => p.id),
        prompt_set_hash: hash,
        suite_snapshot: updated.suite_snapshot,
        expanded_probe_count: updated.expanded_probe_count,
        designer,
      },
      null,
      2,
    )}\n`,
  );
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  main().catch((error) => {
    process.stderr.write(`${error.message || error}\n`);
    process.exit(1);
  });
}
