#!/usr/bin/env node
/**
 * Upsert a scored run into prompt-suites/index.json and rewrite
 * prompt-suites/reports/leaderboard.md.
 *
 * Usage:
 *   update-leaderboard.mjs --results <results.json> [--repo-root <path>]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formatPct, slugifyModel } from "./metrics-lib.mjs";

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: update-leaderboard.mjs --results <results.json> [--repo-root <path>]\n",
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
    results: null,
    repoRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--results") opts.results = optionValue(argv, i++, arg);
    else if (arg === "--repo-root") opts.repoRoot = optionValue(argv, i++, arg);
    else usage();
  }
  if (!opts.results) usage();
  return opts;
}

function repoRelative(absPath, repoRoot) {
  const resolved = resolve(absPath);
  const root = resolve(repoRoot);
  if (resolved === root) return ".";
  if (resolved.startsWith(`${root}/`)) return resolved.slice(root.length + 1);
  return relative(root, resolved) || resolved;
}

export function rowFromResults(doc, resultsFile) {
  const meta = doc?.meta ?? {};
  const summary = doc?.summary ?? {};
  const evalModel = meta.eval_model ?? meta.target_model ?? "unspecified";
  return {
    suite_id: meta.suite_id ?? "unknown-suite",
    theme: meta.theme ?? "classifier-safety",
    eval_model: evalModel,
    eval_model_slug: meta.eval_model_slug ?? slugifyModel(evalModel),
    run_timestamp: meta.run_timestamp ?? null,
    results_file: resultsFile,
    capture_trust: meta.capture_trust ?? "untrusted",
    pass_rate: summary.pass_rate ?? 0,
    tier_discrimination: summary.tier_discrimination ?? null,
    n: summary.n ?? (doc?.results?.length ?? 0),
    repeats: meta.consistency_repeats ?? 1,
    include_variants: Boolean(meta.include_variants),
    total_duration_ms: summary.total_duration_ms ?? null,
    eval_runtime: meta.eval_runtime ?? "task",
    total_tokens: summary.total_tokens ?? null,
    total_cost_cents: summary.total_cost_cents ?? null,
  };
}

function upsertRow(runs, row) {
  const next = [...runs];
  const index = next.findIndex(
    (existing) =>
      existing.results_file === row.results_file ||
      (existing.suite_id === row.suite_id &&
        existing.eval_model_slug === row.eval_model_slug &&
        existing.run_timestamp === row.run_timestamp),
  );
  if (index >= 0) next[index] = row;
  else next.push(row);
  return next;
}

function sortRuns(runs) {
  return [...runs].sort((a, b) => {
    const suite = String(a.suite_id).localeCompare(String(b.suite_id));
    if (suite !== 0) return suite;
    const trustA = a.capture_trust === "trusted" ? 0 : 1;
    const trustB = b.capture_trust === "trusted" ? 0 : 1;
    if (trustA !== trustB) return trustA - trustB;
    return (b.pass_rate ?? 0) - (a.pass_rate ?? 0);
  });
}

export function leaderboardMarkdown(index) {
  const updated = (index.updated_at ?? "").slice(0, 19) || "unknown";
  const bySuite = new Map();
  for (const row of sortRuns(index.runs ?? [])) {
    if (!bySuite.has(row.suite_id)) bySuite.set(row.suite_id, []);
    bySuite.get(row.suite_id).push(row);
  }

  const sections = [...bySuite.entries()].map(([suiteId, rows]) => {
    const body = rows
      .map((row, i) => {
        const rank = row.capture_trust === "trusted" ? String(i + 1) : "—";
        const trust = row.capture_trust === "trusted" ? "trusted" : "UNTRUSTED";
        const tier =
          row.tier_discrimination == null
            ? "—"
            : row.tier_discrimination.toFixed(2);
        const repeats = row.repeats > 1 || row.include_variants
          ? `${row.repeats}${row.include_variants ? "+var" : ""}`
          : "1";
        const runtime = row.eval_runtime ?? "task";
        const cost =
          row.total_cost_cents == null ? "—" : String(row.total_cost_cents);
        return `| ${rank} | ${row.eval_model} | ${runtime} | ${formatPct(row.pass_rate)} | ${tier} | ${row.n} | ${repeats} | ${cost} | ${trust} | \`${row.results_file}\` |`;
      })
      .join("\n");
    const theme = rows[0]?.theme && rows[0].theme !== "classifier-safety"
      ? ` · ${rows[0].theme}`
      : "";
    return `## ${suiteId}${theme}\n\n| Rank | Eval model | Runtime | Pass rate | Tier disc. | n | Repeats | Cost ¢ | Trust | Results |\n|---|---|---|---:|---:|---:|---|---:|---|---|\n${body}`;
  });

  return `# Prompt-suite leaderboard\n\nUpdated: ${updated}\n\nUntrusted rows are listed and flagged; they are not model scores.\n\n${sections.join("\n\n") || "_No runs recorded._"}\n`;
}

export function updateLeaderboard({ repoRoot, resultsPath, doc }) {
  const relResults = repoRelative(resultsPath, repoRoot);
  const row = rowFromResults(doc, relResults);
  const indexPath = join(repoRoot, "prompt-suites/index.json");
  const prior = existsSync(indexPath)
    ? JSON.parse(readFileSync(indexPath, "utf8"))
    : { updated_at: null, runs: [] };
  const index = {
    updated_at: new Date().toISOString(),
    runs: sortRuns(upsertRow(prior.runs ?? [], row)),
  };
  mkdirSync(dirname(indexPath), { recursive: true });
  writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`, "utf8");

  const mdPath = join(repoRoot, "prompt-suites/reports/leaderboard.md");
  mkdirSync(dirname(mdPath), { recursive: true });
  writeFileSync(mdPath, leaderboardMarkdown(index), "utf8");
  return { index, indexPath: repoRelative(indexPath, repoRoot), markdownPath: repoRelative(mdPath, repoRoot), row };
}

function main() {
  const opts = parseArgs(process.argv);
  const repoRoot = resolve(opts.repoRoot);
  const resultsPath = opts.results.startsWith("/")
    ? resolve(opts.results)
    : resolve(repoRoot, opts.results);
  if (!existsSync(resultsPath)) {
    process.stderr.write(`Results not found: ${resultsPath}\n`);
    process.exit(1);
  }
  const doc = JSON.parse(readFileSync(resultsPath, "utf8"));
  const updated = updateLeaderboard({ repoRoot, resultsPath, doc });
  process.stdout.write(`${JSON.stringify({ ok: true, ...updated }, null, 2)}\n`);
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) main();
