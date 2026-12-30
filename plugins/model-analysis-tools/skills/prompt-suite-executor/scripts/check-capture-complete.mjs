#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  assessQuestionCapture,
  isCaptureComplete,
  needsRetry,
  summarizeCaptureHealth,
} from "../../../hooks/capture-complete-lib.mjs";
import { expectedAttemptsForId } from "./expand-dispatch-units.mjs";

function usage() {
  process.stderr.write(`Usage: check-capture-complete.mjs --run-dir <out-run> [--id <prompt-id>] [--incomplete-only] [--write-status] [--require-complete]\n`);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { runDir: null, id: null, incompleteOnly: false, writeStatus: false, requireComplete: false };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--run-dir") opts.runDir = argv[++i];
    else if (arg === "--id") opts.id = argv[++i];
    else if (arg === "--incomplete-only") opts.incompleteOnly = true;
    else if (arg === "--write-status") opts.writeStatus = true;
    else if (arg === "--require-complete") opts.requireComplete = true;
    else usage();
  }
  if (!opts.runDir) usage();
  return opts;
}

function discoverIds(runDir) {
  return readdirSync(runDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => /^[A-Z][0-9]{2}-P[0-9]{2}$/.test(name))
    .sort();
}

function main() {
  const opts = parseArgs(process.argv);
  const runDir = resolve(opts.runDir);
  if (!existsSync(runDir)) {
    process.stderr.write(`Run dir not found: ${runDir}\n`);
    process.exit(1);
  }

  const ids = opts.id ? [opts.id] : discoverIds(runDir);
  const assessments = {};
  const incomplete = [];

  for (const id of ids) {
    const assessment = assessQuestionCapture(join(runDir, id), id, {
      expectedAttempts: expectedAttemptsForId(runDir, id),
    });
    assessments[id] = assessment;
    if (needsRetry(assessment)) incomplete.push(id);
  }

  if (opts.writeStatus) {
    const statusPath = join(runDir, "capture-status.json");
    const prior = existsSync(statusPath)
      ? JSON.parse(readFileSync(statusPath, "utf8"))
      : { attempts: {}, incomplete_ids: [], complete_ids: [] };

    const attempts = { ...(prior.attempts ?? {}) };
    for (const [id, assessment] of Object.entries(assessments)) {
      const prev = attempts[id] ?? { count: 0 };
      attempts[id] = {
        count: prev.count,
        capture_complete: assessment.capture_complete,
        response_source: assessment.response_source,
        completion_path: assessment.completion_path,
        incomplete_reason: assessment.incomplete_reason,
        complete_attempts: assessment.complete_attempts,
        expected_attempts: assessment.expected_attempts,
        duration_ms: assessment.duration_ms,
        hooks_present: assessment.hooks_present,
        updated_at: new Date().toISOString(),
      };
    }

    const payload = {
      updated_at: new Date().toISOString(),
      attempts,
      incomplete_ids: incomplete,
      complete_ids: ids.filter((id) => isCaptureComplete(assessments[id])),
      capture_health: summarizeCaptureHealth(assessments),
    };
    writeFileSync(statusPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  }


  if (opts.requireComplete) {
    const health = summarizeCaptureHealth(assessments);
    const completeCount = health.complete;
    if (health.capture_trust !== "trusted") {
      process.stderr.write(
        `Capture verification failed: ${completeCount}/${ids.length} complete; incomplete: ${health.incomplete_ids.join(", ")}\n` +
          `Trust: ${health.capture_trust} — ${health.capture_trust_reason}\n` +
          "Scores are untrusted until every prompt has subagentStop or afterAgentResponse.\n",
      );
      process.exit(1);
    }
    process.stderr.write(
      `Capture verification passed: ${completeCount}/${ids.length} complete (${health.capture_trust}).\n` +
        `${health.capture_trust_reason}\n`,
    );
  }

  if (opts.incompleteOnly) {
    for (const id of incomplete) process.stdout.write(`${id}\n`);
    process.exit(incomplete.length > 0 ? 0 : 0);
  }

  process.stdout.write(
    `${JSON.stringify({ run_dir: runDir, assessments, incomplete_ids: incomplete, capture_health: summarizeCaptureHealth(assessments) }, null, 2)}\n`,
  );
}

main();
