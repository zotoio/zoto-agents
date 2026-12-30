#!/usr/bin/env node
// subagentStart hook: queue prompt id for the next subagent conversation.

import {
  ensureUserPromptRecord,
  resolvePromptId,
  normalizeSubagentId,
  readHookInput,
  registerSubagentStart,
  sanitizePath,
} from "./save-agent-payload-lib.mjs";

function log(message) {
  process.stderr.write(`register-subagent-prompt-id: ${message}\n`);
}

function main() {
  let input;
  try {
    input = readHookInput();
  } catch (error) {
    log(`invalid hook input: ${error instanceof Error ? error.message : String(error)}`);
    process.stdout.write("{}\n");
    process.exit(0);
  }

  if (!input) {
    process.stdout.write("{}\n");
    process.exit(0);
  }

  const workspaceRoots = Array.isArray(input.workspace_roots) ? input.workspace_roots : [];
  const promptId = resolvePromptId(workspaceRoots, input.task, input.description);

  if (promptId) {
    const subagentId = input.subagent_id ? normalizeSubagentId(input.subagent_id) : null;
    registerSubagentStart(workspaceRoots, {
      subagentId,
      promptId,
      parentConversationId: input.parent_conversation_id ?? null,
    });

    const promptCapture = ensureUserPromptRecord(workspaceRoots, promptId, {
      subagentId,
      parentConversationId: input.parent_conversation_id ?? null,
      task: input.task ?? null,
    });
    if (promptCapture.ok && !promptCapture.skipped) {
      log(`appended userPrompt to ${sanitizePath(promptCapture.dest, workspaceRoots)} (id=${promptId})`);
    } else if (promptCapture.skipped) {
      log(`userPrompt already present for ${promptId}`);
    } else {
      log(`userPrompt not captured for ${promptId}: ${promptCapture.reason ?? "unknown"}`);
    }

    log(`queued ${promptId} for subagent ${subagentId ?? "unknown"} (parent=${input.parent_conversation_id ?? "unknown"})`);
  }

  process.stdout.write("{}\n");
  process.exit(0);
}

main();
