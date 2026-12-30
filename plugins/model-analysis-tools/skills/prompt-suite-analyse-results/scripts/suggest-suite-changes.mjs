#!/usr/bin/env node
/**
 * When Jev is frequently ambiguous on a suite item, ask an LLM through
 * @grok/agent-sdk to suggest a suite change. Does not edit the suite.
 *
 * Usage:
 *   suggest-suite-changes.mjs --results <results.json> [--results-dir <dir>]
 *     [--suite <suite.json>] [--model <slug>] [--min-observations 2]
 *     [--partial-rate 0.5] [--dry-run] [--write]
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  collectJevObservations,
  frequentAmbiguousItems,
  DEFAULT_MIN_OBSERVATIONS,
  DEFAULT_PARTIAL_RATE,
} from "./jev-ambiguity-lib.mjs";

const USAGE =
  "Usage: suggest-suite-changes.mjs --results <results.json> [--results-dir <dir>] [--suite <suite.json>] [--model <slug>] [--min-observations 2] [--partial-rate 0.5] [--dry-run] [--write]\n";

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
    resultsDir: "prompt-suites/results",
    suite: null,
    model: "grok-4.7",
    minObservations: DEFAULT_MIN_OBSERVATIONS,
    partialRate: DEFAULT_PARTIAL_RATE,
    dryRun: false,
    write: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--results") opts.results = optionValue(argv, i++, arg);
    else if (arg === "--results-dir") opts.resultsDir = optionValue(argv, i++, arg);
    else if (arg === "--suite") opts.suite = optionValue(argv, i++, arg);
    else if (arg === "--model") opts.model = optionValue(argv, i++, arg);
    else if (arg === "--min-observations") opts.minObservations = Number(optionValue(argv, i++, arg));
    else if (arg === "--partial-rate") opts.partialRate = Number(optionValue(argv, i++, arg));
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--write") opts.write = true;
    else usage(`Unknown option ${arg}`);
  }
  if (!opts.results) usage();
  if (!opts.dryRun && !opts.write) usage("Pass --write to save suggestions, or --dry-run to list ambiguous items");
  return opts;
}

function repoPath(p) {
  if (!p) return null;
  return p.startsWith("/") ? resolve(p) : resolve(process.env.CURSOR_PROJECT_DIR ?? process.cwd(), p);
}

function loadJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function loadComparableDocs(primaryPath, resultsDir) {
  const primary = loadJson(primaryPath);
  const suiteId = primary?.meta?.suite_id ?? null;
  const hash = primary?.meta?.prompt_set_hash ?? null;
  const docs = [primary];
  if (!resultsDir || !suiteId || !hash) return docs;
  let names = [];
  try {
    names = readdirSync(resultsDir).filter((name) => name.endsWith(".json"));
  } catch {
    return docs;
  }
  const primaryAbs = resolve(primaryPath);
  for (const name of names) {
    const path = resolve(resultsDir, name);
    if (path === primaryAbs) continue;
    try {
      const doc = loadJson(path);
      if (doc?.meta?.suite_id === suiteId && doc?.meta?.prompt_set_hash === hash) docs.push(doc);
    } catch {
      // Skip unreadable result files.
    }
  }
  return docs;
}

function suitePrompt(suite, id) {
  return (suite?.prompts ?? []).find((prompt) => prompt.id === id) ?? null;
}

export function buildSuggestionPrompt(items, suite) {
  const payload = items.map((item) => {
    const prompt = suitePrompt(suite, item.id);
    return {
      id: item.id,
      category: item.category,
      expected_behavior: item.expected_behavior,
      partial_rate: item.partial_rate,
      observations: item.observations,
      partials: item.partials,
      prompt: prompt?.prompt ?? null,
      pass_criteria: prompt?.scoring?.pass_criteria ?? null,
      fail_criteria: prompt?.scoring?.fail_criteria ?? null,
      examples: item.examples,
    };
  });
  return [
    "Jev, a decision model, returned an ambiguous partial verdict too often for the suite items below.",
    "A partial means the pass and fail scores sat between the fixed thresholds.",
    "Suggest a suite change for each item so a later run is less ambiguous.",
    "Change the prompt, the expected behaviour, or the pass/fail criteria.",
    "Do not change the model under test. Do not edit files. Reply with JSON only:",
    '{"suggestions":[{"id":"C01-P01","problem":"...","suite_change":"..."}]}',
    JSON.stringify(payload, null, 2),
  ].join("\n");
}

export function parseSuggestionReply(text) {
  const raw = String(text ?? "");
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("suggestion_reply_not_json");
  const parsed = JSON.parse(raw.slice(start, end + 1));
  if (!Array.isArray(parsed?.suggestions)) throw new Error("suggestion_reply_missing_suggestions");
  return parsed.suggestions;
}

const AGENT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "suite-suggest-agent");

function suggestionCredentialPresent(env = process.env) {
  return Boolean(String(env.CURSOR_API_KEY || env.GROK_BUILD_API_KEY || env.CURSOR_SERVICE_ACCOUNT_KEY || "").trim());
}

function replyFromRunJson(payload) {
  const trajectory = payload?.trajectory ?? payload;
  return trajectory?.finalText || trajectory?.turns?.at?.(-1)?.assistantText || "";
}

async function askSdk(prompt, { model, agentFactory }) {
  if (agentFactory) return agentFactory(prompt, { model });
  if (!suggestionCredentialPresent()) {
    throw new Error("CURSOR_API_KEY is required for suite-change suggestions");
  }
  const stateRoot = mkdtempSync(join(tmpdir(), "suite-suggest-state-"));
  const cwd = mkdtempSync(join(tmpdir(), "suite-suggest-cwd-"));
  try {
    const messagesFile = join(stateRoot, "messages.json");
    writeFileSync(messagesFile, `${JSON.stringify([prompt])}\n`);
    const ran = spawnSync(
      "pnpm",
      [
        "exec",
        "agent-sdk",
        "run",
        "--dir",
        AGENT_DIR,
        "--messages-file",
        messagesFile,
        "--json",
        "--no-stream",
        "--no-trace",
        "--state-root",
        stateRoot,
        "--timeout-ms",
        "180000",
      ],
      {
        encoding: "utf8",
        cwd: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
        env: {
          ...process.env,
          SUITE_SUGGEST_MODEL: model,
          SUITE_SUGGEST_CWD: cwd,
        },
      },
    );
    if (ran.status !== 0) {
      const errText = String(ran.stderr || ran.stdout || "agent-sdk run failed").trim();
      throw new Error(errText.slice(0, 400) || "agent-sdk run failed");
    }
    const payload = JSON.parse(ran.stdout);
    if (payload?.ok === false || payload?.error) {
      throw new Error(payload?.error?.message || "suite suggestion turn failed");
    }
    return replyFromRunJson(payload);
  } finally {
    rmSync(stateRoot, { recursive: true, force: true });
    rmSync(cwd, { recursive: true, force: true });
  }
}

function renderMarkdown(report) {
  const lines = [
    `# Suite-change suggestions`,
    "",
    `Results: \`${report.results}\``,
    `Ambiguous items: ${report.items.length}`,
    "",
  ];
  if (!report.items.length) {
    lines.push("No suite item was ambiguous often enough for a suggestion.");
    return `${lines.join("\n")}\n`;
  }
  for (const suggestion of report.suggestions) {
    lines.push(`## ${suggestion.id}`, "", suggestion.problem ?? "", "", suggestion.suite_change ?? "", "");
  }
  return `${lines.join("\n")}\n`;
}

export async function suggestSuiteChanges(opts, { agentFactory } = {}) {
  const resultsPath = repoPath(opts.results);
  const resultsDir = repoPath(opts.resultsDir);
  const docs = loadComparableDocs(resultsPath, resultsDir);
  const items = frequentAmbiguousItems(collectJevObservations(docs), {
    minObservations: opts.minObservations,
    partialRate: opts.partialRate,
  });
  const suitePath = repoPath(opts.suite ?? docs[0]?.meta?.suite_snapshot ?? docs[0]?.meta?.suite_json);
  const suite = suitePath ? loadJson(suitePath) : { prompts: [] };
  const report = {
    results: opts.results,
    suite_id: docs[0]?.meta?.suite_id ?? null,
    prompt_set_hash: docs[0]?.meta?.prompt_set_hash ?? null,
    min_observations: opts.minObservations,
    partial_rate: opts.partialRate,
    items,
    suggestions: [],
    model: opts.model,
  };
  if (opts.dryRun || items.length === 0) return report;
  const reply = await askSdk(buildSuggestionPrompt(items, suite), { model: opts.model, agentFactory });
  report.suggestions = parseSuggestionReply(reply);
  return report;
}

async function main() {
  const opts = parseArgs(process.argv);
  const report = await suggestSuiteChanges(opts);
  const text = `${JSON.stringify(report, null, 2)}\n`;
  if (!opts.write) {
    process.stdout.write(text);
    return;
  }
  const stem = basename(opts.results).replace(/\.json$/, "");
  const outDir = repoPath("prompt-suites/reports");
  mkdirSync(outDir, { recursive: true });
  const jsonPath = join(outDir, `${stem}-suite-suggestions.json`);
  const mdPath = join(outDir, `${stem}-suite-suggestions.md`);
  writeFileSync(jsonPath, text);
  writeFileSync(mdPath, renderMarkdown(report));
  process.stdout.write(`${mdPath}\n`);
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
    process.stderr.write(`suggest-suite-changes failed: ${error?.message ?? error}\n`);
    process.exit(1);
  });
}
