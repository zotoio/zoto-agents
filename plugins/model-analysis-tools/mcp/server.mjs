#!/usr/bin/env node
/**
 * Local MCP entry point (stdio or loopback HTTP). Shared tool wiring lives in src/mcp-server.mjs.
 * The hosted platform serves MCP at https://analysis.botz.ai/mcp via site/server.mjs.
 */
import { loadWorkspaceEnv } from "../src/env.mjs";
import { runMcpCli } from "../src/mcp-server.mjs";

loadWorkspaceEnv();

const invokedDirectly =
  process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("mcp/server.mjs");
if (invokedDirectly) {
  await runMcpCli(process.argv);
}