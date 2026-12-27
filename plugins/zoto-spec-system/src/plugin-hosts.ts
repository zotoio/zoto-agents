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

/** Explicit override for install target (CLI --host or ZOTO_AGENT_HOST). */
export function parseAgentHostOverride(
  raw: string | undefined,
): AgentHost | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  if (v === "cursor" || v === "claude-code" || v === "codex") return v;
  return undefined;
}

export function detectAgentHost(env: NodeJS.ProcessEnv = process.env): AgentHost {
  const override = parseAgentHostOverride(env.ZOTO_AGENT_HOST);
  if (override) return override;

  if (
    env.CURSOR_AGENT === "1" ||
    env.CURSOR_TRACE_ID ||
    env.CURSOR_CLOUD_AGENT ||
    env.CURSOR_SESSION_ID
  ) {
    return "cursor";
  }

  if (env.CLAUDE_CODE === "1" || env.CLAUDE_CODE_CLI === "1" || env.ANTHROPIC_CLAUDE_CODE) {
    return "claude-code";
  }

  if (env.CODEX_HOME || env.OPENAI_CODEX || env.CODEX_CLI === "1") {
    return "codex";
  }

  const codexHome = join(homedir(), ".codex");
  if (existsSync(join(codexHome, "config.toml"))) {
    return "codex";
  }

  if (existsSync(join(homedir(), ".cursor"))) {
    return "cursor";
  }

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
        registerClaude:
          env.CLAUDE_CODE === "1" ||
          env.CLAUDE_CODE_CLI === "1" ||
          existsSync(join(home, ".claude", "plugins", "installed_plugins.json")),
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