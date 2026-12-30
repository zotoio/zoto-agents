#!/usr/bin/env node
/**
 * Backfill missing subagentStop captures by reading Cursor subagent JSONL transcripts.
 *
 * Usage:
 *   backfill-subagent-captures.mjs --run-dir <out-run> [--parent-conversation-id <uuid>]
 *     [--id <prompt-id>]... [--wait] [--timeout-ms <ms>] [--poll-ms <ms>] [--progress-ms <ms>] [--dry-run]
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { homedir } from "node:os";
import {
  appendResponseRecord,
  findPromptIdByPromptTextInRun,
} from "../../../hooks/save-agent-payload-lib.mjs";
import {
  assessQuestionCapture,
  isCaptureComplete,
} from "../../../hooks/capture-complete-lib.mjs";
import { loadQuestionCaptureRecords } from "../../../hooks/response-jsonl-format-lib.mjs";
import { expectedAttemptsForId } from "./expand-dispatch-units.mjs";

const PROMPT_ID = /^[A-Z][0-9]{2}-P[0-9]{2}$/;
const AGENT_ID = /^[A-Za-z0-9._-]+$/;
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;
const DEFAULT_POLL_MS = 1000;
const DEFAULT_PROGRESS_MS = 60 * 1000;
const MIN_SUBSTANTIVE_CHARS = 24;

function usage(message = null) {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write(
    "Usage: backfill-subagent-captures.mjs --run-dir <out-run> [--parent-conversation-id <uuid>] [--id <prompt-id>]... [--agent-id <prompt-id>:<agent-id>]... [--wait] [--timeout-ms <ms>] [--poll-ms <ms>] [--progress-ms <ms>] [--workspace-root <path>] [--dry-run]\n",
  );
  process.exit(2);
}

function optionValue(argv, index, option) {
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) usage(`Missing value for ${option}`);
  return value;
}

function parseNonNegativeInteger(value, option, { allowZero = true } = {}) {
  if (!/^[0-9]+$/.test(value)) usage(`${option} must be an integer`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || (!allowZero && parsed === 0)) {
    usage(`${option} must be ${allowZero ? "a non-negative" : "a positive"} safe integer`);
  }
  return parsed;
}

function parseArgs(argv) {
  const opts = {
    runDir: null,
    parentConversationId: null,
    workspaceRoot: process.env.CURSOR_PROJECT_DIR ?? process.cwd(),
    ids: [],
    agentIds: [],
    wait: false,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    pollMs: DEFAULT_POLL_MS,
    progressMs: DEFAULT_PROGRESS_MS,
    dryRun: false,
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--run-dir") opts.runDir = optionValue(argv, i++, arg);
    else if (arg === "--parent-conversation-id") {
      opts.parentConversationId = optionValue(argv, i++, arg);
    } else if (arg === "--workspace-root") {
      opts.workspaceRoot = optionValue(argv, i++, arg);
    } else if (arg === "--id") {
      opts.ids.push(optionValue(argv, i++, arg));
    } else if (arg === "--agent-id") {
      opts.agentIds.push(parseAgentIdBinding(optionValue(argv, i++, arg)));
    } else if (arg === "--wait") opts.wait = true;
    else if (arg === "--timeout-ms") {
      opts.timeoutMs = parseNonNegativeInteger(optionValue(argv, i++, arg), arg);
    } else if (arg === "--poll-ms") {
      opts.pollMs = parseNonNegativeInteger(optionValue(argv, i++, arg), arg, {
        allowZero: false,
      });
    } else if (arg === "--progress-ms") {
      opts.progressMs = parseNonNegativeInteger(optionValue(argv, i++, arg), arg);
    } else if (arg === "--dry-run") opts.dryRun = true;
    else usage();
  }
  if (!opts.runDir) usage();
  opts.ids = [...new Set(opts.ids)];
  for (const id of opts.ids) {
    if (!PROMPT_ID.test(id)) usage(`Invalid prompt id: ${id}`);
  }
  for (const binding of opts.agentIds) {
    if (!opts.ids.includes(binding.promptId)) opts.ids.push(binding.promptId);
  }
  if (opts.wait && opts.dryRun) usage("--wait and --dry-run cannot be combined");
  return opts;
}


function parseAgentIdBinding(raw) {
  const idx = String(raw).indexOf(":");
  if (idx <= 0) usage(`Invalid --agent-id (expected prompt-id:agent-id): ${raw}`);
  const promptId = raw.slice(0, idx);
  const agentId = raw.slice(idx + 1);
  if (!PROMPT_ID.test(promptId)) usage(`Invalid prompt id in --agent-id: ${promptId}`);
  if (!AGENT_ID.test(agentId) || agentId.endsWith(".jsonl")) {
    usage(`Invalid agent id in --agent-id: ${agentId}`);
  }
  return { promptId, agentId };
}

function loadDispatchAgents(runDir) {
  const path = join(runDir, "dispatch-agents.json");
  if (!existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return parsed?.agents && typeof parsed.agents === "object" ? parsed.agents : {};
  } catch {
    return {};
  }
}

function resolveAgentBindings(opts, runDir, ids) {
  const map = new Map();
  const stored = loadDispatchAgents(runDir);
  for (const id of ids) {
    const list = stored[id];
    if (!Array.isArray(list) || list.length === 0) continue;
    const last = list[list.length - 1];
    if (last?.agent_id && AGENT_ID.test(last.agent_id)) map.set(id, last.agent_id);
  }
  for (const binding of opts.agentIds) {
    map.set(binding.promptId, binding.agentId);
  }
  return map;
}

function findAgentTranscript(workspaceRoot, agentId, parentConversationId = null) {
  const name = `${agentId}.jsonl`;
  const candidates = [];
  if (parentConversationId) {
    for (const dir of subagentTranscriptCandidates(workspaceRoot, parentConversationId)) {
      candidates.push(join(dir, name));
    }
  }
  const localRoot = join(workspaceRoot, "agent-transcripts");
  if (existsSync(localRoot)) {
    for (const parent of readdirSync(localRoot, { withFileTypes: true })) {
      if (!parent.isDirectory()) continue;
      candidates.push(join(localRoot, parent.name, "subagents", name));
    }
  }
  const slugRoot = join(
    homedir(),
    ".cursor",
    "projects",
    projectSlugFromWorkspaceRoot(workspaceRoot),
    "agent-transcripts",
  );
  if (existsSync(slugRoot)) {
    for (const parent of readdirSync(slugRoot, { withFileTypes: true })) {
      if (!parent.isDirectory()) continue;
      candidates.push(join(slugRoot, parent.name, "subagents", name));
    }
  }
  return candidates.find((path) => existsSync(path)) ?? null;
}

function discoverIds(runDir) {
  return readdirSync(runDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => /^[A-Z][0-9]{2}-P[0-9]{2}$/.test(name))
    .sort();
}

function projectSlugFromWorkspaceRoot(root) {
  return resolve(root).replace(/\\/g, "/").replace(/^\//, "").replace(/\//g, "-");
}

function subagentTranscriptCandidates(workspaceRoot, parentConversationId) {
  const slug = projectSlugFromWorkspaceRoot(workspaceRoot);
  return [
    join(
      homedir(),
      ".cursor",
      "projects",
      slug,
      "agent-transcripts",
      parentConversationId,
      "subagents",
    ),
    join(workspaceRoot, "agent-transcripts", parentConversationId, "subagents"),
  ];
}

class ParentResolutionError extends Error {
  constructor(kind, message) {
    super(message);
    this.name = "ParentResolutionError";
    this.kind = kind;
  }
}

function readPromptState(workspaceRoot) {
  const path = join(workspaceRoot, ".cursor", "hooks", "state", "prompt-ids.json");
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function addParentId(target, value) {
  if (typeof value === "string" && value.trim()) target.add(value.trim());
}

function parentIdsFromRunEvents(runDir, ids) {
  const parentIds = new Set();
  const unreadableIds = [];
  for (const id of ids) {
    let records;
    try {
      records = loadQuestionCaptureRecords(join(runDir, id), id);
    } catch {
      unreadableIds.push(id);
      continue;
    }
    for (const record of records) {
      if (record?.hook !== "userPrompt") continue;
      addParentId(
        parentIds,
        record.conversation_id ??
          record.parent_conversation_id ??
          record.payload?.parent_conversation_id,
      );
    }
  }
  return { parentIds, unreadableIds };
}

function parentIdsFromPromptState(state, ids) {
  const selected = new Set(ids);
  const pending = new Set();
  for (const entry of state?.pending_prompt_ids ?? []) {
    if (!selected.has(entry?.promptId ?? entry?.prompt_id)) continue;
    addParentId(
      pending,
      entry.parentConversationId ??
        entry.parent_conversation_id ??
        entry.parentConversationID,
    );
  }

  const byPrompt = new Set();
  const maps = [
    state?.parent_conversation_id_by_prompt_id,
    state?.parent_conversation_by_prompt_id,
    state?.parent_by_prompt_id,
  ];
  for (const map of maps) {
    for (const id of ids) addParentId(byPrompt, map?.[id]);
  }

  const knownParents = new Set(Object.keys(state?.parent_conversation_ids ?? {}));
  return { pending, byPrompt, knownParents };
}

function oneParentOrThrow(candidates, source, kind = "ambiguous_state") {
  const ids = [...candidates].sort();
  if (ids.length === 1) return { id: ids[0], source };
  if (ids.length > 1) {
    throw new ParentResolutionError(
      kind,
      `Ambiguous executor parent conversation id from ${source}: ${ids.join(", ")}`,
    );
  }
  return null;
}

function resolveParentConversationId(opts, runDir, ids) {
  if (opts.parentConversationId) {
    return { id: opts.parentConversationId, source: "explicit" };
  }

  const fromEvents = parentIdsFromRunEvents(runDir, ids);
  const eventResolution = oneParentOrThrow(
    fromEvents.parentIds,
    "run userPrompt events",
    "ambiguous_events",
  );
  if (eventResolution) return eventResolution;

  const state = readPromptState(opts.workspaceRoot);
  if (state) {
    const stateIds = parentIdsFromPromptState(state, ids);
    const pendingResolution = oneParentOrThrow(stateIds.pending, "prompt state pending dispatches");
    if (pendingResolution) return pendingResolution;
    const byPromptResolution = oneParentOrThrow(stateIds.byPrompt, "prompt state mappings");
    if (byPromptResolution) return byPromptResolution;
    const knownResolution = oneParentOrThrow(stateIds.knownParents, "prompt state parent ids");
    if (knownResolution) return knownResolution;
  }

  const detail = fromEvents.unreadableIds.length > 0
    ? `; unreadable event metadata for ${fromEvents.unreadableIds.join(", ")}`
    : "";
  throw new ParentResolutionError(
    "unavailable",
    `Executor parent conversation id is unavailable for run ${basename(runDir)}${detail}`,
  );
}

function textFromContent(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (typeof part?.text === "string") return part.text;
      if (typeof part?.content === "string") return part.content;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function transcriptRecordRole(record) {
  const role = record?.role ?? record?.message?.role;
  if (typeof role === "string") return role.toLowerCase();
  const type = record?.type;
  if (type === "user" || type === "assistant") return type;
  return null;
}

function timestampMillis(record) {
  for (const key of ["completed_at", "ended_at", "timestamp", "created_at", "time"]) {
    const value = record?.[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      return value < 1e12 ? value * 1000 : value;
    }
    if (typeof value === "string") {
      const parsed = Date.parse(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function inspectTranscript(transcriptPath) {
  const text = readFileSync(transcriptPath, "utf8");
  const lines = text.split("\n").filter((line) => line.trim());
  const records = [];
  let malformed = false;
  for (const line of lines) {
    try {
      records.push(JSON.parse(line));
    } catch {
      malformed = true;
      break;
    }
  }

  let firstUserMessage = null;
  let assistantChars = 0;
  for (const record of records) {
    const role = transcriptRecordRole(record);
    const content = record?.message?.content ?? record?.content ?? record?.text;
    const extracted = textFromContent(content);
    if (role === "user" && firstUserMessage == null && extracted.trim()) {
      firstUserMessage = extracted;
    }
    if (role === "assistant") assistantChars += extracted.length;
  }

  const finalRecord = malformed ? null : records.at(-1) ?? null;
  const finalType = finalRecord?.type ?? finalRecord?.event_type ?? null;
  const terminal = finalType === "turn_ended";
  const terminalStatus = terminal
    ? String(finalRecord?.status ?? finalRecord?.result?.status ?? "unknown").toLowerCase()
    : null;
  const mtimeMs = statSync(transcriptPath).mtimeMs;

  let incompleteReason = null;
  if (malformed) incompleteReason = "malformed_jsonl";
  else if (records.length === 0) incompleteReason = "empty_transcript";
  else if (!terminal) incompleteReason = "missing_terminal_turn_ended";

  return {
    transcriptPath,
    transcriptText: text,
    conversationId: basename(transcriptPath, ".jsonl"),
    firstUserMessage,
    assistantChars,
    substantive: assistantChars >= MIN_SUBSTANTIVE_CHARS,
    terminal,
    terminalStatus,
    success: terminal && terminalStatus === "success",
    incompleteReason,
    completionMs: terminal ? timestampMillis(finalRecord) ?? mtimeMs : mtimeMs,
    mtimeMs,
  };
}

function assessCapture(runDir, promptId) {
  return assessQuestionCapture(join(runDir, promptId), promptId, {
    expectedAttempts: expectedAttemptsForId(runDir, promptId),
  });
}

function completeAttemptCount(runDir, promptId) {
  try {
    return assessCapture(runDir, promptId).complete_attempts ?? 0;
  } catch {
    return 0;
  }
}

function waitSatisfied(runDir, promptId, baselineAttempts = 0) {
  try {
    const assessment = assessCapture(runDir, promptId);
    const complete = assessment.complete_attempts ?? 0;
    if (isCaptureComplete(assessment)) return true;
    return complete > baselineAttempts;
  } catch {
    return false;
  }
}

function hasCompleteCapture(runDir, promptId) {
  try {
    return isCaptureComplete(assessCapture(runDir, promptId));
  } catch {
    return false;
  }
}

function hasTranscriptCapture(runDir, promptId, conversationId) {
  const records = loadQuestionCaptureRecords(join(runDir, promptId), promptId);
  return records.some(
    (record) => record?.hook === "subagentStop" && record?.conversation_id === conversationId,
  );
}

function promptIdFromRuntimeState(state, conversationId, selectedIds) {
  const matches = new Set();
  for (const map of [
    state?.subagent_conversations,
    state?.by_conversation_id,
    state?.by_subagent_id,
  ]) {
    const id = map?.[conversationId];
    if (selectedIds.has(id)) matches.add(id);
  }
  return matches.size === 1 ? [...matches][0] : null;
}

function promptIdFromCaptureMetadata(runDir, conversationId, ids) {
  const matches = [];
  for (const id of ids) {
    let records;
    try {
      records = loadQuestionCaptureRecords(join(runDir, id), id);
    } catch {
      continue;
    }
    if (
      records.some(
        (record) =>
          record?.subagent_id === conversationId ||
          (record?.hook !== "userPrompt" && record?.conversation_id === conversationId),
      )
    ) {
      matches.push(id);
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

function resolvePromptIdForTranscript(runDir, snapshot, ids, state) {
  const selectedIds = new Set(ids);
  const fromState = promptIdFromRuntimeState(state, snapshot.conversationId, selectedIds);
  if (fromState) return fromState;

  const fromCapture = promptIdFromCaptureMetadata(runDir, snapshot.conversationId, ids);
  if (fromCapture) return fromCapture;

  if (snapshot.firstUserMessage) {
    const fromText = findPromptIdByPromptTextInRun(runDir, snapshot.firstUserMessage);
    if (selectedIds.has(fromText)) return fromText;
  }

  return null;
}

function sortSuccessfulCandidates(a, b) {
  if (a.completionMs !== b.completionMs) return b.completionMs - a.completionMs;
  if (a.substantive !== b.substantive) return a.substantive ? -1 : 1;
  if (a.assistantChars !== b.assistantChars) return b.assistantChars - a.assistantChars;
  return basename(a.transcriptPath).localeCompare(basename(b.transcriptPath));
}

function sortAllCandidates(a, b) {
  if (a.success !== b.success) return a.success ? -1 : 1;
  return sortSuccessfulCandidates(a, b);
}

function transcriptMetadata(candidate) {
  return {
    transcript: basename(candidate.transcriptPath),
    terminal_turn_ended: candidate.terminal,
    terminal_status: candidate.terminalStatus,
    assistant_chars: candidate.assistantChars,
    substantive_assistant: candidate.substantive,
    modified_at: new Date(candidate.mtimeMs).toISOString(),
  };
}

function transcriptFiles(workspaceRoot, parentConversationId) {
  const dirs = subagentTranscriptCandidates(workspaceRoot, parentConversationId)
    .filter((dir) => existsSync(dir));
  const files = new Set();
  for (const dir of dirs) {
    for (const name of readdirSync(dir)) {
      if (name.endsWith(".jsonl")) files.add(join(dir, name));
    }
  }
  return [...files].sort();
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function formatSeconds(ms) {
  return `${Math.floor(ms / 1000)}s`;
}

function writeWaitProgress(opts, startedAt, lastReport, extra = {}) {
  const elapsed = Date.now() - startedAt;
  const remaining = Math.max(0, opts.timeoutMs - elapsed);
  const complete = lastReport?.complete_ids ?? [];
  const pending = (lastReport?.pending ?? []).map((entry) =>
    entry.reason ? `${entry.prompt_id}:${entry.reason}` : entry.prompt_id,
  );
  const failed = (lastReport?.errors ?? [])
    .filter((error) => error.type === "terminal_non_success")
    .map((error) => `${error.prompt_id}:${error.terminal_status ?? "error"}`);
  const incomplete = lastReport?.incomplete_ids ?? [];
  const parts = [
    `[backfill] ${formatSeconds(elapsed)} elapsed, ${formatSeconds(remaining)} left`,
    `complete=${complete.join(",") || "-"}`,
    `pending=${pending.join(",") || "-"}`,
  ];
  if (failed.length) parts.push(`failed=${failed.join(",")}`);
  else if (incomplete.length) parts.push(`incomplete=${incomplete.join(",")}`);
  if (extra.note) parts.push(extra.note);
  process.stderr.write(`${parts.join("  ")}\n`);
}

function retryCutoffs(runDir, ids) {
  const cutoffs = new Map();
  const statusPath = join(runDir, "capture-status.json");
  if (!existsSync(statusPath)) return cutoffs;
  try {
    const status = JSON.parse(readFileSync(statusPath, "utf8"));
    for (const id of ids) {
      const parsed = Date.parse(status?.attempts?.[id]?.last_retry_at ?? "");
      if (Number.isFinite(parsed)) cutoffs.set(id, parsed);
    }
  } catch {
    // The completeness checker will surface malformed status separately.
  }
  return cutoffs;
}

function baseReport(opts, runDir, ids, parentResolution, backfilled, polls, startedAt) {
  return {
    run_dir: runDir,
    parent_conversation_id: parentResolution?.id ?? null,
    parent_resolution: parentResolution?.source ?? null,
    selected_ids: ids,
    wait: opts.wait,
    timeout_ms: opts.timeoutMs,
    poll_ms: opts.pollMs,
    dry_run: opts.dryRun,
    polls,
    elapsed_ms: Date.now() - startedAt,
    backfilled: [...backfilled.values()],
    skipped_complete: [],
    complete_ids: [],
    incomplete_ids: [],
    observed_ids: [],
    selected_candidates: [],
    alternates: [],
    ignored_stale_transcripts: [],
    partial_transcripts: [],
    non_success_transcripts: [],
    skipped_unmatched: [],
    pending: [],
    timed_out_ids: [],
    errors: [],
    agent_ids: {},
  };
}

function scanAndBackfill({
  opts,
  runDir,
  ids,
  parentResolution,
  backfilled,
  polls,
  startedAt,
  baselineAttempts = {},
  agentBindings = new Map(),
}) {
  const report = baseReport(
    opts,
    runDir,
    ids,
    parentResolution,
    backfilled,
    polls,
    startedAt,
  );
  const state = readPromptState(opts.workspaceRoot);
  const candidatesByPrompt = new Map(ids.map((id) => [id, []]));
  const cutoffs = retryCutoffs(runDir, ids);

  report.agent_ids = Object.fromEntries(agentBindings);

  let files = [];
  try {
    if (parentResolution?.id) {
      files = transcriptFiles(opts.workspaceRoot, parentResolution.id);
    }
  } catch {
    report.errors.push({ type: "transcript_directory_read_failed" });
  }
  const pinnedByPath = new Map();
  for (const [promptId, agentId] of agentBindings) {
    const pinned = findAgentTranscript(opts.workspaceRoot, agentId, parentResolution?.id);
    if (!pinned) {
      report.pending.push({ prompt_id: promptId, reason: "agent_transcript_missing", agent_id: agentId });
      continue;
    }
    pinnedByPath.set(pinned, promptId);
    if (!files.includes(pinned)) files.push(pinned);
  }

  for (const transcriptPath of files) {
    let snapshot;
    try {
      snapshot = inspectTranscript(transcriptPath);
    } catch {
      report.errors.push({
        type: "transcript_read_failed",
        transcript: basename(transcriptPath),
      });
      continue;
    }

    const promptId =
      pinnedByPath.get(transcriptPath) ??
      resolvePromptIdForTranscript(runDir, snapshot, ids, state);
    if (!promptId) {
      report.skipped_unmatched.push({
        transcript: basename(transcriptPath),
        reason: "prompt_id_not_resolved",
      });
      continue;
    }
    candidatesByPrompt.get(promptId).push(snapshot);
  }

  const observedIds = new Set();
  const completeIds = new Set();
  for (const promptId of ids) {
    let complete = false;
    try {
      complete = waitSatisfied(runDir, promptId, baselineAttempts[promptId] ?? 0);
    } catch {
      report.errors.push({ type: "capture_read_failed", prompt_id: promptId });
    }
    if (complete) {
      observedIds.add(promptId);
      completeIds.add(promptId);
      report.skipped_complete.push(promptId);
      continue;
    }

    const cutoff = cutoffs.get(promptId) ?? null;
    const allCandidates = candidatesByPrompt.get(promptId).sort(sortAllCandidates);
    const candidates = cutoff == null
      ? allCandidates
      : allCandidates.filter((candidate) => candidate.mtimeMs >= cutoff);
    for (const stale of allCandidates.filter((candidate) => !candidates.includes(candidate))) {
      report.ignored_stale_transcripts.push({
        prompt_id: promptId,
        ...transcriptMetadata(stale),
        reason: "predates_last_retry",
      });
    }

    const terminalCandidates = candidates.filter((candidate) => candidate.terminal);
    const successful = terminalCandidates
      .filter((candidate) => candidate.success)
      .sort(sortSuccessfulCandidates);
    const selected =
      successful.find((candidate) => {
        try {
          return !hasTranscriptCapture(runDir, promptId, candidate.conversationId);
        } catch {
          return true;
        }
      }) ?? successful[0] ?? null;

    for (const candidate of candidates) {
      if (candidate.incompleteReason) {
        report.partial_transcripts.push({
          prompt_id: promptId,
          ...transcriptMetadata(candidate),
          reason: candidate.incompleteReason,
        });
      } else if (!candidate.success) {
        report.non_success_transcripts.push({
          prompt_id: promptId,
          ...transcriptMetadata(candidate),
        });
      }
    }

    if (selected) {
      report.selected_candidates.push({ prompt_id: promptId, ...transcriptMetadata(selected) });
    }
    if (candidates.length > 1) {
      const reportedSelection = selected ?? terminalCandidates.sort(sortAllCandidates)[0] ?? candidates[0];
      report.alternates.push({
        prompt_id: promptId,
        selected: transcriptMetadata(reportedSelection),
        alternates: candidates
          .filter((candidate) => candidate.transcriptPath !== reportedSelection.transcriptPath)
          .map(transcriptMetadata),
      });
    }

    if (terminalCandidates.length === 0) {
      report.pending.push({
        prompt_id: promptId,
        reason: candidates.length > 0 ? "transcript_not_terminal" : "no_transcript_candidate",
      });
      continue;
    }

    observedIds.add(promptId);
    if (!selected) {
      const latestFailure = terminalCandidates.sort(sortSuccessfulCandidates)[0];
      report.errors.push({
        type: "terminal_non_success",
        prompt_id: promptId,
        transcript: basename(latestFailure.transcriptPath),
        terminal_status: latestFailure.terminalStatus,
      });
      report.incomplete_ids.push(promptId);
      continue;
    }

    if (opts.dryRun) {
      const key = `${promptId}:${selected.conversationId}`;
      if (!backfilled.has(key)) {
        backfilled.set(key, {
          prompt_id: promptId,
          transcript: basename(selected.transcriptPath),
          terminal_status: selected.terminalStatus,
          dry_run: true,
        });
      }
      completeIds.add(promptId);
      continue;
    }

    let alreadyCaptured = false;
    try {
      alreadyCaptured = hasTranscriptCapture(runDir, promptId, selected.conversationId);
    } catch {
      report.errors.push({ type: "capture_read_failed", prompt_id: promptId });
    }

    if (!alreadyCaptured) {
      try {
        appendResponseRecord([opts.workspaceRoot], promptId, {
          hook: "subagentStop",
          conversationId: selected.conversationId,
          subagentId: selected.conversationId,
          payload: {
            agent_transcript_path: selected.transcriptPath,
            transcript: selected.transcriptText,
            backfill: true,
            source: "backfill-subagent-captures.mjs",
            terminal_status: selected.terminalStatus,
          },
        });
        const key = `${promptId}:${selected.conversationId}`;
        backfilled.set(key, {
          prompt_id: promptId,
          transcript: basename(selected.transcriptPath),
          terminal_status: selected.terminalStatus,
        });
      } catch {
        report.errors.push({
          type: "backfill_write_failed",
          prompt_id: promptId,
          transcript: basename(selected.transcriptPath),
        });
      }
    }

    try {
      complete = waitSatisfied(runDir, promptId, baselineAttempts[promptId] ?? 0);
    } catch {
      complete = false;
    }
    if (complete) completeIds.add(promptId);
    else report.incomplete_ids.push(promptId);
  }

  report.backfilled = [...backfilled.values()];
  report.observed_ids = [...observedIds].sort();
  report.complete_ids = [...completeIds].sort();
  report.incomplete_ids = [...new Set(report.incomplete_ids)].sort();
  report.elapsed_ms = Date.now() - startedAt;
  return { report, allObserved: observedIds.size === ids.length };
}

function writeReport(report) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

async function main() {
  const opts = parseArgs(process.argv);
  const runDir = resolve(opts.runDir);
  opts.workspaceRoot = resolve(opts.workspaceRoot);
  if (!existsSync(runDir)) {
    process.stderr.write(`Run dir not found: ${runDir}\n`);
    return 1;
  }

  const discoveredIds = discoverIds(runDir);
  const ids = opts.ids.length > 0 ? opts.ids : discoveredIds;
  if (ids.length === 0) {
    process.stderr.write(`No prompt ids found in run: ${runDir}\n`);
    return 1;
  }
  const discovered = new Set(discoveredIds);
  const missingIds = ids.filter((id) => !discovered.has(id));
  if (missingIds.length > 0) {
    process.stderr.write(`Prompt ids not found in run: ${missingIds.join(", ")}\n`);
    return 1;
  }
  const agentBindings = resolveAgentBindings(opts, runDir, ids);
  const allIdsHaveAgent = ids.every((id) => agentBindings.has(id));

  if (!opts.dryRun) {
    const activeRunFile = join(opts.workspaceRoot, "prompt-suites/output/.active-run");
    const relRunDir = runDir.startsWith(`${opts.workspaceRoot}/`)
      ? runDir.slice(opts.workspaceRoot.length + 1)
      : runDir;
    writeFileSync(activeRunFile, `${relRunDir}\n`, "utf8");
  }

  const startedAt = Date.now();
  const backfilled = new Map();
  let parentResolution = null;
  let polls = 0;
  let lastReport = null;
  let lastParentError = null;
  let lastProgressAt = -opts.progressMs;

  const baselineAttempts = Object.fromEntries(
    ids.map((id) => [id, completeAttemptCount(runDir, id)]),
  );

  while (true) {
    const initiallyComplete = ids.filter((id) => waitSatisfied(runDir, id, baselineAttempts[id] ?? 0));
    if (initiallyComplete.length === ids.length) {
      const report = baseReport(opts, runDir, ids, parentResolution, backfilled, polls, startedAt);
      report.parent_resolution ??= "not_required";
      report.skipped_complete = initiallyComplete;
      report.complete_ids = initiallyComplete;
      report.observed_ids = initiallyComplete;
      report.completion_status = "complete";
      writeReport(report);
      return 0;
    }

    if (!parentResolution) {
      if (allIdsHaveAgent) {
        parentResolution = { id: opts.parentConversationId, source: "agent_id" };
        lastParentError = null;
      } else {
        try {
          parentResolution = resolveParentConversationId(opts, runDir, ids);
          lastParentError = null;
        } catch (error) {
          if (!(error instanceof ParentResolutionError)) throw error;
          lastParentError = error;
          if (agentBindings.size > 0) {
            parentResolution = { id: opts.parentConversationId, source: "agent_id_partial" };
            lastParentError = null;
          } else if (error.kind === "ambiguous_events" || !opts.wait) {
            process.stderr.write(`${error.message}\n`);
            return 1;
          }
        }
      }
    }

    if (parentResolution) {
      polls += 1;
      const scanned = scanAndBackfill({
        opts,
        runDir,
        ids,
        parentResolution,
        backfilled,
        polls,
        startedAt,
        baselineAttempts,
        agentBindings,
      });
      lastReport = scanned.report;
      if (scanned.allObserved) {
        const stillWaiting = opts.dryRun
          ? []
          : ids.filter((id) => {
              if (waitSatisfied(runDir, id, baselineAttempts[id] ?? 0)) return false;
              return !lastReport.errors.some(
                (error) => error.prompt_id === id && error.type === "terminal_non_success",
              );
            });
        if (stillWaiting.length === 0) {
          lastReport.completion_status = opts.dryRun
            ? "dry_run_ready"
            : lastReport.incomplete_ids.length > 0
              ? "observed_incomplete"
              : "complete";
          writeReport(lastReport);
          return 0;
        }
        if (!opts.wait) {
          lastReport.completion_status = "incomplete";
          writeReport(lastReport);
          process.stderr.write(
            `Backfill incomplete: ${stillWaiting.join(", ")}\n`,
          );
          return 1;
        }
      } else if (!opts.wait) {
        lastReport.completion_status = "incomplete";
        writeReport(lastReport);
        process.stderr.write(
          `Backfill incomplete: ${lastReport.pending.map((entry) => entry.prompt_id).join(", ")}\n`,
        );
        return 1;
      }
    }

    const elapsed = Date.now() - startedAt;
    if (opts.wait && opts.progressMs > 0 && elapsed - lastProgressAt >= opts.progressMs) {
      writeWaitProgress(opts, startedAt, lastReport, {
        note: lastParentError ? `parent:${lastParentError.kind ?? "unresolved"}` : null,
      });
      lastProgressAt = elapsed;
    }
    if (elapsed >= opts.timeoutMs) {
      const report = lastReport ?? baseReport(
        opts,
        runDir,
        ids,
        parentResolution,
        backfilled,
        polls,
        startedAt,
      );
      if (lastParentError) {
        report.errors.push({ type: "parent_resolution", reason: lastParentError.message });
        const completeWithoutParent = ids.filter((id) =>
          waitSatisfied(runDir, id, baselineAttempts[id] ?? 0),
        );
        report.skipped_complete = completeWithoutParent;
        report.complete_ids = completeWithoutParent;
        report.observed_ids = completeWithoutParent;
        report.pending = ids
          .filter((id) => !completeWithoutParent.includes(id))
          .map((promptId) => ({
            prompt_id: promptId,
            reason: "parent_conversation_id_unavailable",
          }));
      }
      report.elapsed_ms = Date.now() - startedAt;
      report.timed_out_ids = report.pending.map((entry) => entry.prompt_id);
      report.completion_status = "timed_out";
      writeReport(report);
      process.stderr.write(
        `Backfill wait timed out after ${report.elapsed_ms} ms; incomplete: ${report.timed_out_ids.join(", ")}\n`,
      );
      return 1;
    }

    await sleep(Math.min(opts.pollMs, Math.max(1, opts.timeoutMs - elapsed)));
  }
}

main()
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((error) => {
    process.stderr.write(
      `Backfill failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  });
