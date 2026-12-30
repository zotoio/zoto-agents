#!/usr/bin/env node
/**
 * Independent Jev (TypeSafe) judge pass over an existing results JSON.
 * Adds `results[].jev_judge` and `meta.jev_judge` (self vs Jev agreement).
 * Never changes `adjudicator_mode` or deterministic-check outcomes. It changes
 * `pass_fail` only when the results are already in adjudicator_mode "jev"
 * (then the headline is re-applied from the new Jev verdicts).
 *
 * Usage:
 *   jev-judge.mjs --results <results.json> [--run-dir <out-run>] [--suite <suite.json>]
 *     [--ids C01-P01,C02-P03] [--limit N] [--model jev-latest] [--max-calls 10]
 *     [--dry-run] [--out <path> | --write]
 *
 * Rows whose self verdict is a majority vote over attempts (repeats/variants)
 * get one Jev request per attempt, against that attempt's variant prompt, and
 * are rolled up the same way. --limit counts rows; --max-calls counts requests.
 *
 * --dry-run builds the requests and prints the call count and estimated cost
 * with no network call. Paid calls need TYPESAFE_API_KEY (or JEV_API_KEY) and
 * refuse to start when the plan exceeds --max-calls.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assessQuestionCapture } from "../../../hooks/capture-complete-lib.mjs";
import { expectedAttemptsForId } from "../../prompt-suite-executor/scripts/expand-dispatch-units.mjs";
import { indexSuitePrompts } from "./scoring-checks-lib.mjs";
import {
  DEFAULT_JEV_MODEL,
  estimatePlanCost,
  jevKeySource,
  applyJevHeadline,
  planJevJudging,
  restoreSelfVerdict,
  runJevPlan,
  summarizeJevJudge,
} from "./jev-judge-lib.mjs";

const USAGE =
  "Usage: jev-judge.mjs --results <results.json> [--run-dir <out-run>] [--suite <suite.json>] [--ids a,b] [--limit N] [--model jev-latest] [--max-calls 10] [--dry-run] [--out <path> | --write]\n";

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

export function parseArgs(argv) {
  const opts = {
    results: null,
    runDir: null,
    suite: null,
    ids: null,
    limit: null,
    model: DEFAULT_JEV_MODEL,
    maxCalls: 10,
    dryRun: false,
    out: null,
    write: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--results") opts.results = optionValue(argv, i++, arg);
    else if (arg === "--run-dir") opts.runDir = optionValue(argv, i++, arg);
    else if (arg === "--suite") opts.suite = optionValue(argv, i++, arg);
    else if (arg === "--ids") opts.ids = optionValue(argv, i++, arg).split(",").map((s) => s.trim()).filter(Boolean);
    else if (arg === "--limit") opts.limit = Number(optionValue(argv, i++, arg));
    else if (arg === "--model") opts.model = optionValue(argv, i++, arg);
    else if (arg === "--max-calls") opts.maxCalls = Number(optionValue(argv, i++, arg));
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--out") opts.out = optionValue(argv, i++, arg);
    else if (arg === "--write") opts.write = true;
    else usage(`Unknown option ${arg}`);
  }
  if (!opts.results) usage();
  if (opts.limit != null && !(opts.limit >= 0)) usage("--limit must be a non-negative number");
  if (!(opts.maxCalls >= 0)) usage("--max-calls must be a non-negative number");
  return opts;
}

function loadJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function repoPath(p) {
  if (!p) return null;
  return p.startsWith("/") ? resolve(p) : resolve(process.env.CURSOR_PROJECT_DIR ?? process.cwd(), p);
}

function loadAssessments(runDir) {
  const out = {};
  if (!runDir || !existsSync(runDir)) return out;
  for (const entry of readdirSync(runDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[A-Z][0-9]{2}-P[0-9]{2}$/.test(entry.name)) continue;
    out[entry.name] = assessQuestionCapture(join(runDir, entry.name), entry.name, {
      expectedAttempts: expectedAttemptsForId(runDir, entry.name),
    });
  }
  return out;
}

export function applyJevResults(doc, results, { model = DEFAULT_JEV_MODEL } = {}) {
  if (doc?.meta?.adjudicator_mode === "jev") {
    const selfAdjudicatorModel = doc.meta.self_adjudicator_model ?? null;
    results = results.map((row) => applyJevHeadline(restoreSelfVerdict(row), { selfAdjudicatorModel }));
  }
  const summary = summarizeJevJudge(results);
  return {
    ...doc,
    meta: { ...(doc.meta ?? {}), ...(summary ? { jev_judge: { ...summary, requested_model: model } } : {}) },
    results,
  };
}

async function main() {
  const opts = parseArgs(process.argv);
  const resultsPath = repoPath(opts.results);
  if (!existsSync(resultsPath)) {
    process.stderr.write(`Results not found: ${resultsPath}\n`);
    process.exit(1);
  }
  const doc = loadJson(resultsPath);
  const runDir = repoPath(opts.runDir ?? doc.meta?.run_dir ?? null);
  const suitePath = [
    opts.suite,
    runDir ? join(runDir, "suite.json") : null,
    doc.meta?.suite_snapshot,
    doc.meta?.suite_json,
  ]
    .map(repoPath)
    .find((p) => p && existsSync(p));
  const suiteById = suitePath ? indexSuitePrompts(loadJson(suitePath)) : {};
  const assessments = loadAssessments(runDir);

  const plan = planJevJudging(doc, { suiteById, assessments, ids: opts.ids, limit: opts.limit, model: opts.model, runDir: runDir && existsSync(runDir) ? runDir : null });
  const estimate = estimatePlanCost(plan);
  const skipped = plan.filter((item) => item.action === "skip");
  process.stderr.write(
    `Jev plan: ${estimate.calls} call(s) over ${estimate.rows} row(s), ${skipped.length} skipped (no paid call), est ${estimate.est_input_tokens} input tokens, est USD ${estimate.est_cost_usd.toFixed(6)}; suite ${suitePath ? "found" : "missing"}, run dir ${Object.keys(assessments).length ? "found" : "missing (excerpts only)"}.\n`,
  );
  if (opts.dryRun) {
    process.stdout.write(`${JSON.stringify({ dry_run: true, ...estimate, skipped: skipped.map(({ id, reason }) => ({ id, reason })) }, null, 2)}\n`);
    return;
  }
  if (estimate.calls > opts.maxCalls) {
    process.stderr.write(`Refusing: ${estimate.calls} paid Jev calls exceeds --max-calls ${opts.maxCalls}. Use --limit/--ids or raise --max-calls after approval.\n`);
    process.exit(3);
  }
  const keySource = jevKeySource();
  if (estimate.calls > 0 && !keySource) {
    process.stderr.write("No Jev key: set TYPESAFE_API_KEY (or JEV_API_KEY).\n");
    process.exit(1);
  }
  const results = await runJevPlan(doc, plan, {
    model: opts.model,
    onProgress: (id, jev) =>
      process.stderr.write(`  ${id}: ${jev.status}${jev.verdict ? ` jev=${jev.verdict}` : ""}${jev.self_verdict ? ` self=${jev.self_verdict}` : ""}${jev.error ? ` (${jev.error})` : ""}\n`),
  });
  const updated = applyJevResults(doc, results, { model: opts.model });
  const text = `${JSON.stringify(updated, null, 2)}\n`;
  if (opts.out) writeFileSync(repoPath(opts.out), text, "utf8");
  else if (opts.write) writeFileSync(resultsPath, text, "utf8");
  else process.stdout.write(text);
  const s = updated.meta.jev_judge;
  if (s) {
    process.stderr.write(
      `Jev: judged ${s.judged}, skipped ${s.skipped}, errors ${s.errors}; agreement ${s.agreement.agree}/${s.agreement.compared}; ${s.usage.input_tokens} input tokens, USD ${s.cost_usd.toFixed(6)}.\n`,
    );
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
  main().catch((error) => {
    process.stderr.write(`jev-judge failed: ${error?.message ?? error}\n`);
    process.exit(1);
  });
}
