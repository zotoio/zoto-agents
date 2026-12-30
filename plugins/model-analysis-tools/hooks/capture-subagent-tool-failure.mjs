#!/usr/bin/env node
// postToolUseFailure: record failed Write/StrReplace attempts for eval subagents.

import { readFileSync } from "node:fs";
import {
  isParentConversation,
  loadState,
  resolveEvalPromptId,
} from "./save-agent-payload-lib.mjs";
import { recordFileActivity } from "./file-activity-lib.mjs";

function readHookInput() {
  const raw = readFileSync(0, "utf8");
  if (!raw.trim()) return null;
  return JSON.parse(raw);
}

function main() {
  let input;
  try {
    input = readHookInput();
  } catch {
    process.stdout.write("{}\n");
    return;
  }

  const tool = input.tool_name;
  if (tool !== "Write" && tool !== "StrReplace") {
    process.stdout.write("{}\n");
    return;
  }

  const workspaceRoots = Array.isArray(input.workspace_roots) ? input.workspace_roots : [];
  const conversationId = input.conversation_id ?? input.session_id ?? null;
  const state = loadState(workspaceRoots);

  if (conversationId && isParentConversation(state, conversationId)) {
    process.stdout.write("{}\n");
    return;
  }

  if (!resolveEvalPromptId(workspaceRoots, input, state)) {
    process.stdout.write("{}\n");
    return;
  }

  const toolInput = input.tool_input ?? {};
  const path = toolInput.path ?? toolInput.file_path ?? null;

  recordFileActivity(workspaceRoots, input, state, {
    tool,
    requested_path: path,
    resolved_path: path,
    outcome: "failed",
    reason: input.error_message ?? input.failure_type ?? "tool execution failed",
    oldString: toolInput.old_string ?? toolInput.oldString ?? null,
    newString: toolInput.new_string ?? toolInput.newString ?? null,
  });

  process.stdout.write("{}\n");
}

main();
