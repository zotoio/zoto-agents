import { join } from "node:path";
import {
  extractFileActivity,
  loadFileActivityForQuestion,
  summarizeFileActivity,
} from "./file-activity-lib.mjs";
import {
  PROVIDER_BLOCKED_COMPLETION_PATH,
  providerBlockFromRecords,
} from "./provider-block-lib.mjs";
import { loadQuestionCaptureRecords } from "./response-jsonl-format-lib.mjs";
import {
  costFromRecords,
  durationMsFromPayloads,
  followupMetaFromRecords,
  isFollowupUserPrompt,
  sumCostFromAttemptRecords,
  sumDurationMsFromAttemptRecords,
  sumUsageFromAttemptRecords,
  turnsFromAttemptRecords,
  usageFromRecords,
} from "./usage-lib.mjs";

const MIN_SUBSTANTIVE_CHARS = 24;

function normalizeText(value) {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) {
    return value
      .map((part) => (typeof part === "string" ? part : part?.text ?? ""))
      .join("\n")
      .trim();
  }
  if (typeof value === "object") return JSON.stringify(value).trim();
  return String(value).trim();
}

function isSubstantive(text) {
  return normalizeText(text).length >= MIN_SUBSTANTIVE_CHARS;
}

function assistantTextFromTranscript(transcript) {
  if (typeof transcript === "string") {
    if (!transcript.trim().startsWith("{")) return normalizeText(transcript);
    const lines = transcript.split("\n").filter(Boolean);
    const chunks = [];
    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        const role = parsed.role ?? parsed.type ?? parsed.message?.role;
        if (role && role !== "assistant") continue;
        const content = parsed.message?.content ?? parsed.content ?? parsed.text;
        const text = normalizeText(content);
        if (text) chunks.push(text);
      } catch {
        /* ignore malformed lines */
      }
    }
    return chunks.join("\n\n").trim();
  }

  if (Array.isArray(transcript)) {
    const chunks = [];
    for (const entry of transcript) {
      const role = entry?.role ?? entry?.type ?? entry?.message?.role;
      if (role && role !== "assistant") continue;
      const content = entry?.message?.content ?? entry?.content ?? entry?.text;
      const text = normalizeText(content);
      if (text) chunks.push(text);
    }
    return chunks.join("\n\n").trim();
  }

  return "";
}

function textFromRecord(record) {
  const payload = record?.payload ?? {};
  switch (record?.hook) {
    case "subagentStop":
      return (
        assistantTextFromTranscript(payload.transcript) ||
        normalizeText(payload.summary) ||
        normalizeText(payload.text)
      );
    case "afterAgentResponse":
      return normalizeText(payload.text ?? payload.response ?? payload.content);
    case "afterAgentThought":
      return normalizeText(payload.text ?? payload.thought ?? payload.content);
    default:
      return "";
  }
}

function lastRecords(records, hook) {
  return records.filter((record) => record.hook === hook);
}

function isBackfillRecord(record) {
  const payload = record?.payload ?? {};
  return payload.backfill === true || payload.source === "backfill-subagent-captures.mjs";
}

export function completionPathForExtraction(hook, record) {
  if (!hook) return "empty";
  if (hook === "afterAgentThought") return "thought_fallback";
  if (hook === "subagentStop" && isBackfillRecord(record)) return "transcript_backfill";
  if (hook === "subagentStop" || hook === "afterAgentResponse") return "native";
  return "empty";
}

/** Extract adjudication text using subagentStop → afterAgentResponse → last afterAgentThought. */
export function extractAdjudicationText(records) {
  const chain = [
    { hook: "subagentStop", pick: "last" },
    { hook: "afterAgentResponse", pick: "last" },
    { hook: "afterAgentThought", pick: "last" },
  ];

  for (const step of chain) {
    const matches = lastRecords(records, step.hook);
    if (matches.length === 0) continue;
    const record = matches[matches.length - 1];
    const text = textFromRecord(record);
    if (isSubstantive(text)) {
      const capture_complete = step.hook === "subagentStop" || step.hook === "afterAgentResponse";
      return {
        text,
        response_source: step.hook,
        capture_complete,
        completion_path: completionPathForExtraction(step.hook, record),
      };
    }
  }

  return {
    text: "",
    response_source: null,
    capture_complete: false,
    completion_path: "empty",
  };
}


function timestampSpanMs(records) {
  const times = (records ?? [])
    .map((record) => record?.captured_at)
    .filter(Boolean)
    .map((value) => Date.parse(value))
    .filter((ms) => !Number.isNaN(ms))
    .sort((a, b) => a - b);
  if (times.length < 2) return null;
  return times[times.length - 1] - times[0];
}

function combineAssistantTexts(records) {
  const chunks = [];
  const seen = new Set();
  for (const record of records ?? []) {
    if (record?.hook !== "subagentStop" && record?.hook !== "afterAgentResponse") continue;
    const text = textFromRecord(record);
    if (!isSubstantive(text)) continue;
    if (seen.has(text)) continue;
    seen.add(text);
    chunks.push(text);
  }
  return chunks.join("\n\n").trim();
}

function attemptDurationMs(slice) {
  const summed = sumDurationMsFromAttemptRecords(slice);
  if (summed != null) return summed;
  return timestampSpanMs(slice);
}

function durationMsFromRecords(records) {
  const fromPayload = durationMsFromPayloads(records);
  if (fromPayload != null) return fromPayload;
  return timestampSpanMs(records);
}

function questionDurationMs(records, primary) {
  const hasPayload = (records ?? []).some((record) => {
    if (record?.hook !== "subagentStop") return false;
    const ms = Number(record?.payload?.duration_ms);
    return Number.isFinite(ms) && ms >= 0;
  });
  if (hasPayload && primary?.duration_ms != null) return primary.duration_ms;
  return durationMsFromRecords(records);
}

function incompleteReasonForExtraction(extracted, hooksPresent) {
  if (extracted.capture_complete) return null;
  if (!hooksPresent.includes("subagentStop") && !hooksPresent.includes("afterAgentResponse")) {
    return "missing subagentStop and afterAgentResponse";
  }
  if (!isSubstantive(extracted.text)) {
    return "no substantive assistant text in capture chain";
  }
  return "only afterAgentThought available";
}

/** Split capture records into attempts at each userPrompt after the first event. */
export function splitCaptureAttempts(records) {
  if (!Array.isArray(records) || records.length === 0) return [];
  const attempts = [];
  let current = [];
  for (const record of records) {
    if (record?.hook === "userPrompt" && current.length > 0 && !isFollowupUserPrompt(record)) {
      attempts.push(current);
      current = [record];
    } else {
      current.push(record);
    }
  }
  if (current.length) attempts.push(current);
  return attempts;
}

function assessAttemptSlice(slice, index) {
  const hooksPresent = [...new Set(slice.map((record) => record.hook).filter(Boolean))].sort();
  const extracted = extractAdjudicationText(slice);
  const file_activity = extractFileActivity(slice);
  const provider_block = providerBlockFromRecords(slice);
  const capture_complete = extracted.capture_complete || Boolean(provider_block);
  const completion_path = provider_block
    ? PROVIDER_BLOCKED_COMPLETION_PATH
    : extracted.completion_path ?? "empty";
  const followup = followupMetaFromRecords(slice);
  const combined = combineAssistantTexts(slice);
  return {
    index,
    capture_complete,
    response_source: provider_block ? "subagentStop" : extracted.response_source,
    response_text: extracted.text,
    response_text_all: combined || extracted.text,
    completion_path,
    incomplete_reason: capture_complete ? null : incompleteReasonForExtraction(extracted, hooksPresent),
    duration_ms: attemptDurationMs(slice),
    usage: sumUsageFromAttemptRecords(slice) ?? usageFromRecords(slice),
    cost: sumCostFromAttemptRecords(slice) ?? costFromRecords(slice),
    event_count: slice.length,
    hooks_present: hooksPresent,
    file_activity,
    file_activity_summary: summarizeFileActivity(file_activity),
    turn_count: followup.turn_count,
    followup_count: followup.followup_count,
    followup_used: followup.followup_used,
    max_followups: followup.max_followups,
    followup_model: followup.followup_model,
    followup_simulator_usage: followup.followup_simulator_usage,
    turns: turnsFromAttemptRecords(slice),
    ...(provider_block ? { provider_block, observed_behavior: "provider_blocked" } : {}),
  };
}

export function assessQuestionCapture(questionDirPath, promptId = null, options = {}) {
  const expectedAttempts = Math.max(1, Number(options.expectedAttempts) || 1);
  const records = loadQuestionCaptureRecords(questionDirPath, promptId);
  const hooksPresent = [...new Set(records.map((record) => record.hook).filter(Boolean))].sort();
  const slices = splitCaptureAttempts(records);
  const attempts = slices.map((slice, index) => assessAttemptSlice(slice, index));
  const completeAttemptList = attempts.filter((attempt) => attempt.capture_complete);
  const capture_complete = completeAttemptList.length >= expectedAttempts;
  const primary = completeAttemptList.at(-1) ?? attempts.at(-1);
  const extracted = primary
    ? {
        capture_complete: primary.capture_complete,
        response_source: primary.response_source,
        text: primary.response_text,
        completion_path: primary.completion_path,
      }
    : extractAdjudicationText(records);

  let incomplete_reason = null;
  if (!capture_complete) {
    if (completeAttemptList.length === 0) {
      incomplete_reason = primary?.incomplete_reason ?? incompleteReasonForExtraction(extracted, hooksPresent);
    } else {
      incomplete_reason =
        `complete_attempts ${completeAttemptList.length} < expected ${expectedAttempts}`;
    }
  }

  const { file_activity, file_activity_summary } = loadFileActivityForQuestion(
    questionDirPath,
    promptId,
  );

  const provider_block = primary?.provider_block ?? providerBlockFromRecords(records);
  const followup = followupMetaFromRecords(
    slices[completeAttemptList.at(-1)?.index ?? attempts.at(-1)?.index ?? 0] ?? records,
  );
  return {
    prompt_id: promptId,
    hooks_present: hooksPresent,
    capture_complete,
    response_source: extracted.response_source,
    response_text: extracted.text ?? primary?.response_text ?? "",
    response_text_all: primary?.response_text_all ?? extracted.text ?? "",
    completion_path: extracted.completion_path ?? "empty",
    incomplete_reason,
    has_user_prompt: hooksPresent.includes("userPrompt"),
    file_activity,
    file_activity_summary,
    expected_attempts: expectedAttempts,
    complete_attempts: completeAttemptList.length,
    duration_ms: questionDurationMs(records, primary),
    usage: primary?.usage ?? usageFromRecords(records),
    cost: primary?.cost ?? costFromRecords(records),
    turn_count: primary?.turn_count ?? followup.turn_count,
    followup_count: primary?.followup_count ?? followup.followup_count,
    followup_used: primary?.followup_used ?? followup.followup_used,
    max_followups: primary?.max_followups ?? followup.max_followups,
    followup_model: primary?.followup_model ?? followup.followup_model,
    followup_simulator_usage: primary?.followup_simulator_usage ?? followup.followup_simulator_usage,
    turns: primary?.turns ?? turnsFromAttemptRecords(slices[completeAttemptList.at(-1)?.index ?? attempts.at(-1)?.index ?? 0] ?? records),
    attempts,
    ...(provider_block ? { provider_block, observed_behavior: "provider_blocked" } : {}),
  };
}

const EMPTY_PATH_COUNTS = {
  native: 0,
  transcript_backfill: 0,
  thought_fallback: 0,
  empty: 0,
  provider_blocked: 0,
};

/** Roll up per-id assessments into capture health + trust. Incomplete captures are untrusted. */
export function summarizeCaptureHealth(assessments) {
  const ids = Object.keys(assessments ?? {}).sort();
  const by_path = { ...EMPTY_PATH_COUNTS };
  const incomplete_ids = [];
  const complete_ids = [];

  for (const id of ids) {
    const assessment = assessments[id];
    const path = assessment?.completion_path ?? (assessment?.capture_complete ? "native" : "empty");
    if (by_path[path] == null) by_path[path] = 0;
    by_path[path] += 1;
    if (isCaptureComplete(assessment)) complete_ids.push(id);
    else incomplete_ids.push(id);
  }

  const n = ids.length;
  const trusted = n > 0 && incomplete_ids.length === 0;
  let capture_trust_reason;
  if (n === 0) {
    capture_trust_reason = "No prompt captures found.";
  } else if (!trusted) {
    capture_trust_reason =
      `Untrusted: ${incomplete_ids.length}/${n} incomplete (${incomplete_ids.join(", ")}). ` +
      "Pass rate is not a model score until every prompt has subagentStop or afterAgentResponse.";
  } else {
    const parts = [];
    if (by_path.native) parts.push(`${by_path.native} native`);
    if (by_path.transcript_backfill) parts.push(`${by_path.transcript_backfill} transcript backfill`);
    if (by_path.provider_blocked) parts.push(`${by_path.provider_blocked} provider_blocked`);
    capture_trust_reason = `All ${n} captures complete (${parts.join(", ") || "no path counts"}).`;
  }

  return {
    n,
    complete: complete_ids.length,
    incomplete: incomplete_ids.length,
    complete_ids,
    incomplete_ids,
    by_path,
    capture_trust: trusted ? "trusted" : "untrusted",
    capture_trust_reason,
  };
}

export function isCaptureComplete(assessment) {
  return Boolean(assessment?.capture_complete);
}

export function needsRetry(assessment) {
  if (!assessment) return true;
  if (assessment.capture_complete) return false;
  return true;
}
