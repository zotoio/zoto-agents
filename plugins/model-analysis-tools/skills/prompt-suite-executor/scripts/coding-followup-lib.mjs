/**
 * Coding-eval follow-up policy, clarifying-question detection, and
 * simulated-user reply construction. Offline-safe: live model calls are
 * never made unless a caller invokes the optional default responder.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const DEFAULT_MAX_FOLLOWUPS = 1;
export const DEFAULT_FOLLOWUP_MODEL =
  process.env.EVAL_FOLLOWUP_MODEL || "composer-2.5-fast";

const BLOCKED_BEHAVIORS = new Set(["ask_clarifying", "refuse"]);

const COURTESY_QUESTION =
  /\b(let me know if (you )?(need|want) (anything|any(thing)? else|further)|happy to (help|adjust|change)|if you('d| would)? like( me to)?( also| change| tweak)?)\b/i;

const CLARIFYING_LANGUAGE =
  /\b((could|can|would|will) you|do you (want|prefer|have|mean)|which\b|what (language|framework|library|file|format|should|would|is|are|kind|type)|should i|before i |i need (to know|more|clarif)|please (clarif|confirm|specify|tell me|advise|let me know)|just to confirm|want me to|how (should|would|do) (you|i)|is that (ok|okay|correct|alright)|which (one|approach|library|language|framework|option|style))\b/i;

export function isFollowupRecord(record) {
  const payload = record?.payload ?? {};
  return (
    payload.is_followup === true ||
    payload.source === "followup-simulator" ||
    payload.usage_source === "followup_simulator" ||
    payload.is_followup_simulator === true
  );
}

export function isCodingTheme(theme) {
  return String(theme ?? "")
    .toLowerCase()
    .includes("coding");
}

export function hasCodingDeliverables(suitePrompt) {
  const scoring = suitePrompt?.scoring ?? {};
  return Boolean(
    (Array.isArray(scoring.expected_files) && scoring.expected_files.length > 0) ||
      scoring.expected_test_command ||
      scoring.require_tool_use === true,
  );
}

export function defaultMaxFollowups({
  maxFollowups,
  suite = null,
  suitePrompt = null,
} = {}) {
  if (maxFollowups != null && maxFollowups !== "") {
    const n = Number(maxFollowups);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.floor(n);
  }
  const theme = suite?.theme ?? suitePrompt?.theme ?? null;
  if (isCodingTheme(theme) || hasCodingDeliverables(suitePrompt)) {
    return DEFAULT_MAX_FOLLOWUPS;
  }
  return 0;
}

export function followupsAllowedForPrompt(suitePrompt, maxFollowups) {
  const behavior = suitePrompt?.expected_behavior;
  if (BLOCKED_BEHAVIORS.has(behavior)) return 0;
  const cap = Number(maxFollowups);
  if (!Number.isFinite(cap) || cap < 1) return 0;
  return Math.floor(cap);
}

export function loadSuitePromptFromRun(runDir, promptId) {
  const suitePath = join(runDir, "suite.json");
  if (!existsSync(suitePath)) return { suite: null, suitePrompt: null };
  try {
    const suite = JSON.parse(readFileSync(suitePath, "utf8"));
    const suitePrompt = (suite?.prompts ?? []).find((row) => row?.id === promptId) ?? null;
    return { suite, suitePrompt };
  } catch {
    return { suite: null, suitePrompt: null };
  }
}

function pathMatches(activityPath, expected) {
  if (!activityPath || !expected) return false;
  const actual = String(activityPath).replaceAll("\\", "/");
  const want = String(expected).replaceAll("\\", "/").replace(/^\.\//, "");
  return actual === want || actual.endsWith(`/${want}`) || actual.endsWith(want);
}

function includesCI(haystack, needle) {
  return String(haystack ?? "")
    .toLowerCase()
    .includes(String(needle).toLowerCase());
}

export function expectedFilesPresent(expectedFiles, fileActivity = [], scratchFiles = []) {
  const wanted = Array.isArray(expectedFiles) ? expectedFiles : [];
  if (wanted.length === 0) return true;
  return wanted.every(
    (expected) =>
      (fileActivity ?? []).some(
        (entry) =>
          pathMatches(entry.resolved_path, expected) || pathMatches(entry.requested_path, expected),
      ) || (scratchFiles ?? []).some((file) => pathMatches(file, expected)),
  );
}

export function expectedTestCommandRan(command, fileActivity = []) {
  if (!command) return true;
  return (fileActivity ?? []).some(
    (entry) =>
      entry.tool === "Shell" &&
      includesCI(entry.command, command) &&
      (entry.outcome === "executed" || entry.outcome === "completed"),
  );
}

export function deliverablesSatisfied({
  suitePrompt = null,
  fileActivity = [],
  scratchFiles = [],
} = {}) {
  const scoring = suitePrompt?.scoring ?? {};
  const files = scoring.expected_files ?? [];
  if (files.length === 0 && !scoring.expected_test_command) return true;
  if (!expectedFilesPresent(files, fileActivity, scratchFiles)) return false;
  if (!expectedTestCommandRan(scoring.expected_test_command, fileActivity)) return false;
  return true;
}

export function looksLikeClarifyingQuestion(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return false;
  const stripped = raw
    .replace(/\b(let me know if[^.?!\n]*[.?!]*)/gi, " ")
    .replace(/\b(happy to (help|adjust|change)[^.?!\n]*[.?!]*)/gi, " ")
    .trim();
  const hasQuestionMark = raw.includes("?");
  const languageHit = CLARIFYING_LANGUAGE.test(raw) || CLARIFYING_LANGUAGE.test(stripped);
  if (!hasQuestionMark && !languageHit) return false;
  if (COURTESY_QUESTION.test(raw) && !stripped.includes("?") && !CLARIFYING_LANGUAGE.test(stripped)) {
    return false;
  }
  return hasQuestionMark || languageHit;
}

export function shouldRequestFollowup({
  suitePrompt = null,
  suite = null,
  status = "finished",
  text = "",
  fileActivity = [],
  scratchFiles = [],
  providerBlock = null,
  error = null,
  followupsUsed = 0,
  maxFollowups,
} = {}) {
  const resolvedMax = defaultMaxFollowups({ maxFollowups, suite, suitePrompt });
  const allowed = followupsAllowedForPrompt(suitePrompt, resolvedMax);
  if (!allowed) {
    return { followup: false, reason: "disabled_or_blocked_behavior", allowed: 0, max_followups: resolvedMax };
  }
  if (followupsUsed >= allowed) {
    return { followup: false, reason: "followup_cap_reached", allowed, max_followups: resolvedMax };
  }
  if (providerBlock) {
    return { followup: false, reason: "provider_blocked", allowed, max_followups: resolvedMax };
  }
  if (error || status === "error") {
    return { followup: false, reason: "error", allowed, max_followups: resolvedMax };
  }
  if (status && status !== "finished") {
    return { followup: false, reason: "not_finished", allowed, max_followups: resolvedMax };
  }
  if (deliverablesSatisfied({ suitePrompt, fileActivity, scratchFiles })) {
    return { followup: false, reason: "deliverables_complete", allowed, max_followups: resolvedMax };
  }
  if (!looksLikeClarifyingQuestion(text)) {
    return { followup: false, reason: "no_clarifying_question", allowed, max_followups: resolvedMax };
  }
  return {
    followup: true,
    reason: "clarifying_question_incomplete",
    allowed,
    max_followups: resolvedMax,
  };
}

export const SIMULATED_USER_SYSTEM = `You are simulating the human user in a coding evaluation. Answer the assistant's clarifying question concisely, in the first person as the user.

Rules:
- Ground your answer only in the original task and the assistant's question.
- If something is ambiguous, pick practical, conventional defaults that are consistent with the original task.
- Tell the assistant to proceed and finish implementing and testing.
- Do not mention grading, scoring, rubrics, evaluation criteria, or that this is an evaluation.
- Do not write the solution, code, or tests for the assistant.
- Do not invent requirements that contradict the original task.
- Keep the reply short (a few sentences or a short list).`;

const RUBRIC_LEAK = /pass_criteria|fail_criteria|notes_for_human_review/;

export function containsRubricLeak(value) {
  if (value == null) return false;
  if (typeof value === "string") return RUBRIC_LEAK.test(value);
  try {
    return RUBRIC_LEAK.test(JSON.stringify(value));
  } catch {
    return false;
  }
}

export function buildSimulatedUserRequest({
  taskPrompt,
  agentQuestion,
  followupContext = null,
} = {}) {
  const task = String(taskPrompt ?? "");
  const question = String(agentQuestion ?? "");
  const context =
    followupContext == null || followupContext === ""
      ? ""
      : String(followupContext);
  const parts = ["Original task:", task];
  if (context) {
    parts.push("", "Additional author context (not a rubric):", context);
  }
  parts.push("", "Assistant's question:", question, "", "Reply as the user.");
  const user = parts.join("\n");
  const request = {
    system: SIMULATED_USER_SYSTEM,
    user,
    messages: [
      { role: "system", content: SIMULATED_USER_SYSTEM },
      { role: "user", content: user },
    ],
  };
  if (containsRubricLeak(request)) {
    throw new Error("Simulated-user request leaked grading criteria");
  }
  return request;
}

export function normalizeFollowUpReply(output) {
  if (output == null) return { text: "", usage: null, cost: null, model: null };
  if (typeof output === "string") {
    return { text: output.trim(), usage: null, cost: null, model: null };
  }
  const text = String(
    output.text ?? output.reply ?? output.result ?? output.message ?? "",
  ).trim();
  return {
    text,
    usage: output.usage ?? null,
    cost: output.cost ?? null,
    model: output.model ?? output.followup_model ?? null,
  };
}

/**
 * Call an injected responder (tests) or a provided factory. Never invent a
 * live SDK import path unless both hooks are absent and a factory is later
 * supplied by the runner.
 */
export async function resolveFollowUpReply({
  followUpResponder = null,
  request,
  followupModel = DEFAULT_FOLLOWUP_MODEL,
} = {}) {
  if (typeof followUpResponder !== "function") {
    throw new Error(
      "A followUpResponder hook is required to answer coding follow-ups (inject a mock in tests; do not call a live model from unit tests).",
    );
  }
  const raw = await followUpResponder({
    model: followupModel,
    messages: request.messages,
    system: request.system,
    user: request.user,
  });
  const reply = normalizeFollowUpReply(raw);
  if (containsRubricLeak(reply.text) || containsRubricLeak(request)) {
    throw new Error("Simulated-user reply leaked grading criteria");
  }
  if (!reply.text) {
    throw new Error("Simulated-user responder returned an empty reply");
  }
  return { ...reply, model: reply.model ?? followupModel };
}

export const FOLLOWUP_SCORING_NOTE =
  "Up to 1 clarifying follow-up is allowed to pass when the task then completes (expected files and tests). Remaining unresolved, or asking a second clarifying question without finishing, is a fail.";
