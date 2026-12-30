#!/usr/bin/env node
// afterAgentResponse hook: append payload to prompt-suites/output/out-<run>/<id>/events.jsonl

import {
  appendResponseRecord,
  normalizeSubagentId,
  readHookInput,
  resolveSubagentCapture,
  sanitizePath,
} from "./save-agent-payload-lib.mjs";

function log(message) {
  process.stderr.write(`save-agent-response: ${message}\n`);
}

function main() {
  let input;
  try {
    input = readHookInput();
  } catch (error) {
    log(`invalid hook input: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(0);
  }

  if (!input) {
    log("empty hook input");
    process.exit(0);
  }

  const workspaceRoots = Array.isArray(input.workspace_roots) ? input.workspace_roots : [];
  const capture = resolveSubagentCapture(input);

  if (!capture) {
    log(`skipped non-subagent conversation_id=${input.conversation_id ?? "unknown"}`);
    process.exit(0);
  }

  const { promptId, conversationId, subagentId } = capture;
  const { dest } = appendResponseRecord(workspaceRoots, promptId, {
    hook: "afterAgentResponse",
    conversationId,
    subagentId: subagentId ?? (input.subagent_id ? normalizeSubagentId(input.subagent_id) : null),
    payload: input,
  });
  log(`appended ${sanitizePath(dest, workspaceRoots)} (hook=afterAgentResponse, promptId=${promptId}, conversationId=${conversationId})`);

  process.exit(0);
}

main();
