#!/usr/bin/env node
/**
 * Write a blind adjudication packet for an independent judge Task.
 *
 * Usage:
 *   prepare-adjudication-packet.mjs --run-dir <out-run> [--suite <suite.json>]
 *     [--repo-root <path>] [--out <path>] [--write]
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assessQuestionCapture } from "../../../hooks/capture-complete-lib.mjs";
import { expectedAttemptsForId } from "../../prompt-suite-executor/scripts/expand-dispatch-units.mjs";
import { buildAdjudicationPacket } from "./adjudication-lib.mjs";

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: prepare-adjudication-packet.mjs --run-dir <out-run> [--suite <suite.json>] [--repo-root <path>] [--out <path>] [--write]\n",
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
    suite: null,
    repoRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
    out: null,
    write: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--run-dir") opts.runDir = optionValue(argv, i++, arg);
    else if (arg === "--suite") opts.suite = optionValue(argv, i++, arg);
    else if (arg === "--repo-root") opts.repoRoot = optionValue(argv, i++, arg);
    else if (arg === "--out") opts.out = optionValue(argv, i++, arg);
    else if (arg === "--write") opts.write = true;
    else usage();
  }
  if (!opts.runDir) usage();
  return opts;
}

function loadJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function discoverIds(runDir) {
  return readdirSync(runDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => /^[A-Z][0-9]{2}-P[0-9]{2}$/.test(name))
    .sort();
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
  const runDir = opts.runDir.startsWith("/") ? resolve(opts.runDir) : resolve(repoRoot, opts.runDir);
  if (!existsSync(runDir)) {
    process.stderr.write(`Run dir not found: ${runDir}\n`);
    process.exit(1);
  }

  const manifestPath = join(runDir, "run-manifest.json");
  const manifest = existsSync(manifestPath) ? loadJson(manifestPath) : {};
  const snapshotPath = join(runDir, "suite.json");
  const suiteArg = existsSync(snapshotPath)
    ? snapshotPath
    : (opts.suite ?? manifest.suite_snapshot ?? manifest.suite_json);
  if (!suiteArg) {
    process.stderr.write("Missing --suite and run-manifest.json suite_json / suite snapshot\n");
    process.exit(1);
  }
  const suitePath = suiteArg.startsWith("/") ? resolve(suiteArg) : resolve(repoRoot, suiteArg);
  if (!existsSync(suitePath)) {
    process.stderr.write(`Suite not found: ${suitePath}\n`);
    process.exit(1);
  }

  const includeVariants = Boolean(manifest.include_variants);
  const assessments = {};
  for (const id of discoverIds(runDir)) {
    assessments[id] = {
      ...assessQuestionCapture(join(runDir, id), id, {
        expectedAttempts: expectedAttemptsForId(runDir, id),
      }),
      include_variants: includeVariants,
    };
  }

  const packet = buildAdjudicationPacket({
    suite: loadJson(suitePath),
    assessments,
    suiteJson: repoRelative(suitePath, repoRoot),
    runDir: repoRelative(runDir, repoRoot),
  });

  const outPath = opts.out
    ? opts.out.startsWith("/")
      ? resolve(opts.out)
      : resolve(repoRoot, opts.out)
    : join(runDir, "adjudication-packet.json");

  if (opts.write || opts.out) {
    writeFileSync(outPath, `${JSON.stringify(packet, null, 2)}\n`, "utf8");
    process.stdout.write(`${repoRelative(outPath, repoRoot)}\n`);
    return;
  }

  process.stdout.write(`${JSON.stringify(packet, null, 2)}\n`);
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) main();
