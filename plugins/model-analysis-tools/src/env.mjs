import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { workspaceRoot } from "./paths.mjs";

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
  for (const name of [".env.local", ".env"]) {
    const path = join(workspace, name);
    if (existsSync(path)) loadEnvFile(path);
  }
}

export function cursorApiKey(env = process.env) {
  const key = String(env.CURSOR_API_KEY || "").trim();
  return key || null;
}
