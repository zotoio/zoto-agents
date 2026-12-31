import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { toolkitRoot, workspaceRoot } from "./paths.mjs";

const require = createRequire(import.meta.url);

function applyEnvText(text) {
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] == null) process.env[key] = value;
  }
}

function loadEnvFile(path) {
  try {
    const { config } = require("dotenv");
    config({ path, override: false, quiet: true });
  } catch {
    applyEnvText(readFileSync(path, "utf8"));
  }
}

export function loadWorkspaceEnv(workspace = workspaceRoot()) {
  const roots = [workspace];
  const toolkit = toolkitRoot();
  if (toolkit && toolkit !== workspace) roots.push(toolkit);
  for (const root of roots) {
    for (const name of [".env.local", ".env"]) {
      const path = join(root, name);
      if (existsSync(path)) loadEnvFile(path);
    }
  }
}

export function cursorApiKey(env = process.env) {
  const key = String(env.CURSOR_API_KEY || env.GROK_BUILD_API_KEY || "").trim();
  return key || null;
}

export function agentHostedChat(env = process.env) {
  return Boolean(
    String(env.CURSOR_AGENT || "").trim() ||
      String(env.CURSOR_CONVERSATION_ID || "").trim() ||
      String(env.CURSOR_PLUGIN_ROOT || "").trim(),
  );
}

export function resolveCursorInferenceKey({
  apiKey = null,
  agentFactory = null,
  env = process.env,
  action = "run Cursor inference",
} = {}) {
  if (agentFactory) return apiKey || undefined;
  const key = apiKey ?? cursorApiKey(env);
  if (key) return key;
  if (agentHostedChat(env)) return undefined;
  throw new Error(
    `CURSOR_API_KEY is required to ${action} when the CLI runs standalone. Agent-hosted chat uses the Cursor session.`,
  );
}
