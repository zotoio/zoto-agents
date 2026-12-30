#!/usr/bin/env node
// afterFileEdit hook: append write-audit record when agent Write touches
// prompt-suites/output/out-<run>/<id>/prompt.txt (tight path mask in lib).

import { readFileSync } from "node:fs";
import { captureResponseJsonlWrite } from "./capture-transcript-lib.mjs";
import { normalizeSubagentId } from "./save-agent-payload-lib.mjs";

function log(message) {
  process.stderr.write(`capture-transcript: ${message}\n`);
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
    process.exit(0);
  }

  if (!input?.file_path) {
    process.exit(0);
  }

  const result = captureResponseJsonlWrite(input.file_path, {
    source: "afterFileEdit",
    conversation_id: input.conversation_id,
    subagent_id: input.subagent_id ? normalizeSubagentId(input.subagent_id) : null,
    model: input.model,
    workspaceRoots: Array.isArray(input.workspace_roots) ? input.workspace_roots : [],
  });

  if (!result.ok) {
    if (result.reason !== "path does not match capture mask") {
      log(result.reason);
    }
    process.exit(0);
  }

  log(`appended ${result.manifest} (hook=afterFileEdit, id=${result.id})`);
  process.exit(0);
}

main();
