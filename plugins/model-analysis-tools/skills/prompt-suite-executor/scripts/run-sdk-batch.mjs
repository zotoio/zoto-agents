#!/usr/bin/env node
/**
 * Dispatch SDK eval units with a concurrency ceiling. The same prompt id never
 * runs twice at once (locked scratch + shared events.jsonl).
 *
 * Usage:
 *   run-sdk-batch.mjs --run-dir <out-run> --model <slug>
 *     [--repo-root <path>] [--parallel-limit n]
 *     [--unit id:variant:repeat ...]
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeEvalRuntime, parseSdkEvalArgs, runSdkEvalUnit } from "./run-sdk-eval.mjs";

const PROMPT_ID = /^[A-Z][0-9]{2}-P[0-9]{2}$/;

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: run-sdk-batch.mjs --run-dir <out-run> --model <slug> [--runtime sdk|sdk-cloud] [--repo-root <path>] [--parallel-limit n] [--max-followups N] [--followup-model <slug>] [--unit id:variant:repeat]...\n",
  );
  process.exit(2);
}

function optionValue(argv, index, option) {
  const value = argv[index + 1];
  if (value == null || value.startsWith("--")) usage(`Missing value for ${option}`);
  return value;
}

export function parseUnitToken(token) {
  const parts = String(token).split(":");
  const id = parts[0];
  if (!PROMPT_ID.test(id)) usage(`Invalid unit id: ${token}`);
  const variant = parts[1] ? Number(parts[1]) : 0;
  const repeat = parts[2] ? Number(parts[2]) : 1;
  if (!Number.isInteger(variant) || variant < 0) usage(`Invalid variant in ${token}`);
  if (!Number.isInteger(repeat) || repeat < 1) usage(`Invalid repeat in ${token}`);
  return { id, variant, repeat };
}

export function parseSdkBatchArgs(argv) {
  const opts = {
    runDir: null,
    repoRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
    model: null,
    runtime: "sdk",
    parallelLimit: 4,
    units: [],
    maxFollowups: null,
    followupModel: process.env.EVAL_FOLLOWUP_MODEL || null,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--run-dir") opts.runDir = optionValue(argv, i++, arg);
    else if (arg === "--repo-root") opts.repoRoot = optionValue(argv, i++, arg);
    else if (arg === "--model") opts.model = optionValue(argv, i++, arg);
    else if (arg === "--runtime") opts.runtime = normalizeEvalRuntime(optionValue(argv, i++, arg));
    else if (arg === "--parallel-limit") {
      const value = optionValue(argv, i++, arg);
      if (!/^[0-9]+$/.test(value) || Number(value) < 1) usage("--parallel-limit must be >= 1");
      opts.parallelLimit = Number(value);
    } else if (arg === "--unit") {
      opts.units.push(parseUnitToken(optionValue(argv, i++, arg)));
    } else if (arg === "--max-followups") {
      const value = optionValue(argv, i++, arg);
      if (!/^[0-9]+$/.test(value)) usage("--max-followups must be an integer");
      opts.maxFollowups = Number(value);
    } else if (arg === "--followup-model") {
      opts.followupModel = optionValue(argv, i++, arg);
    } else usage(`Unknown option ${arg}`);
  }
  if (!opts.runDir) usage("Missing --run-dir");
  if (!opts.model || opts.model === "unspecified") usage("SDK runtime requires --model <slug>");
  if (opts.units.length === 0) usage("Pass at least one --unit id:variant:repeat");
  return opts;
}

export async function runPool(items, limit, worker) {
  const pending = new Set();
  const results = new Array(items.length);
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const task = Promise.resolve()
      .then(() => worker(item, index))
      .then((value) => {
        results[index] = value;
        pending.delete(task);
        return value;
      })
      .catch((error) => {
        pending.delete(task);
        throw error;
      });
    pending.add(task);
    if (pending.size >= limit) await Promise.race(pending);
  }
  await Promise.all(pending);
  return results;
}

/** Keep one in-flight unit per prompt id so locked scratches are not shared. */
export async function runLockedIdPool(units, parallelLimit, worker) {
  const byId = new Map();
  for (const unit of units) {
    const list = byId.get(unit.id) ?? [];
    list.push(unit);
    byId.set(unit.id, list);
  }
  const queues = [...byId.values()];
  return runPool(queues, parallelLimit, async (queue) => {
    const summaries = [];
    for (const unit of queue) {
      summaries.push(await worker(unit));
    }
    return summaries;
  }).then((groups) => groups.flat());
}

export async function runSdkBatch(opts, { agentFactory = null, followUpResponder = null, followUpAgentFactory = null } = {}) {
  const summaries = await runLockedIdPool(opts.units, opts.parallelLimit, (unit) =>
    runSdkEvalUnit({
      repoRoot: opts.repoRoot,
      runDir: opts.runDir,
      promptId: unit.id,
      variant: unit.variant,
      model: opts.model,
      runtime: opts.runtime ?? "sdk",
      agentFactory,
      maxFollowups: opts.maxFollowups,
      followupModel: opts.followupModel,
      followUpResponder,
      followUpAgentFactory,
    }),
  );
  return {
    ok: summaries.every((row) => row.ok),
    count: summaries.length,
    results: summaries.map((row) => ({
      id: row.id,
      variant: row.variant,
      status: row.status,
      duration_ms: row.duration_ms ?? null,
      usage: row.usage ?? null,
      cost: row.cost ?? null,
      runtime: row.runtime ?? opts.runtime ?? "sdk",
      scratch: row.scratch,
      error: row.error ?? null,
      provider_block: row.provider_block ?? null,
      request_id: row.request_id ?? null,
      turn_count: row.turn_count ?? 1,
      followup_count: row.followup_count ?? 0,
      max_followups: row.max_followups ?? null,
      followup_used: row.followup_used ?? false,
      followup_model: row.followup_model ?? null,
      followup_simulator_usage: row.followup_simulator_usage ?? null,
      turns: row.turns ?? [{ turn: 1, is_followup: false, status: row.status, duration_ms: row.duration_ms ?? null, usage: row.usage ?? null, cost: row.cost ?? null }],
    })),
  };
}

async function main() {
  const opts = parseSdkBatchArgs(process.argv);
  try {
    const payload = await runSdkBatch(opts);
    process.stdout.write(`${JSON.stringify(payload)}\n`);
    if (!payload.ok) process.exit(1);
  } catch (error) {
    process.stderr.write(`${error.message || error}\n`);
    process.exit(1);
  }
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  main();
}

void parseSdkEvalArgs;
