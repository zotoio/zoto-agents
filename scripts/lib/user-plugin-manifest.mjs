/**
 * Canonical standalone payload manifest for zoto-agents plugins.
 *
 * Shared by `.cursor/hooks/sync-plugins.mjs` (monorepo auto-sync) and
 * `scripts/user-plugins.mjs` (user-level install / update / verify) so every
 * plugin installs with all runtime files it needs outside the monorepo.
 */

import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const SYNCABLE_DIRS = new Set([
  ".cursor-plugin",
  ".claude-plugin",
  "agents",
  "assets",
  "commands",
  "docs",
  "hooks",
  "rules",
  "skills",
  "templates",
]);

export const SYNCABLE_FILES = new Set([
  "CHANGELOG.md",
  "LICENSE",
  "README.md",
  "package.json",
  "plugin.json",
]);

/** Extra top-level dirs/files required when a plugin runs standalone. */
export const PLUGIN_EXTRA_SYNC = {
  "open-game-studio": {
    dirs: ["scripts"],
    files: [
      "mcp.json",
      "hooks.json",
      "upstream.json",
      "d20-release-pin.json",
      "SECURITY-REVIEW.md",
      "THIRD_PARTY_NOTICES.md",
      "README.upstream.md",
    ],
  },
  "crux-compress": {
    dirs: ["spec", "scripts"],
    files: ["upstream.json"],
  },
  "zoto-spec-system": {
    dirs: ["cli", "scripts", "src"],
    files: [],
  },
  "zoto-cursor-top": {
    dirs: ["bin", "dist", "scripts"],
    files: [],
  },
  "zoto-eval-system": {
    dirs: ["engine", "scripts"],
    files: [],
  },
  "model-analysis-tools": {
    dirs: ["bin", "mcp", "src", "scripts"],
    files: ["mcp.json", "hooks.json", "upstream.json"],
  },
};

export const PLUGIN_PRESETS = {
  d20: ["open-game-studio", "crux-compress", "zoto-spec-system"],
};

export function pluginExtraSync(pluginName) {
  return PLUGIN_EXTRA_SYNC[pluginName] ?? null;
}

/**
 * Copy a plugin's complete standalone runtime payload from `pluginSrc` to
 * `installDir` (which must already exist and be clean).
 */
export function copyPluginPayload(pluginSrc, installDir, pluginName, { resolveMcpPluginRoot = false } = {}) {
  mkdirSync(installDir, { recursive: true });

  for (const dir of SYNCABLE_DIRS) {
    const src = join(pluginSrc, dir);
    if (existsSync(src)) {
      cpSync(src, join(installDir, dir), { recursive: true });
    }
  }
  for (const file of SYNCABLE_FILES) {
    const src = join(pluginSrc, file);
    if (existsSync(src)) {
      copyFileSync(src, join(installDir, file));
    }
  }

  const extra = pluginExtraSync(pluginName);
  if (extra) {
    for (const dirName of extra.dirs) {
      const src = join(pluginSrc, dirName);
      if (existsSync(src)) {
        cpSync(src, join(installDir, dirName), { recursive: true });
      }
    }
    for (const fileName of extra.files) {
      const src = join(pluginSrc, fileName);
      if (existsSync(src)) {
        copyFileSync(src, join(installDir, fileName));
      }
    }
  }

  if (resolveMcpPluginRoot) {
    const installedMcp = join(installDir, "mcp.json");
    if (existsSync(installedMcp)) {
      const raw = readFileSync(installedMcp, "utf-8");
      if (raw.includes("${PLUGIN_ROOT}")) {
        writeFileSync(installedMcp, raw.replaceAll("${PLUGIN_ROOT}", installDir), "utf-8");
      }
    }
  }
}
