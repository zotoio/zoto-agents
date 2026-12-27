import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type AgentHost = "cursor" | "claude-code" | "codex" | "unknown";

export interface HostInstallLayout {
  host: AgentHost;
  pluginRoot: string;
  reloadRequired: boolean;
  registerClaude: boolean;
}

export function detectAgentHost(env: NodeJS.ProcessEnv = process.env): AgentHost {
  if (env.CURSOR_AGENT === "1" || env.CURSOR_TRACE_ID || env.CURSOR_CLOUD_AGENT) {
    return "cursor";
  }
  if (
    env.CLAUDE_CODE === "1" ||
    env.CLAUDE_CODE_CLI === "1" ||
    existsSync(join(homedir(), ".claude", "settings.json"))
  ) {
    return "claude-code";
  }
  const codexHome = env.CODEX_HOME ?? join(homedir(), ".codex");
  if (env.CODEX_HOME || existsSync(join(codexHome, "config.toml")) || existsSync(codexHome)) {
    return "codex";
  }
  if (existsSync(join(homedir(), ".cursor"))) return "cursor";
  return "unknown";
}

export function resolveHostInstallLayout(
  host: AgentHost,
  env: NodeJS.ProcessEnv = process.env,
): HostInstallLayout {
  const home = homedir();
  const pluginName = "zoto-spec-system";

  switch (host) {
    case "claude-code":
      return {
        host,
        pluginRoot: join(home, ".cursor", "plugins", "local", pluginName),
        reloadRequired: true,
        registerClaude: true,
      };
    case "codex": {
      const codexHome = env.CODEX_HOME ?? join(home, ".codex");
      return {
        host,
        pluginRoot: join(codexHome, "plugins", "local", pluginName),
        reloadRequired: true,
        registerClaude: false,
      };
    }
    case "cursor":
    default:
      return {
        host: host === "unknown" ? "cursor" : host,
        pluginRoot: join(home, ".cursor", "plugins", "local", pluginName),
        reloadRequired: true,
        registerClaude: existsSync(join(home, ".claude")),
      };
  }
}

export function cursorPluginScanRoots(): string[] {
  const home = homedir();
  return [
    join(home, ".cursor", "plugins", "local"),
    join(home, ".cursor", "plugins"),
    join(home, ".cursor", "plugins", "cache"),
  ];
}

export function claudePluginScanRoots(): string[] {
  return [join(homedir(), ".claude", "plugins")];
}

export function codexPluginScanRoots(env: NodeJS.ProcessEnv = process.env): string[] {
  const codexHome = env.CODEX_HOME ?? join(homedir(), ".codex");
  return [join(codexHome, "plugins", "local"), join(codexHome, "plugins")];
}