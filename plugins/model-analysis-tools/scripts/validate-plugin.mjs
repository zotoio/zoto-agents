#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const HOSTED_MCP = "https://analysis.botz.ai/mcp";

const marketplace = existsSync(join(root, "skills/prompt-suite-analyse-results/SKILL.md"));
const required = [
  ".cursor-plugin/plugin.json",
  ".claude-plugin/plugin.json",
  "plugin.json",
  "mcp.json",
  "mcp.local.json",
  "mcp/server.mjs",
  "bin/model-analysis.mjs",
  "src/mcp-server.mjs",
  marketplace
    ? "skills/prompt-suite-analyse-results/SKILL.md"
    : ".cursor/skills/prompt-suite-analyse-results/SKILL.md",
];
if (!marketplace) {
  required.push("src/index.mjs");
}
const missing = required.filter((rel) => !existsSync(join(root, rel)));
if (missing.length) {
  console.error("missing:", missing.join(", "));
  process.exit(1);
}

const cursor = JSON.parse(readFileSync(join(root, ".cursor-plugin/plugin.json"), "utf8"));
const portable = JSON.parse(readFileSync(join(root, "plugin.json"), "utf8"));
const claude = JSON.parse(readFileSync(join(root, ".claude-plugin/plugin.json"), "utf8"));
if (cursor.name !== portable.name || cursor.name !== claude.name) {
  console.error("plugin manifests disagree on name");
  process.exit(1);
}
if (cursor.version !== portable.version || cursor.version !== claude.version) {
  console.error("plugin manifests disagree on version");
  process.exit(1);
}

const mcp = JSON.parse(readFileSync(join(root, "mcp.json"), "utf8"));
const hosted = mcp.mcpServers?.["model-analysis"];
if (!hosted?.url || hosted.url !== HOSTED_MCP) {
  console.error("mcp.json must default model-analysis to", HOSTED_MCP);
  process.exit(1);
}

const local = JSON.parse(readFileSync(join(root, "mcp.local.json"), "utf8"));
const stdio = local.mcpServers?.["model-analysis"];
if (stdio?.type !== "stdio" || !stdio.args?.some((a) => String(a).includes("mcp/server.mjs"))) {
  console.error("mcp.local.json must declare local stdio mcp/server.mjs");
  process.exit(1);
}

const cliSource = readFileSync(join(root, "bin/model-analysis.mjs"), "utf8");
if (/\bfrom\s+["'].*mcp\/server\.mjs["']/.test(cliSource)) {
  console.error("bin/model-analysis.mjs must not import mcp/server.mjs");
  process.exit(1);
}

const mcpEntry = readFileSync(join(root, "mcp/server.mjs"), "utf8");
if (/\bfrom\s+["'].*bin\/model-analysis\.mjs["']/.test(mcpEntry)) {
  console.error("mcp/server.mjs must not import bin/model-analysis.mjs");
  process.exit(1);
}

console.log("model-analysis-tools source plugin layout ok");