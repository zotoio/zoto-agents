#!/usr/bin/env node
/**
 * Cursor afterFileEdit → Agent Plugins PostToolUse adapter for post-edit-check.mjs.
 */
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TARGET = join(__dirname, "post-edit-check.mjs");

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

  const toolInput = {
    ...(event.tool_input && typeof event.tool_input === "object" ? event.tool_input : {}),
  };
  if (typeof event.file_path === "string" && !toolInput.file_path) toolInput.file_path = event.file_path;
  if (typeof event.path === "string" && !toolInput.path) toolInput.path = event.path;

  return JSON.stringify({
    ...event,
    hook_event_name: "PostToolUse",
    tool_input: toolInput,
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
