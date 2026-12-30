#!/usr/bin/env node
/**
 * Refresh plugins/model-analysis-tools from a zotoio/model-analysis-tools checkout.
 *
 * Usage:
 *   node scripts/sync-upstream.mjs --dir /path/to/model-analysis-tools
 *   node scripts/sync-upstream.mjs --check --dir /path/to/model-analysis-tools
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MARKETPLACE_ROOT = resolve(PLUGIN_ROOT, "..", "..");

function parseArgs(argv) {
  const out = { dir: null, check: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--dir") out.dir = resolve(argv[++i]);
    else if (argv[i] === "--check") out.check = true;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const source = args.dir || process.env.MODEL_ANALYSIS_TOOLS_ROOT;
if (!source || !existsSync(join(source, "scripts", "sync-to-zoto-agents.mjs"))) {
  console.error("sync-upstream: pass --dir to a model-analysis-tools checkout");
  process.exit(1);
}
const script = join(source, "scripts", "sync-to-zoto-agents.mjs");
const argv = [script, "--dest", MARKETPLACE_ROOT];
if (args.check) argv.push("--check");
const ran = spawnSync(process.execPath, argv, { stdio: "inherit" });
process.exit(ran.status ?? 1);
