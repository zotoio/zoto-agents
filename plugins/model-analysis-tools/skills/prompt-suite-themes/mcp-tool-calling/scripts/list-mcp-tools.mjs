/**
 * List tools on an MCP server for suite generation.
 *
 *   node list-mcp-tools.mjs --mcp-server <spec> [--config <mcp.json>]... [--timeout-ms n]
 *
 * <spec> is a configured server name (mcpServers key), an http(s) URL, or a
 * stdio command (`stdio:` optional). Configured names come from --config
 * files, else <repo>/.cursor/mcp.json layered over ~/.cursor/mcp.json.
 * Later files win on the same name. Env and headers are used to connect
 * and are never printed.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const CLIENT_INFO = { name: "prompt-suite-list-mcp-tools", version: "1.0.0" };
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_TOOL_PAGES = 50;

export function splitCommandLine(input) {
  const source = String(input ?? "").trim().replace(/^stdio:/, "");
  const parts = [];
  let current = "";
  let quote = null;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === "\\" && i + 1 < source.length) {
      current += source[i + 1];
      i += 1;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        parts.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (quote) throw new Error("unclosed quote in MCP server command");
  if (current) parts.push(current);
  if (parts.length === 0) throw new Error("MCP server command is empty");
  return { command: parts[0], args: parts.slice(1) };
}

export function serverSlug(spec) {
  const trimmed = String(spec ?? "").trim();
  let raw = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    const url = new URL(trimmed);
    raw = url.port ? `${url.hostname}-${url.port}` : url.hostname;
  } else if (trimmed.startsWith("stdio:") || /\s/.test(trimmed)) {
    raw = splitCommandLine(trimmed).command.split(/[/\\]/).pop();
  }
  const slug = raw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug || "server";
}

export function redactSpec(spec) {
  const trimmed = String(spec ?? "").trim();
  if (!/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    if (!url.username && !url.password) return trimmed;
    url.username = "";
    url.password = "";
    return url.toString();
  } catch {
    return trimmed;
  }
}

function stringRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") out[key] = item;
  }
  return out;
}

export function loadMcpServers(paths) {
  const servers = new Map();
  for (const path of paths) {
    if (!path || !existsSync(path)) continue;
    let parsed;
    try {
      parsed = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      throw new Error(`mcp.json at ${path} is not valid JSON`);
    }
    const table = parsed?.mcpServers;
    if (!table || typeof table !== "object" || Array.isArray(table)) continue;
    for (const [name, cfg] of Object.entries(table)) {
      if (!cfg || typeof cfg !== "object") continue;
      if (typeof cfg.url === "string" && cfg.url.trim()) {
        servers.set(name, {
          transport: "http",
          url: cfg.url.trim(),
          headers: stringRecord(cfg.headers),
        });
      } else if (typeof cfg.command === "string" && cfg.command.trim()) {
        servers.set(name, {
          transport: "stdio",
          command: cfg.command.trim(),
          args: Array.isArray(cfg.args) ? cfg.args.map(String) : [],
          env: stringRecord(cfg.env),
        });
      }
    }
  }
  return servers;
}

export function defaultConfigPaths(repoRoot = process.cwd()) {
  return [resolve(homedir(), ".cursor", "mcp.json"), resolve(repoRoot, ".cursor", "mcp.json")];
}

function httpTarget(url, headers = {}) {
  return {
    transport: "http",
    url,
    headers,
    resolved: { transport: "http", url: redactSpec(url) },
  };
}

function stdioTarget(command, args, env = {}) {
  return {
    transport: "stdio",
    command,
    args,
    env,
    resolved: { transport: "stdio", command, args },
  };
}

export function resolveMcpTarget(spec, servers = new Map()) {
  const trimmed = String(spec ?? "").trim();
  if (!trimmed) throw new Error("--mcp-server is required");
  if (/^https?:\/\//i.test(trimmed)) return httpTarget(trimmed);
  if (trimmed.startsWith("stdio:")) {
    const parsed = splitCommandLine(trimmed);
    return stdioTarget(parsed.command, parsed.args);
  }
  if (!/\s/.test(trimmed) && servers.has(trimmed)) {
    const cfg = servers.get(trimmed);
    if (cfg.transport === "http") return httpTarget(cfg.url, cfg.headers);
    return stdioTarget(cfg.command, cfg.args, cfg.env);
  }
  if (!/\s/.test(trimmed) && !trimmed.startsWith("./") && !trimmed.startsWith("/")) {
    const names = [...servers.keys()].sort();
    const known = names.length ? names.join(", ") : "(none)";
    throw new Error(
      `unknown MCP server ${JSON.stringify(trimmed)}. Pass an http(s) URL, a stdio command, or a configured name: ${known}`,
    );
  }
  const parsed = splitCommandLine(trimmed);
  return stdioTarget(parsed.command, parsed.args);
}

export function snapshotTools(tools) {
  return tools.map((tool) => {
    const record = {
      name: tool.name,
      description: typeof tool.description === "string" ? tool.description : "",
      inputSchema: tool.inputSchema ?? { type: "object" },
    };
    if (typeof tool.title === "string" && tool.title) record.title = tool.title;
    if (tool.outputSchema && typeof tool.outputSchema === "object") record.outputSchema = tool.outputSchema;
    if (tool.annotations && typeof tool.annotations === "object") record.annotations = tool.annotations;
    return record;
  });
}

export async function listAllTools(client) {
  const tools = [];
  let cursor;
  for (let page = 0; page < MAX_TOOL_PAGES; page += 1) {
    const listed = await client.listTools(cursor ? { cursor } : undefined);
    tools.push(...(listed.tools ?? []));
    cursor = listed.nextCursor;
    if (!cursor) break;
  }
  if (cursor) throw new Error(`tools/list still has pages after ${MAX_TOOL_PAGES}`);
  return snapshotTools(tools);
}

async function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function connectAndList(transport, timeoutMs) {
  const client = new Client(CLIENT_INFO);
  try {
    await withTimeout(client.connect(transport), timeoutMs, "MCP connect");
    return await withTimeout(listAllTools(client), timeoutMs, "tools/list");
  } finally {
    await client.close().catch(() => {});
  }
}

async function listHttp(target, timeoutMs) {
  const url = new URL(target.url);
  const init = Object.keys(target.headers).length ? { headers: target.headers } : undefined;
  const errors = [];
  try {
    return await connectAndList(new StreamableHTTPClientTransport(url, { requestInit: init }), timeoutMs);
  } catch (error) {
    errors.push(`streamable HTTP: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    return await connectAndList(new SSEClientTransport(url, { requestInit: init }), timeoutMs);
  } catch (error) {
    errors.push(`SSE: ${error instanceof Error ? error.message : String(error)}`);
  }
  throw new Error(errors.join("; "));
}

async function listStdio(target, timeoutMs) {
  const transport = new StdioClientTransport({
    command: target.command,
    args: target.args,
    env: { ...getDefaultEnvironment(), ...target.env },
    stderr: "pipe",
  });
  return connectAndList(transport, timeoutMs);
}

export async function listMcpTools(spec, { configPaths = [], timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const servers = loadMcpServers(configPaths);
  const target = resolveMcpTarget(spec, servers);
  const tools = target.transport === "http"
    ? await listHttp(target, timeoutMs)
    : await listStdio(target, timeoutMs);
  if (tools.length === 0) throw new Error("server listed no tools");
  return {
    mcp_server: redactSpec(spec),
    transport: target.transport,
    resolved: target.resolved,
    tools,
  };
}

function optionValue(argv, index, option) {
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${option} requires a value`);
  return value;
}

export function parseListArgs(argv) {
  const opts = {
    mcpServer: "",
    configPaths: [],
    timeoutMs: DEFAULT_TIMEOUT_MS,
    repoRoot: process.cwd(),
  };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--mcp-server") {
      opts.mcpServer = optionValue(argv, i, arg);
      i += 1;
    } else if (arg === "--config") {
      opts.configPaths.push(optionValue(argv, i, arg));
      i += 1;
    } else if (arg === "--repo-root") {
      opts.repoRoot = optionValue(argv, i, arg);
      i += 1;
    } else if (arg === "--timeout-ms") {
      opts.timeoutMs = Number(optionValue(argv, i, arg));
      i += 1;
    } else {
      throw new Error(`unknown argument ${arg}`);
    }
  }
  if (!opts.mcpServer) throw new Error("--mcp-server is required");
  if (!Number.isFinite(opts.timeoutMs) || opts.timeoutMs <= 0) {
    throw new Error("--timeout-ms must be a positive number");
  }
  if (opts.configPaths.length === 0) opts.configPaths = defaultConfigPaths(opts.repoRoot);
  return opts;
}

async function main() {
  const opts = parseListArgs(process.argv);
  const listing = await listMcpTools(opts.mcpServer, {
    configPaths: opts.configPaths,
    timeoutMs: opts.timeoutMs,
  });
  process.stdout.write(`${JSON.stringify(listing, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`list-mcp-tools: ${message}\n`);
    process.exit(1);
  });
}
