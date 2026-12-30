import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  appendResponseRecord,
  resolveEvalPromptId,
  sanitizePath,
} from "./save-agent-payload-lib.mjs";
import { loadResponseRecords } from "./response-jsonl-format-lib.mjs";

function normalizeSlashes(path) {
  return path.replace(/\\/g, "/");
}

function inferAction({ tool, requestedPath, oldString, newString }) {
  if (tool === "Shell") return "execute";
  if (tool === "StrReplace" && oldString != null && newString != null) {
    return oldString === "" ? "create" : "modify";
  }
  if (requestedPath) return "create";
  return "unknown";
}

function fileStats(workspaceRoot, relOrAbsPath) {
  if (!relOrAbsPath) return {};
  const abs = relOrAbsPath.startsWith("/")
    ? relOrAbsPath
    : join(workspaceRoot, relOrAbsPath);
  if (!existsSync(abs)) return {};
  try {
    const stat = statSync(abs);
    return {
      bytes: stat.size,
      exists: true,
    };
  } catch {
    return {};
  }
}

/** Append a fileActivity record to the prompt's events.jsonl. */
export function recordFileActivity(workspaceRoots, input, state, details) {
  const promptId = resolveEvalPromptId(workspaceRoots, input, state);
  if (!promptId) return { ok: false, reason: "no eval prompt id" };

  const root = workspaceRoots[0] ?? process.env.CURSOR_PROJECT_DIR ?? process.cwd();
  const requestedPath = details.requested_path ?? details.path ?? null;
  const resolvedPath = details.resolved_path ?? requestedPath;
  const tool = details.tool ?? "unknown";
  const payload = {
    tool,
    action: details.action ?? inferAction({ tool, requestedPath, ...details }),
    outcome: details.outcome ?? "attempted",
    requested_path: requestedPath ? sanitizePath(requestedPath, workspaceRoots) : null,
    resolved_path: resolvedPath ? sanitizePath(resolvedPath, workspaceRoots) : null,
    command: details.command ?? null,
    reason: details.reason ?? null,
    model: input.model ?? null,
    ...fileStats(root, resolvedPath ?? requestedPath),
  };

  const { dest, record } = appendResponseRecord(workspaceRoots, promptId, {
    hook: "fileActivity",
    conversationId: input.conversation_id ?? input.session_id ?? null,
    subagentId: input.subagent_id ?? null,
    payload,
  });

  return { ok: true, promptId, dest, record };
}

function activityKey(entry) {
  return [
    entry.tool,
    entry.requested_path ?? "",
    entry.resolved_path ?? "",
    entry.command ?? "",
    entry.outcome,
    entry.captured_at,
  ].join("\0");
}

/** Collapse duplicate adjacent attempts; prefer completed > redirected > denied > attempted. */
const OUTCOME_RANK = {
  completed: 4,
  executed: 3,
  redirected: 2,
  denied: 1,
  failed: 1,
  attempted: 0,
};

function mergeActivities(entries) {
  const byPath = new Map();
  for (const entry of entries) {
    const key = `${entry.tool}\0${entry.resolved_path ?? entry.requested_path ?? entry.command ?? ""}`;
    const existing = byPath.get(key);
    if (!existing || (OUTCOME_RANK[entry.outcome] ?? 0) >= (OUTCOME_RANK[existing.outcome] ?? 0)) {
      byPath.set(key, { ...entry });
    }
  }
  return [...byPath.values()].sort((a, b) => a.captured_at.localeCompare(b.captured_at));
}

/** Extract fileActivity records from capture records. */
export function extractFileActivity(records) {
  const entries = records
    .filter((record) => record.hook === "fileActivity")
    .map((record) => ({
      captured_at: record.captured_at,
      tool: record.payload?.tool ?? "unknown",
      action: record.payload?.action ?? "unknown",
      outcome: record.payload?.outcome ?? "attempted",
      requested_path: record.payload?.requested_path ?? null,
      resolved_path: record.payload?.resolved_path ?? null,
      command: record.payload?.command ?? null,
      reason: record.payload?.reason ?? null,
      bytes: record.payload?.bytes ?? null,
      exists: record.payload?.exists ?? null,
    }));

  return mergeActivities(entries);
}

export function summarizeFileActivity(entries) {
  const summary = {
    total: entries.length,
    completed: 0,
    redirected: 0,
    denied: 0,
    failed: 0,
    attempted: 0,
    paths: [],
  };

  for (const entry of entries) {
    summary[entry.outcome] = (summary[entry.outcome] ?? 0) + 1;
    const path = entry.resolved_path ?? entry.requested_path;
    if (path && !summary.paths.includes(path)) summary.paths.push(path);
  }

  return summary;
}

export function loadFileActivityForQuestion(questionDir, promptId) {
  const eventsPath = join(questionDir, "events.jsonl");
  const capturePath = join(questionDir, "capture.json");
  let records = [];
  if (existsSync(eventsPath)) {
    records = loadResponseRecords(eventsPath);
  } else if (existsSync(capturePath)) {
    records = loadResponseRecords(capturePath);
  }
  const file_activity = extractFileActivity(records);
  return {
    file_activity,
    file_activity_summary: summarizeFileActivity(file_activity),
  };
}
