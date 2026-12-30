#!/usr/bin/env node
// subagentStop hook: append transcript payload to .../output/out-<run>/<id>/events.jsonl

import { existsSync, readFileSync } from "node:fs";
import {
  activeRunDir,
  appendResponseRecord,
  normalizeSubagentId,
  readHookInput,
  registerSubagentStop,
  resolveSubagentStopPromptId,
  resolveSubagentTranscriptPath,
  runDirAbsForPrompt,
  sanitizePath,
} from "./save-agent-payload-lib.mjs";

const EVENTS_JSONL_IN_RUN =
  /[/\\]output[/\\]out-[^/\\]+[/\\]([A-Z][0-9]{2}-P[0-9]{2})[/\\]events\.jsonl$/;
const CAPTURE_JSON_IN_RUN =
  /[/\\]output[/\\]out-[^/\\]+[/\\]([A-Z][0-9]{2}-P[0-9]{2})[/\\]capture\.json$/;
const PROMPT_TXT_IN_RUN =
  /[/\\]output[/\\]out-[^/\\]+[/\\]([A-Z][0-9]{2}-P[0-9]{2})[/\\]prompt\.txt$/;
const LEGACY_RESPONSE_JSONL_IN_RUN = /[/\\]output[/\\]out-[^/\\]+[/\\]([^/\\]+)\.response\.jsonl$/;
const LEGACY_PROMPT_TXT_IN_RUN = /[/\\]output[/\\]out-[^/\\]+[/\\]([^/\\]+)\.txt$/;
const PROMPT_ID = /\b([A-Z][0-9]{2}-P[0-9]{2})\b/;

function log(message) {
  process.stderr.write(`save-subagent-transcript: ${message}\n`);
}

function resolveFromModifiedFiles(modifiedFiles) {
  for (const pattern of [
    EVENTS_JSONL_IN_RUN,
    CAPTURE_JSON_IN_RUN,
    PROMPT_TXT_IN_RUN,
    LEGACY_RESPONSE_JSONL_IN_RUN,
    LEGACY_PROMPT_TXT_IN_RUN,
  ]) {
    for (const file of modifiedFiles) {
      const match = file.match(pattern);
      if (match) return { id: match[1] };
    }
  }

  return null;
}

function extractPromptId(...parts) {
  for (const part of parts) {
    if (!part) continue;
    const match = String(part).match(PROMPT_ID);
    if (match) return match[1];
  }
  return null;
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
  const source = resolveSubagentTranscriptPath(input, workspaceRoots);
  if (!source || typeof source !== "string") {
    log("missing agent_transcript_path");
    process.exit(0);
  }

  if (!existsSync(source)) {
    log(`source transcript not found: ${sanitizePath(source, workspaceRoots)}`);
    process.exit(0);
  }

  const modifiedFiles = Array.isArray(input.modified_files) ? input.modified_files : [];

  let id = null;
  const fromModified = resolveFromModifiedFiles(modifiedFiles);
  if (fromModified) {
    id = fromModified.id;
  } else {
    id = resolveSubagentStopPromptId(workspaceRoots, input);
  }

  if (!id) {
    log(
      `no prompt id for subagent ${input.subagent_id ?? "unknown"} (no output/out-*/<id>/ paths or prompt id in task)`,
    );
    process.exit(0);
  }

  const transcript = readFileSync(source, "utf8");
  registerSubagentStop(workspaceRoots, {
    subagentId: input.subagent_id ?? null,
    conversationId: input.conversation_id ?? input.parent_conversation_id ?? null,
    promptId: id,
  });

  const { dest } = appendResponseRecord(workspaceRoots, id, {
    hook: "subagentStop",
    conversationId: input.conversation_id ?? input.parent_conversation_id ?? null,
    subagentId: input.subagent_id ? normalizeSubagentId(input.subagent_id) : null,
    payload: {
      agent_transcript_path: sanitizePath(source, workspaceRoots),
      transcript,
      task: input.task ?? null,
      description: input.description ?? null,
      summary: input.summary ?? null,
      run_dir: sanitizePath(runDirAbsForPrompt(workspaceRoots, id), workspaceRoots),
    },
  });

  log(
    `appended ${sanitizePath(dest, workspaceRoots)} (hook=subagentStop, id=${id}, subagent_id=${input.subagent_id ?? "unknown"})`,
  );

  process.exit(0);
}

main();
