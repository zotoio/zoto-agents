import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { themePacksRoot, workspaceRoot } from "./paths.mjs";

export function listMcpToolCatalog({
  mcpServer,
  workspace = workspaceRoot(),
  toolkit,
} = {}) {
  if (!mcpServer) throw new Error("mcp_server is required to list tools");
  const script = join(
    themePacksRoot(toolkit),
    "mcp-tool-calling",
    "scripts",
    "list-mcp-tools.mjs",
  );
  const ran = spawnSync(
    process.execPath,
    [script, "--mcp-server", mcpServer],
    {
      cwd: workspace,
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  if (ran.status !== 0) {
    throw new Error(ran.stderr || ran.stdout || "list-mcp-tools failed");
  }
  const parsed = JSON.parse(ran.stdout);
  if (!Array.isArray(parsed.tools) || parsed.tools.length === 0) {
    throw new Error("MCP server returned an empty tool catalog");
  }
  return parsed;
}
