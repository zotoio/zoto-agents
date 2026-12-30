#!/usr/bin/env node
// afterShellExecution: record shell commands that ran for eval subagent sessions.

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

  const command = input.command ?? input.tool_input?.command ?? null;
  if (command) {
    recordFileActivity(workspaceRoots, input, state, {
      tool: "Shell",
      command,
      outcome: "executed",
    });
  }

  process.stdout.write("{}\n");
}

main();
