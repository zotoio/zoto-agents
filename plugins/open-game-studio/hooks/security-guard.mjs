#!/usr/bin/env node
import path from "node:path";
import { checkShellCommand } from "./lib/shell-rules.mjs";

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

function deny(reason) {
  process.stdout.write(JSON.stringify({ decision: "deny", reason }) + "\n");
}

function isSensitiveSecretPath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath) return null;
  const normalized = rawPath.replace(/\\/g, "/");
  const base = path.posix.basename(normalized).toLowerCase();

  // Allow non-secret template files
  if (
    base === ".env.example" ||
    base === ".env.sample" ||
    base === ".env.template" ||
    base === "config.example.json"
  ) {
    return null;
  }

  if (base === ".env" || base.startsWith(".env.")) {
    return `Refusing access to secret environment file "${base}". Read or configure credentials through environment variables instead.`;
  }

  if (base === "butler_creds" || base.endsWith(".pem") || base.endsWith(".p12") || base.endsWith(".keystore") || base.endsWith(".jks")) {
    return `Refusing access to credential or signing key file "${base}". Manage signing keys and itch.io credentials outside the agent loop.`;
  }

  if (
    /(?:^|\/)\.claude\/skills\/acestep[^/]*\/scripts\/config\.json$/i.test(normalized)
  ) {
    return "Refusing access to legacy ACE-Step plaintext config.json. Pass ACESTEP_API_KEY via environment variables instead.";
  }

  if (/(?:^|\/)saved\/mcp\/capability-token$/i.test(normalized)) {
    return 'Refusing access to Unreal EngineWire capability token ("Saved/MCP/capability-token"). Keep MCP tokens out of git and agent transcripts.';
  }

  return null;
}

function checkWebFetch(url) {
  if (typeof url !== "string") return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "169.254.169.254" || host === "metadata.google.internal") {
    return `Refusing metadata endpoint fetch (${host}).`;
  }
  return null;
}

function evaluateEvent(event) {
  const profile = event.tool_profile;
  if (profile && typeof profile === "object" && typeof profile.name === "string" && profile.input && typeof profile.input === "object") {
    switch (profile.name) {
      case "shell":
        return checkShellCommand(profile.input.command);
      case "file.read":
        return isSensitiveSecretPath(profile.input.path);
      case "file.modify": {
        const ops = Array.isArray(profile.input.operations) ? profile.input.operations : [];
        for (const op of ops) {
          if (!op || typeof op !== "object") continue;
          const r =
            isSensitiveSecretPath(op.path) ||
            isSensitiveSecretPath(op.from) ||
            isSensitiveSecretPath(op.to);
          if (r) return r;
        }
        return null;
      }
      case "web.fetch":
        return checkWebFetch(profile.input.url);
      default:
        // Unknown tool_profile.name MUST be treated as opaque per Agent Plugins 1.1.0 §7.3.6
        return null;
    }
  }

  // Fallback for clients that do not emit tool_profile
  const input = event.tool_input;
  if (input && typeof input === "object") {
    for (const command of [input.command, input.cmd]) {
      if (typeof command === "string") return checkShellCommand(command);
      // Some clients send an argument list such as ["bash", "-lc", "..."]: quote each part so it stays one word.
      if (Array.isArray(command)) return checkShellCommand(command.map((part) => `'${String(part).replaceAll("'", "'\\''")}'`).join(" "));
    }
    if (typeof input.file_path === "string") return isSensitiveSecretPath(input.file_path);
    if (typeof input.path === "string") return isSensitiveSecretPath(input.path);
  }
  return null;
}

async function main() {
  const raw = (await readStdin()).trim();
  if (!raw) return;

  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return;
  }

  if (!event || event.hook_event_name !== "PreToolUse") {
    return;
  }

  const reason = evaluateEvent(event);
  if (reason) {
    deny(reason);
  }
}

main().catch(() => {
  process.exit(0);
});
