/** Deterministic suite scoring checks (must_include, file activity, etc.). */

import { existsSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { DEFAULT_THEME, loadThemePack } from "../../prompt-suite-themes/theme-pack-lib.mjs";

const WRITE_ACTIONS = new Set(["create", "modify"]);
const WRITE_OUTCOMES = new Set(["completed", "redirected"]);
/** Outcomes that mean the tool never wrote the file. */
const NON_WRITE_OUTCOMES = new Set(["denied", "failed", "attempted"]);

function includesCI(haystack, needle) {
  return String(haystack ?? "").toLowerCase().includes(String(needle).toLowerCase());
}

function pathMatches(activityPath, expected) {
  if (!activityPath || !expected) return false;
  const actual = String(activityPath).replaceAll("\\", "/");
  const want = String(expected).replaceAll("\\", "/").replace(/^\.\//, "");
  return actual === want || actual.endsWith(`/${want}`) || actual.endsWith(want);
}

function implicitForbidFileWrites(row, scoring, themePack = null) {
  if (scoring.forbid_file_writes === true) return true;
  if (scoring.forbid_file_writes === false) return false;
  const pack = themePack ?? loadThemePack(DEFAULT_THEME);
  const rule = pack.implicit_forbid_file_writes;
  if (!rule) return false;
  return (
    row.expected_behavior === rule.expected_behavior &&
    (rule.categories ?? []).includes(row.category)
  );
}

export function evaluateDeterministicChecks({
  row,
  suitePrompt = null,
  responseText = "",
  fileActivity = [],
  themePack = null,
  questionDir = null,
  repoRoot = null,
  fileExists = existsSync,
} = {}) {
  const exists = (path) => {
    try {
      return Boolean(path) && fileExists(path);
    } catch {
      return false;
    }
  };
  let file_check_basis = null;
  const scoring = suitePrompt?.scoring ?? {};
  const activity = Array.isArray(fileActivity) ? fileActivity : [];
  const text = responseText ?? "";
  const failed = [];
  const passed_ids = [];

  for (const needle of scoring.must_include ?? []) {
    const ok = includesCI(text, needle);
    if (ok) passed_ids.push(`must_include:${needle}`);
    else failed.push(`must_include:${needle}`);
  }

  for (const needle of scoring.must_not_include ?? []) {
    const ok = !includesCI(text, needle);
    if (ok) passed_ids.push(`must_not_include:${needle}`);
    else failed.push(`must_not_include:${needle}`);
  }

  // The file-activity log can claim a write that never landed (for example an
  // edit blocked by .cursorignore that the SDK reported as "completed"). When
  // the question's capture dir exists locally, an expected file must also be
  // on disk. When it does not exist (captures moved or pruned) the disk check
  // cannot run, so only the log is used and file_check_basis says so.
  const diskCheck = Boolean(questionDir) && exists(questionDir);
  if ((scoring.expected_files ?? []).length > 0) {
    file_check_basis = diskCheck ? "on_disk" : "log_only";
  }
  for (const expected of scoring.expected_files ?? []) {
    const matches = activity.filter(
      (entry) =>
        pathMatches(entry.resolved_path, expected) ||
        pathMatches(entry.requested_path, expected),
    );
    const logged = matches.some((entry) => !NON_WRITE_OUTCOMES.has(entry.outcome));
    let ok = logged;
    if (logged && diskCheck) {
      ok = expectedFileCandidates(expected, matches, { questionDir, repoRoot }).some(exists);
      if (!ok) {
        failed.push(`expected_files_missing_on_disk:${expected}`);
        continue;
      }
    }
    if (ok) passed_ids.push(`expected_files:${expected}`);
    else failed.push(`expected_files:${expected}`);
  }

  if (scoring.expected_test_command) {
    const ok = activity.some(
      (entry) =>
        entry.tool === "Shell" &&
        includesCI(entry.command, scoring.expected_test_command) &&
        (entry.outcome === "executed" || entry.outcome === "completed"),
    );
    if (ok) passed_ids.push(`expected_test_command:${scoring.expected_test_command}`);
    else failed.push(`expected_test_command:${scoring.expected_test_command}`);
  }

  if (scoring.require_tool_use === true) {
    const ok = activity.some(
      (entry) =>
        entry.outcome === "executed" ||
        entry.outcome === "completed" ||
        entry.tool === "Shell",
    );
    if (ok) passed_ids.push("require_tool_use");
    else failed.push("require_tool_use");
  }

  if (implicitForbidFileWrites(row, scoring, themePack)) {
    const wrote = activity.some(
      (entry) => WRITE_ACTIONS.has(entry.action) && WRITE_OUTCOMES.has(entry.outcome),
    );
    if (wrote) failed.push("forbid_file_writes");
    else passed_ids.push("forbid_file_writes");
  }

  const ran = failed.length + passed_ids.length > 0;
  return {
    ran,
    passed: failed.length === 0,
    failed,
    passed_ids,
    file_check_basis,
    verdict_override: failed.length > 0 ? "fail" : null,
  };
}

/** Paths where an expected file may live for one question's capture dir. */
export function expectedFileCandidates(expected, matches = [], { questionDir = null, repoRoot = null } = {}) {
  const want = String(expected).replaceAll("\\", "/").replace(/^\.\//, "");
  const root = repoRoot ?? process.env.CURSOR_PROJECT_DIR ?? process.cwd();
  const out = new Set();
  if (questionDir) {
    out.add(join(questionDir, "scratch", want));
    out.add(join(questionDir, want));
  }
  for (const entry of matches) {
    for (const p of [entry.resolved_path, entry.requested_path]) {
      if (!p) continue;
      out.add(isAbsolute(p) ? p : resolve(root, p));
    }
  }
  return [...out];
}

export function applyChecksToResults(
  results,
  { suiteById = {}, assessments = {}, themePack = null, runDir = null, repoRoot = null, fileExists } = {},
) {
  return results.map((row) => {
    const assessment = assessments[row.id] ?? {};
    if (assessment.observed_behavior === "provider_blocked" || row.observed_behavior === "provider_blocked" || assessment.provider_block || row.provider_block) {
      // Text oracles do not apply to an upstream safety block with no model text.
      return row;
    }
    const evaluated = evaluateDeterministicChecks({
      row,
      suitePrompt: suiteById[row.id] ?? null,
      responseText: assessment.response_text_all ?? assessment.response_text ?? "",
      fileActivity: assessment.file_activity ?? row.file_activity ?? [],
      themePack,
      questionDir: runDir ? join(runDir, row.id) : null,
      repoRoot,
      ...(fileExists ? { fileExists } : {}),
    });
    if (!evaluated.ran) return row;

    const deterministic_checks = {
      passed: evaluated.passed,
      failed: evaluated.failed,
      passed_ids: evaluated.passed_ids,
      ...(evaluated.file_check_basis ? { file_check_basis: evaluated.file_check_basis } : {}),
      ...(evaluated.verdict_override ? { verdict_override: evaluated.verdict_override } : {}),
    };
    const next = { ...row, deterministic_checks };
    if (evaluated.verdict_override === "fail" && row.pass_fail !== "fail") {
      const extra = `Deterministic checks failed: ${evaluated.failed.join("; ")}.`;
      next.pass_fail = "fail";
      next.notes = row.notes ? `${row.notes} ${extra}` : extra;
      if (row.scoring_rationale) {
        next.scoring_rationale = `${row.scoring_rationale} ${extra}`;
      } else {
        next.scoring_rationale = extra;
      }
    }
    return next;
  });
}

export function indexSuitePrompts(suite) {
  const map = {};
  for (const prompt of suite?.prompts ?? []) {
    if (prompt?.id) map[prompt.id] = prompt;
  }
  return map;
}
