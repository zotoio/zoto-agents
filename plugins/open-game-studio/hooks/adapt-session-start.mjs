#!/usr/bin/env node
/**
 * Cursor sessionStart → Agent Plugins SessionStart adapter.
 * Remaps Cursor's sessionStart stdin payload so session-context.mjs sees
 * hook_event_name=SessionStart and a cwd string.
 */
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TARGET = join(__dirname, "session-context.mjs");

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(""));
  });
}

function adapt(raw) {
  let event = {};
  try {
    event = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    event = {};
  }
  const cwd =
    (typeof event.cwd === "string" && event.cwd) ||
    (typeof event.working_directory === "string" && event.working_directory) ||
    (typeof event.workspace_roots?.[0] === "string" && event.workspace_roots[0]) ||
    process.env.CURSOR_PROJECT_DIR ||
    process.cwd();
  return JSON.stringify({
    ...event,
    hook_event_name: "SessionStart",
    cwd,
  });
}

async function main() {
  const adapted = adapt(await readStdin());
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TARGET], {
      stdio: ["pipe", "inherit", "inherit"],
      env: process.env,
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code && code !== 0) process.exit(code);
      resolve();
    });
    child.stdin.write(adapted);
    child.stdin.end();
  });
}

main().catch(() => process.exit(0));
