import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { workspaceRoot } from "./paths.mjs";

const SECRETISH = /(api[_-]?key|token|secret|password|bearer\s+[a-z0-9._-]+)/i;
const MAX_ASKS = 16;
const MAX_ASK_CHARS = 140;

export function projectSlugFromWorkspaceRoot(root) {
  return resolve(root).replace(/\\/g, "/").replace(/^\//, "").replace(/\//g, "-");
}

export function cursorTranscriptRoots(workspace = workspaceRoot()) {
  const roots = [];
  const local = join(workspace, "agent-transcripts");
  if (existsSync(local)) roots.push(local);
  const slug = projectSlugFromWorkspaceRoot(workspace);
  const cursor = join(homedir(), ".cursor", "projects", slug, "agent-transcripts");
  if (existsSync(cursor)) roots.push(cursor);
  return roots;
}

function walkJsonl(dir, files = []) {
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walkJsonl(path, files);
    else if (entry.isFile() && entry.name.endsWith(".jsonl")) files.push(path);
  }
  return files;
}

function contentParts(record) {
  const message = record?.message ?? record;
  const content = message?.content ?? record?.content;
  if (Array.isArray(content)) return content;
  if (typeof content === "string") return [{ type: "text", text: content }];
  return [];
}

function bump(map, key) {
  if (!key) return;
  map[key] = (map[key] || 0) + 1;
}

function clipAsk(text) {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim();
  if (!cleaned || SECRETISH.test(cleaned)) return null;
  return cleaned.length > MAX_ASK_CHARS ? `${cleaned.slice(0, MAX_ASK_CHARS - 1)}…` : cleaned;
}

function mcpToolName(part) {
  const name = part?.name || part?.toolName || "";
  if (name && name !== "CallMcpTool" && name !== "CallDynamicTool") return name;
  const args = part?.input || part?.arguments || {};
  return args.toolName || args.tool || args.name || null;
}

export function analyseCursorTranscripts({
  workspace = workspaceRoot(),
  limitFiles = 400,
} = {}) {
  const roots = cursorTranscriptRoots(workspace);
  if (!roots.length) {
    return {
      supported: false,
      client: "cursor",
      reason: "no Cursor agent transcripts found for this workspace",
      files: 0,
      tool_counts: {},
      mcp_tools: {},
      user_asks: [],
    };
  }

  const files = roots.flatMap((root) => walkJsonl(root)).slice(0, limitFiles);
  const toolCounts = {};
  const mcpTools = {};
  const asks = [];
  const seenAsks = new Set();

  for (const file of files) {
    let text;
    try {
      if (statSync(file).size > 2_000_000) continue;
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      const role = record.role || record.message?.role;
      for (const part of contentParts(record)) {
        const type = part?.type || "";
        if (type === "tool_use" || type === "tool_call" || part?.name) {
          const tool = part.name || part.toolName;
          bump(toolCounts, tool);
          if (tool === "CallMcpTool" || tool === "CallDynamicTool" || part?.server) {
            bump(mcpTools, mcpToolName(part) || tool);
          }
        }
        if (role === "user" && (type === "text" || typeof part === "string")) {
          const ask = clipAsk(part.text || part);
          if (ask && !seenAsks.has(ask) && asks.length < MAX_ASKS) {
            seenAsks.add(ask);
            asks.push(ask);
          }
        }
      }
    }
  }

  return {
    supported: true,
    client: "cursor",
    roots,
    files: files.length,
    tool_counts: sortCounts(toolCounts),
    mcp_tools: sortCounts(mcpTools),
    user_asks: asks,
  };
}

function sortCounts(map) {
  return Object.fromEntries(
    Object.entries(map).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
  );
}
