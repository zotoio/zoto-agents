#!/usr/bin/env node
/**
 * Cursor beforeShellExecution / beforeMCPExecution → Agent Plugins PreToolUse.
 * Preserves security-guard.mjs behaviour by presenting a PreToolUse event with
 * tool_input.command (and optional path fields).
 */
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TARGET = join(__dirname, "security-guard.mjs");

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
  if (typeof event.command === "string" && !toolInput.command) toolInput.command = event.command;
  if (typeof event.cmd === "string" && !toolInput.cmd) toolInput.cmd = event.cmd;
  if (typeof event.file_path === "string" && !toolInput.file_path) toolInput.file_path = event.file_path;
  if (typeof event.path === "string" && !toolInput.path) toolInput.path = event.path;

  return JSON.stringify({
    ...event,
    hook_event_name: "PreToolUse",
    tool_input: toolInput,
  });
}

function mapDecision(stdout) {
  const text = stdout.trim();
  if (!text) return "";
  try {
    const parsed = JSON.parse(text);
    if (parsed && parsed.decision === "deny") {
      // Cursor beforeShellExecution expects permission decision shapes; surface deny.
      return JSON.stringify({
        decision: "deny",
        reason: parsed.reason || "Blocked by Open Game Studio security guard",
        permission: "deny",
      });
    }
  } catch {
    /* pass through */
  }
  return text;
}

async function main() {
  const adapted = adapt(await readStdin());
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TARGET], {
      stdio: ["pipe", "pipe", "inherit"],
      env: process.env,
    });
    let out = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      out += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      const mapped = mapDecision(out);
      if (mapped) process.stdout.write(mapped.endsWith("\n") ? mapped : `${mapped}\n`);
      if (code && code !== 0) process.exit(code);
      resolve();
    });
    child.stdin.write(adapted);
    child.stdin.end();
  });
}

main().catch(() => process.exit(0));
