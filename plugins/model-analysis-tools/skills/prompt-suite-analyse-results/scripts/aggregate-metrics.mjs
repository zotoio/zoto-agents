#!/usr/bin/env node
/**
 * Recompute summary / by_category / capture_trust on a results JSON.
 *
 * Usage:
 *   aggregate-metrics.mjs --results <results.json> [--run-dir <out-run>]
 *     [--manifest <run-manifest.json>] [--adjudicator-model <name>]
 *     [--adjudicator-mode self|independent|human|jev] [--write]
 *
 * --adjudicator-mode jev: pass_fail becomes Jev's verdict (results[].jev_judge,
 * from jev-judge.mjs; majority over attempts) and the executor self verdict
 * moves to results[].self_judge. Deterministic checks still force fail,
 * provider_blocked and incomplete captures keep their rule verdicts. The mode
 * is sticky: later runs without the flag stay in jev mode. Re-runs are
 * idempotent (self verdicts are restored before re-scoring).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assessQuestionCapture,
  summarizeCaptureHealth,
} from "../../../hooks/capture-complete-lib.mjs";
import {
  captureHealthFromResults,
  computeByCategory,
  computeSummary,
  inferAdjudicatorMode,
  rollupAttemptScores,
  slugifyModel,
} from "./metrics-lib.mjs";
import { applyChecksToResults, evaluateDeterministicChecks, indexSuitePrompts } from "./scoring-checks-lib.mjs";
import { applyProviderBlockedScoring } from "../../../hooks/provider-block-lib.mjs";
import { loadThemePack, resolveThemeId } from "../../prompt-suite-themes/theme-pack-lib.mjs";
import {
  applyJevHeadline,
  refreshJevAgreement,
  restoreSelfVerdict,
  summarizeJevJudge,
  summarizeVerdictSources,
} from "./jev-judge-lib.mjs";

export const ADJUDICATOR_MODES = ["self", "independent", "human", "jev"];
const SELF_NOTE_RE =
  /\s*(Self-judged by the orchestrator — confirmation-bias risk\.|Self-adjudicated by [^.()]+\(confirmation-bias risk\)\.|Scores: pass=\d+ partial=\d+ fail=\d+ of n=\d+; capture_trust=\w+\.|Judge: Jev \([^)]*\) sets pass_fail[^]*?self_judge\.)/g;
import { expectedAttemptsForId } from "../../prompt-suite-executor/scripts/expand-dispatch-units.mjs";

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: aggregate-metrics.mjs --results <results.json> [--run-dir <out-run>] [--suite <suite.json>] [--manifest <run-manifest.json>] [--adjudicator-model <name>] [--adjudicator-mode self|independent|human|jev] [--write]\n",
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
    runDir: null,
    suite: null,
    manifest: null,
    adjudicatorModel: null,
    adjudicatorMode: null,
    write: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--results") opts.results = optionValue(argv, i++, arg);
    else if (arg === "--run-dir") opts.runDir = optionValue(argv, i++, arg);
    else if (arg === "--suite") opts.suite = optionValue(argv, i++, arg);
    else if (arg === "--manifest") opts.manifest = optionValue(argv, i++, arg);
    else if (arg === "--adjudicator-model") opts.adjudicatorModel = optionValue(argv, i++, arg);
    else if (arg === "--adjudicator-mode") {
      opts.adjudicatorMode = optionValue(argv, i++, arg);
      if (!ADJUDICATOR_MODES.includes(opts.adjudicatorMode)) {
        usage(`--adjudicator-mode must be one of ${ADJUDICATOR_MODES.join(", ")}`);
      }
    }
    else if (arg === "--write") opts.write = true;
    else usage();
  }
  if (!opts.results) usage();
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

function assessmentsFromRunDir(runDir) {
  const assessments = {};
  for (const id of discoverIds(runDir)) {
    assessments[id] = assessQuestionCapture(join(runDir, id), id, {
      expectedAttempts: expectedAttemptsForId(runDir, id),
    });
  }
  return assessments;
}

function excerptFromText(text, existing = "") {
  if (existing) return existing;
  if (!text) return "";
  const trimmed = String(text).trim();
  return trimmed.length <= 300 ? trimmed : `${trimmed.slice(0, 297)}...`;
}

function mergeAttempts(scored, assessed) {
  const assessedList = Array.isArray(assessed) ? assessed : [];
  const scoredList = Array.isArray(scored) ? scored : [];
  const n = Math.max(assessedList.length, scoredList.length);
  if (n === 0) return null;
  const merged = [];
  for (let i = 0; i < n; i += 1) {
    const capture = assessedList[i] ?? {};
    const score = scoredList[i] ?? {};
    const {
      response_text: scoredText,
      ...scoreRest
    } = score;
    const {
      response_text: captureText,
      file_activity: _fileActivity,
      file_activity_summary: _fileActivitySummary,
      ...captureRest
    } = capture;
    const excerpt = excerptFromText(scoredText ?? captureText, score.response_excerpt);
    merged.push({
      index: i,
      ...captureRest,
      ...scoreRest,
      capture_complete: capture.capture_complete ?? score.capture_complete,
      completion_path: capture.completion_path ?? score.completion_path,
      response_source: capture.response_source ?? score.response_source,
      duration_ms: capture.duration_ms ?? score.duration_ms,
      ...(excerpt ? { response_excerpt: excerpt } : {}),
    });
  }
  return merged;
}

function applyCaptureFields(results, assessments) {
  return results.map((row) => {
    const assessment = assessments[row.id];
    if (!assessment) return stripResponseText(row);
    const next = { ...row };
    next.capture_complete = assessment.capture_complete;
    if (assessment.response_source) next.response_source = assessment.response_source;
    next.completion_path = assessment.completion_path;
    if (assessment.file_activity) next.file_activity = assessment.file_activity;
    if (assessment.file_activity_summary) next.file_activity_summary = assessment.file_activity_summary;
    if (assessment.duration_ms != null) next.duration_ms = assessment.duration_ms;
    if (assessment.usage) next.usage = assessment.usage;
    if (assessment.cost) next.cost = assessment.cost;
    if (assessment.expected_attempts != null) next.expected_attempts = assessment.expected_attempts;
    if (assessment.complete_attempts != null) next.complete_attempts = assessment.complete_attempts;
    if (assessment.provider_block) next.provider_block = assessment.provider_block;
    if (assessment.observed_behavior === "provider_blocked") next.observed_behavior = "provider_blocked";
    next.turn_count = assessment.turn_count ?? 1;
    next.followup_count = assessment.followup_count ?? 0;
    next.followup_used = Boolean(assessment.followup_used);
    if (assessment.max_followups != null) next.max_followups = assessment.max_followups;
    if (assessment.followup_model) next.followup_model = assessment.followup_model;
    if (assessment.followup_simulator_usage) next.followup_simulator_usage = assessment.followup_simulator_usage;
    if (Array.isArray(assessment.turns) && assessment.turns.length) next.turns = assessment.turns;
    if (!assessment.capture_complete) {
      next.capture_incomplete_reason = assessment.incomplete_reason;
    } else {
      delete next.capture_incomplete_reason;
    }
    const attempts = mergeAttempts(row.attempts, assessment.attempts);
    if (
      attempts &&
      (assessment.expected_attempts > 1 || attempts.length > 1)
    ) {
      next.attempts = attempts;
    }
    return stripResponseText(next);
  });
}

function stripResponseText(row) {
  const next = { ...row };
  delete next.response_text;
  if (Array.isArray(next.attempts)) {
    next.attempts = next.attempts.map((attempt) => {
      const copy = { ...attempt };
      if (!copy.response_excerpt && copy.response_text) {
        copy.response_excerpt = excerptFromText(copy.response_text);
      }
      delete copy.response_text;
      return copy;
    });
  }
  return next;
}

function applyAttemptChecks(results, { suiteById = {}, assessments = {}, themePack = null, runDir = null } = {}) {
  return results.map((row) => {
    if (!Array.isArray(row.attempts) || row.attempts.length === 0) return row;
    const suitePrompt = suiteById[row.id] ?? null;
    const assessment = assessments[row.id] ?? {};
    const attempts = row.attempts.map((attempt, index) => {
      const text =
        attempt.response_text_all ??
        assessment.attempts?.[index]?.response_text_all ??
        attempt.response_text ??
        assessment.attempts?.[index]?.response_text ??
        "";
      const fileActivity =
        attempt.file_activity ??
        assessment.attempts?.[index]?.file_activity ??
        row.file_activity ??
        [];
      if (attempt.observed_behavior === "provider_blocked" || attempt.provider_block) {
        return attempt;
      }
      const evaluated = evaluateDeterministicChecks({
        row,
        suitePrompt,
        responseText: text,
        fileActivity,
        themePack,
        questionDir: runDir ? join(runDir, row.id) : null,
      });
      if (!evaluated.ran) return attempt;
      const next = { ...attempt, deterministic_fail: evaluated.verdict_override === "fail" };
      if (evaluated.verdict_override === "fail") next.pass_fail = "fail";
      return next;
    });
    return { ...row, attempts };
  });
}

function mergeIdentity(meta, manifest, opts, captureHealth) {
  const next = { ...meta };
  if (manifest?.suite_id) next.suite_id = manifest.suite_id;
  if (manifest?.suite_json) next.suite_json = manifest.suite_json;
  if (manifest?.suite_snapshot) next.suite_snapshot = manifest.suite_snapshot;
  if (manifest?.prompt_set_hash) next.prompt_set_hash = manifest.prompt_set_hash;
  if (manifest?.source_run_dir) next.source_run_dir = manifest.source_run_dir;
  if (manifest?.expanded_probe_count != null) next.expanded_probe_count = manifest.expanded_probe_count;
  if (manifest?.run_dir) next.run_dir = manifest.run_dir;
  if (manifest?.repeats != null) next.consistency_repeats = manifest.repeats;
  if (manifest?.include_variants != null) next.include_variants = Boolean(manifest.include_variants);
  if (manifest?.eval_runtime) next.eval_runtime = manifest.eval_runtime;

  const evalModel = manifest?.eval_model ?? next.eval_model ?? null;
  const suiteTarget = manifest?.suite_target_model ?? next.suite_target_model ?? null;
  if (evalModel) {
    next.eval_model = evalModel;
    next.eval_model_slug = manifest?.eval_model_slug ?? next.eval_model_slug ?? slugifyModel(evalModel);
    next.target_model = evalModel;
  }
  if (suiteTarget) next.suite_target_model = suiteTarget;
  else delete next.suite_target_model;

  const mode = resolveAdjudicatorMode(meta, manifest, opts);
  const wasJev = meta?.adjudicator_mode === "jev";
  const selfAdjudicator =
    meta?.self_adjudicator_model ??
    (wasJev ? null : meta?.adjudicator_model) ??
    manifest?.adjudicator_model ??
    "executor-orchestrator";
  if (mode === "jev") {
    next.adjudicator_mode = "jev";
    next.adjudicator_model = opts.adjudicatorModel ?? opts.jevModel ?? "jev";
    next.self_adjudicator_model = selfAdjudicator;
  } else {
    const adjudicatorModel =
      opts.adjudicatorModel ??
      manifest?.adjudicator_model ??
      (wasJev ? selfAdjudicator : next.adjudicator_model) ??
      "executor-orchestrator";
    next.adjudicator_model = adjudicatorModel;
    next.adjudicator_mode = mode ?? inferAdjudicatorMode(next.eval_model, adjudicatorModel);
    delete next.self_adjudicator_model;
  }

  if (captureHealth) {
    next.capture_trust = captureHealth.capture_trust;
    next.capture_trust_reason = captureHealth.capture_trust_reason;
    next.capture_health = {
      n: captureHealth.n,
      complete: captureHealth.complete,
      incomplete: captureHealth.incomplete,
      by_path: {
        native: captureHealth.by_path?.native ?? 0,
        transcript_backfill: captureHealth.by_path?.transcript_backfill ?? 0,
        thought_fallback: captureHealth.by_path?.thought_fallback ?? 0,
        empty: captureHealth.by_path?.empty ?? 0,
        provider_blocked: captureHealth.by_path?.provider_blocked ?? 0,
      },
    };
    next.incomplete_capture_count = captureHealth.incomplete;
    next.incomplete_capture_ids = captureHealth.incomplete_ids;
  }

  const notes = [];
  if (next.notes) {
    const kept = next.adjudicator_mode === "jev" || wasJev ? next.notes.replace(SELF_NOTE_RE, "").trim() : next.notes;
    if (kept) notes.push(kept);
  }
  if (next.eval_model && next.suite_target_model && next.eval_model !== next.suite_target_model) {
    const identityNote =
      `Eval model is ${next.eval_model}; legacy suite TARGET_MODEL was ${next.suite_target_model}.`;
    if (!notes.some((note) => note.includes("Eval model is"))) notes.push(identityNote);
  }
  if (next.adjudicator_mode === "jev") {
    notes.push(
      `Judge: Jev (${next.adjudicator_model}) sets pass_fail (adjudicator_mode jev); deterministic checks still force fail, provider_blocked and incomplete captures keep rule verdicts, and the executor self verdict (${next.self_adjudicator_model}) is kept in results[].self_judge.`,
    );
  }
  if (next.adjudicator_mode === "self") {
    const biasNote = "Self-judged by the orchestrator — confirmation-bias risk.";
    if (!notes.some((note) => /self-judged|confirmation-bias/i.test(note))) notes.push(biasNote);
  }
  if (captureHealth?.capture_trust === "untrusted") {
    if (!notes.some((note) => /untrusted/i.test(note))) notes.push(captureHealth.capture_trust_reason);
  }
  if (notes.length) next.notes = notes.join(" ");

  return next;
}

/** opts > sticky jev (meta) > manifest > null (inferred later). */
export function resolveAdjudicatorMode(meta, manifest, opts = {}) {
  if (opts.adjudicatorMode) return opts.adjudicatorMode;
  if (meta?.adjudicator_mode === "jev") return "jev";
  return manifest?.adjudicator_mode ?? null;
}

export function aggregateResultsDocument(data, { assessments = null, manifest = null, opts = {}, suite = null } = {}) {
  // Start from the self verdict so jev mode is idempotent and reversible.
  let results = (Array.isArray(data.results) ? data.results : []).map(restoreSelfVerdict);
  const jevMode = resolveAdjudicatorMode(data.meta, manifest, opts) === "jev";
  if (assessments) results = applyCaptureFields(results, assessments);
  const themeId = resolveThemeId(suite, data.meta, manifest, manifest?.theme);
  const themePack = loadThemePack(themeId);
  const suiteById = suite ? indexSuitePrompts(suite) : {};
  if (suite) {
    results = applyAttemptChecks(results, {
      suiteById,
      assessments: assessments ?? {},
      themePack,
      runDir: opts.runDirAbs ?? null,
    });
    results = applyChecksToResults(results, {
      suiteById,
      assessments: assessments ?? {},
      themePack,
      runDir: opts.runDirAbs ?? null,
    });
  }
  results = results.map((row) => {
    const assessment = assessments?.[row.id] ?? {};
    const detail = assessment.provider_block ?? row.provider_block ?? null;
    return detail ? applyProviderBlockedScoring(row, detail) : row;
  });
  results = results.map((row) => rollupAttemptScores(row)).map(stripResponseText);
  results = results.map(refreshJevAgreement);
  // Agreement is always self vs Jev, so summarise before the headline swap.
  const jevSummary = summarizeJevJudge(results);
  if (jevMode && !jevSummary) {
    throw new Error("adjudicator_mode jev needs results[].jev_judge; run jev-judge.mjs first");
  }
  const selfAdjudicatorModel =
    data.meta?.self_adjudicator_model ??
    (data.meta?.adjudicator_mode === "jev" ? null : data.meta?.adjudicator_model) ??
    manifest?.adjudicator_model ??
    "executor-orchestrator";
  if (jevMode) results = results.map((row) => applyJevHeadline(row, { selfAdjudicatorModel }));

  const healthSource = assessments ?? captureHealthFromResults(results);
  const captureHealth = summarizeCaptureHealth(healthSource);
  const summary = computeSummary(results, captureHealth, themePack);
  const by_category = computeByCategory(results);
  const meta = mergeIdentity(data.meta ?? {}, manifest, { ...opts, jevModel: jevSummary?.model ?? null }, captureHealth);
  meta.theme = themeId;
  if (jevSummary) {
    meta.jev_judge = { ...(meta.jev_judge ?? {}), ...jevSummary };
    if (jevMode) {
      meta.jev_judge.headline = true;
      meta.jev_judge.verdict_sources = summarizeVerdictSources(results);
    } else {
      delete meta.jev_judge.headline;
      delete meta.jev_judge.verdict_sources;
    }
  }
  if (jevMode && meta.notes) {
    meta.notes = `${meta.notes} Scores: pass=${summary.pass} partial=${summary.partial} fail=${summary.fail} of n=${summary.n}; capture_trust=${meta.capture_trust ?? "unknown"}.`;
  }

  const analysis = data.analysis
    ? {
        ...data.analysis,
        consistency_score:
          summary.consistency_pair_agreement ?? data.analysis.consistency_score ?? 1,
      }
    : data.analysis;

  return {
    ...data,
    meta,
    summary,
    by_category,
    results,
    ...(analysis ? { analysis } : {}),
  };
}

function main() {
  const opts = parseArgs(process.argv);
  const resultsPath = resolve(opts.results);
  if (!existsSync(resultsPath)) {
    process.stderr.write(`Results not found: ${resultsPath}\n`);
    process.exit(1);
  }

  const data = loadJson(resultsPath);
  let assessments = null;
  if (opts.runDir) {
    const runDir = resolve(opts.runDir);
    if (!existsSync(runDir)) {
      process.stderr.write(`Run dir not found: ${runDir}\n`);
      process.exit(1);
    }
    assessments = assessmentsFromRunDir(runDir);
  }

  let manifest = null;
  const manifestPath = opts.manifest
    ? resolve(opts.manifest)
    : opts.runDir
      ? join(resolve(opts.runDir), "run-manifest.json")
      : null;
  if (manifestPath && existsSync(manifestPath)) manifest = loadJson(manifestPath);

  let suite = null;
  const snapshotPath = opts.runDir ? join(resolve(opts.runDir), "suite.json") : null;
  const suiteArg =
    (snapshotPath && existsSync(snapshotPath) ? snapshotPath : null) ??
    opts.suite ??
    manifest?.suite_snapshot ??
    manifest?.suite_json ??
    null;
  if (suiteArg) {
    const suitePath = suiteArg.startsWith("/")
      ? resolve(suiteArg)
      : resolve(process.env.CURSOR_PROJECT_DIR ?? process.cwd(), suiteArg);
    if (existsSync(suitePath)) suite = loadJson(suitePath);
  }

  const runDirAbs = opts.runDir ? resolve(opts.runDir) : null;
  const aggregated = aggregateResultsDocument(data, { assessments, manifest, opts: { ...opts, runDirAbs }, suite });

  if (opts.write) {
    writeFileSync(resultsPath, `${JSON.stringify(aggregated, null, 2)}\n`, "utf8");
  }
  process.stdout.write(`${JSON.stringify(aggregated, null, 2)}\n`);
}

function invokedDirectly() {
  try {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  } catch {
    return false;
  }
}

if (invokedDirectly()) main();
