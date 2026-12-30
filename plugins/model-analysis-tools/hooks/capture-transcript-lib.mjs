import { existsSync, statSync } from "node:fs";
import {
  appendResponseRecord,
  eventsJsonlPath,
  sanitizePath,
} from "./save-agent-payload-lib.mjs";
import { loadResponseRecords } from "./response-jsonl-format-lib.mjs";
import {
  extractPromptIdFromPath,
  matchesCapturePath,
} from "./prompt-masks/prompt-mask-lib.mjs";
import { PATTERN as QUESTION_PROMPT_PATH } from "./prompt-masks/question-prompt-txt/mask.mjs";
import { PATTERN as LEGACY_RESPONSE_JSONL_PATH } from "./prompt-masks/legacy-response-jsonl/mask.mjs";

export {
  QUESTION_PROMPT_PATH,
  LEGACY_RESPONSE_JSONL_PATH,
  matchesCapturePath,
  extractPromptIdFromPath,
};

/** afterFileEdit: append a write-audit record when an agent Write touches a captured prompt file */
export function captureResponseJsonlWrite(filePath, context = {}) {
  if (!filePath || typeof filePath !== "string") {
    return { ok: false, reason: "missing file_path" };
  }

  if (!matchesCapturePath(filePath)) {
    return { ok: false, reason: "path does not match capture mask" };
  }

  if (!existsSync(filePath)) {
    return {
      ok: false,
      reason: `file not found: ${sanitizePath(filePath, context.workspaceRoots ?? [])}`,
    };
  }

  const id = extractPromptIdFromPath(filePath);
  if (!id) {
    return { ok: false, reason: "could not extract prompt id from path" };
  }

  const workspaceRoots = context.workspaceRoots ?? [];
  const { size } = statSync(filePath);
  const eventsPath = eventsJsonlPath(workspaceRoots, id);
  const hookRecords = (() => {
    try {
      return loadResponseRecords(eventsPath).length;
    } catch {
      return null;
    }
  })();

  const { dest, record } = appendResponseRecord(workspaceRoots, id, {
    hook: "afterFileEdit",
    conversationId: context.conversation_id ?? null,
    subagentId: context.subagent_id ?? null,
    payload: {
      path: sanitizePath(filePath, workspaceRoots),
      source: context.source ?? "afterFileEdit",
      bytes: size,
      hook_records: hookRecords,
      model: context.model ?? null,
    },
  });

  return {
    ok: true,
    id,
    manifest: sanitizePath(dest, workspaceRoots),
    record,
  };
}

// Keep export name used by capture-transcript.mjs
export const captureTranscript = captureResponseJsonlWrite;
