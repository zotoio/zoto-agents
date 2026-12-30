#!/usr/bin/env node
// afterFileEdit: record completed file writes/edits for eval subagent sessions.

import { readFileSync } from "node:fs";
import {
  isParentConversation,
  loadState,
  normalizeSubagentId,
  resolveEvalPromptId,
} from "./save-agent-payload-lib.mjs";
import { recordFileActivity } from "./file-activity-lib.mjs";

function log(message) {
  process.stderr.write(`capture-subagent-file-activity: ${message}\n`);
}

function readHookInput() {
  const raw = readFileSync(0, "utf8");
  if (!raw.trim()) return null;
  return JSON.parse(raw);
}

function main() {
  let input;
  try {
    input = readHookInput();
  } catch (error) {
    log(`invalid hook input: ${error instanceof Error ? error.message : String(error)}`);
    process.stdout.write("{}\n");
    return;
  }

  if (!input?.file_path) {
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

  const result = recordFileActivity(workspaceRoots, input, state, {
    tool: "Write",
    requested_path: input.file_path,
    resolved_path: input.file_path,
    outcome: "completed",
  });

  if (result.ok) {
    log(`recorded completed edit for ${result.promptId}: ${input.file_path}`);
  }

  process.stdout.write("{}\n");
}

main();
