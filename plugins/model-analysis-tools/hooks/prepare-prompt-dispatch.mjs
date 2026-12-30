#!/usr/bin/env node
// CLI: register dispatch hash for hook routing, emit raw prompt text on stdout.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { registerPromptDispatch } from "./save-agent-payload-lib.mjs";

function main() {
  const [promptId, promptPath] = process.argv.slice(2);
  if (!promptId || !promptPath) {
    process.stderr.write("Usage: prepare-prompt-dispatch.mjs <promptId> <promptPath>\n");
    process.exit(1);
  }

  const absolutePromptPath = resolve(promptPath);
  const text = readFileSync(absolutePromptPath, "utf8");
  const workspaceRoot = process.env.CURSOR_PROJECT_DIR ?? process.cwd();
  const workspaceRoots = [workspaceRoot];

  registerPromptDispatch(workspaceRoots, promptId, text);
  process.stdout.write(text);
}

main();
