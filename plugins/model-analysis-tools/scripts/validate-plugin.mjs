#!/usr/bin/env node
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const required = [
  ".cursor-plugin/plugin.json",
  ".claude-plugin/plugin.json",
  "plugin.json",
  "mcp.json",
  "skills/prompt-suite-analyse-results/SKILL.md",
  "commands/z-prompt-suite-analyse-results.md",
  "bin/model-analysis.mjs",
  "mcp/server.mjs",
];
const missing = required.filter((rel) => !existsSync(join(root, rel)));
if (missing.length) {
  console.error("missing:", missing.join(", "));
  process.exit(1);
}
console.log("model-analysis-tools plugin layout ok");
