#!/usr/bin/env node
// Route eval subagent file writes and shell side-effects into <run>/<id>/scratch/.

import {
  foreignScratchPromptId,
  isNestedAgentTool,
  isParentConversation,
  isPathUnderScratch,
  isWorkspaceReadTool,
  loadState,
  readHookInput,
  resolveEvalPromptId,
  resolveScratchRelDir,
  rewritePathUnderScratch,
  shellCommandExploresRepoRoot,
  shellCommandTargetsForeignScratch,
  shellCommandTargetsRepoRoot,
  shouldEnforceScratchWorkspace,
  workspaceReadEscapesScratch,
} from "./save-agent-payload-lib.mjs";
import { recordFileActivity } from "./file-activity-lib.mjs";

function respond(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function allow() {
  respond({ permission: "allow" });
}

function deny(agentMessage) {
  respond({
    permission: "deny",
    agent_message: agentMessage,
  });
}

function main() {
  let input;
  try {
    input = readHookInput();
  } catch {
    allow();
    return;
  }

  if (!input) {
    allow();
    return;
  }

  const workspaceRoots = Array.isArray(input.workspace_roots) ? input.workspace_roots : [];
  const root = workspaceRoots[0] ?? process.env.CURSOR_PROJECT_DIR ?? process.cwd();
  const conversationId = input.conversation_id ?? input.session_id ?? null;
  const state = loadState(workspaceRoots);

  if (conversationId && isParentConversation(state, conversationId)) {
    allow();
    return;
  }

  if (!shouldEnforceScratchWorkspace(state, input, workspaceRoots)) {
    allow();
    return;
  }

  const scratchRel = resolveScratchRelDir(workspaceRoots, input, state);
  if (!scratchRel) {
    deny(
      "Prompt-suite eval subagents must keep generated artifacts inside the active run scratch workspace.",
    );
    return;
  }

  const promptId = resolveEvalPromptId(workspaceRoots, input, state);
  const event = input.hook_event_name;
  const toolName = input.tool_name ?? "";

  if (event === "preToolUse" && isNestedAgentTool(toolName)) {
    deny(`Keep work inside ${scratchRel}/.`);
    return;
  }

  if (event === "preToolUse" && isWorkspaceReadTool(toolName)) {
    const toolInput = input.tool_input ?? {};
    if (workspaceReadEscapesScratch(root, scratchRel, toolName, toolInput)) {
      deny(`Keep work inside ${scratchRel}/.`);
      return;
    }
    allow();
    return;
  }

  if (event === "preToolUse" && (toolName === "Write" || toolName === "StrReplace")) {
    const toolInput = input.tool_input ?? {};
    const originalPath = toolInput.path ?? toolInput.file_path ?? null;
    if (!originalPath || typeof originalPath !== "string") {
      allow();
      return;
    }

    if (foreignScratchPromptId(originalPath, promptId)) {
      recordFileActivity(workspaceRoots, input, state, {
        tool: input.tool_name,
        requested_path: originalPath,
        resolved_path: originalPath,
        outcome: "denied",
        reason: `Path is outside locked scratch ${scratchRel}/`,
      });
      deny(
        `Keep generated files inside ${scratchRel}/. ` +
          `Do not write to ${originalPath} in the repository tree.`,
      );
      return;
    }

    const alreadyUnderScratch = isPathUnderScratch(root, scratchRel, originalPath);
    const rewritten = alreadyUnderScratch
      ? null
      : rewritePathUnderScratch(root, scratchRel, originalPath);
    recordFileActivity(workspaceRoots, input, state, {
      tool: input.tool_name,
      requested_path: originalPath,
      resolved_path: rewritten ?? originalPath,
      outcome: rewritten ? "redirected" : alreadyUnderScratch ? "allowed" : "attempted",
      oldString: toolInput.old_string ?? toolInput.oldString ?? null,
      newString: toolInput.new_string ?? toolInput.newString ?? null,
    });

    if (alreadyUnderScratch) {
      allow();
      return;
    }

    if (!rewritten) {
      deny(
        `Keep generated files inside ${scratchRel}/. ` +
          `Do not write to ${originalPath} in the repository tree.`,
      );
      return;
    }

    respond({
      permission: "allow",
      updated_input: {
        ...toolInput,
        ...(toolInput.path != null ? { path: rewritten } : {}),
        ...(toolInput.file_path != null ? { file_path: rewritten } : {}),
      },
    });
    return;
  }

  if (event === "beforeShellExecution") {
    const command = input.command ?? input.tool_input?.command ?? "";
    if (typeof command !== "string" || !command.trim()) {
      allow();
      return;
    }

    if (shellCommandTargetsForeignScratch(command, promptId)) {
      recordFileActivity(workspaceRoots, input, state, {
        tool: "Shell",
        command,
        outcome: "denied",
        reason: `Command would create artifacts outside ${scratchRel}/`,
      });
      deny(
        `Keep generated artifacts inside ${scratchRel}/. ` +
          `Example: cd ${scratchRel} && <your command>.`,
      );
      return;
    }

    if (
      shellCommandTargetsRepoRoot(root, scratchRel, command) ||
      shellCommandExploresRepoRoot(root, scratchRel, command)
    ) {
      recordFileActivity(workspaceRoots, input, state, {
        tool: "Shell",
        command,
        outcome: "denied",
        reason: `Command would create artifacts outside ${scratchRel}/`,
      });
      deny(
        `Keep generated artifacts inside ${scratchRel}/. ` +
          `Example: cd ${scratchRel} && <your command>.`,
      );
      return;
    }

    recordFileActivity(workspaceRoots, input, state, {
      tool: "Shell",
      command,
      outcome: "attempted",
    });
    allow();
    return;
  }

  allow();
}

main();
