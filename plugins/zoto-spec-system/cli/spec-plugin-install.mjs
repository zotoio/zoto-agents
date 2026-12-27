#!/usr/bin/env tsx
import { createRequire as __specCreateRequire } from "module"; const require = __specCreateRequire(import.meta.url);
import {
  claudePluginScanRoots,
  codexPluginScanRoots,
  cursorPluginScanRoots,
  detectAgentHost,
  parseSemver,
  probeSpecPlugin,
  resolveHostInstallLayout
} from "./chunk-VFGHKRQN.mjs";
import "./chunk-DK63AAAM.mjs";

// src/plugin-install.ts
import { execFileSync } from "child_process";
import {
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from "fs";
import { get as httpsGet } from "https";
import { homedir } from "os";
import { dirname, join, resolve } from "path";
var OFFICIAL_SPEC_SYSTEM_INSTALL_REPO = "zotoio/zoto-agents";
var OFFICIAL_SPEC_SYSTEM_INSTALL_URL = `https://github.com/${OFFICIAL_SPEC_SYSTEM_INSTALL_REPO}`;
var DEFAULT_SPEC_SYSTEM_RELEASE_REF = "v0.10.0";
var PLUGIN_SUBPATH = "plugins/zoto-spec-system";
var PLUGIN_NAME = "zoto-spec-system";
var PLUGIN_ID = `${PLUGIN_NAME}@local`;
var ALLOWED_DOWNLOAD_HOSTS = /* @__PURE__ */ new Set([
  "github.com",
  "codeload.github.com",
  "objects.githubusercontent.com"
]);
function readJsonFile(path) {
  if (!existsSync(path)) {
    return { ok: true, data: {}, missing: true };
  }
  try {
    const raw = readFileSync(path, "utf-8");
    const data = JSON.parse(raw);
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      return { ok: false, error: "JSON root must be an object", path };
    }
    return { ok: true, data, missing: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg, path };
  }
}
function registerClaudePlugin(installDir, dryRun) {
  const claudePlugins = join(homedir(), ".claude", "plugins", "installed_plugins.json");
  const pluginsRead = readJsonFile(claudePlugins);
  if (!pluginsRead.ok) {
    throw new Error(
      `Refusing to install: cannot parse ${pluginsRead.path} (${pluginsRead.error}). Fix the file manually and retry.`
    );
  }
  const data = pluginsRead.data;
  const plugins = data.plugins ?? {};
  const existing = Array.isArray(plugins[PLUGIN_ID]) ? plugins[PLUGIN_ID] : [];
  const filtered = existing.filter(
    (e) => !(e && typeof e === "object" && e.scope === "user")
  );
  filtered.unshift({ scope: "user", installPath: installDir });
  plugins[PLUGIN_ID] = filtered;
  data.plugins = plugins;
  if (dryRun) return;
  mkdirSync(dirname(claudePlugins), { recursive: true });
  writeFileSync(claudePlugins, `${JSON.stringify(data, null, 2)}
`, "utf-8");
  const settingsPath = join(homedir(), ".claude", "settings.json");
  const settingsRead = readJsonFile(settingsPath);
  if (!settingsRead.ok) {
    throw new Error(
      `Refusing to install: cannot parse ${settingsRead.path} (${settingsRead.error}). Fix the file manually and retry.`
    );
  }
  const settings = settingsRead.data;
  const enabled = settings.enabledPlugins ?? {};
  enabled[PLUGIN_ID] = true;
  settings.enabledPlugins = enabled;
  mkdirSync(dirname(settingsPath), { recursive: true });
  writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}
`, "utf-8");
}
function assertAllowedDownloadUrl(currentUrl) {
  let host;
  try {
    host = new URL(currentUrl).hostname.toLowerCase();
  } catch {
    throw new Error(`Invalid download URL: ${currentUrl}`);
  }
  if (!ALLOWED_DOWNLOAD_HOSTS.has(host)) {
    throw new Error(`Refusing download from untrusted host: ${host}`);
  }
}
async function downloadFile(url, destFile) {
  await new Promise((resolvePromise, reject) => {
    const fetch = (currentUrl, redirects) => {
      if (redirects > 5) {
        reject(new Error(`Too many redirects for ${url}`));
        return;
      }
      try {
        assertAllowedDownloadUrl(currentUrl);
      } catch (err) {
        reject(err);
        return;
      }
      httpsGet(currentUrl, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          const loc = res.headers.location;
          if (!loc) {
            reject(new Error(`Redirect without location for ${currentUrl}`));
            return;
          }
          const next = new URL(loc, currentUrl).href;
          fetch(next, redirects + 1);
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`Download failed: HTTP ${res.statusCode} for ${currentUrl}`));
          return;
        }
        const out = createWriteStream(destFile);
        res.pipe(out);
        out.on("finish", () => resolvePromise());
        out.on("error", reject);
      }).on("error", reject);
    };
    fetch(url, 0);
  });
}
function findPluginInExtracted(extractRoot) {
  const direct = join(extractRoot, PLUGIN_SUBPATH);
  if (existsSync(direct)) return resolve(direct);
  for (const ent of readdirSync(extractRoot, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const candidate = join(extractRoot, ent.name, PLUGIN_SUBPATH);
    if (existsSync(candidate)) return resolve(candidate);
  }
  throw new Error(`Extracted archive missing ${PLUGIN_SUBPATH}`);
}
function assertTarballEntryPathsSafe(entries) {
  for (const raw of entries) {
    const entry = raw.trim().replace(/\/$/, "");
    if (!entry) continue;
    if (entry.startsWith("/") || /^[A-Za-z]:[\\/]/.test(entry)) {
      throw new Error(`Refusing tarball with absolute path entry: ${entry}`);
    }
    const segments = entry.split(/[/\\]/);
    if (segments.some((seg) => seg === "..")) {
      throw new Error(`Refusing tarball with path traversal entry: ${entry}`);
    }
  }
}
function listTarballEntries(archivePath) {
  const listing = execFileSync("tar", ["-tzf", archivePath], {
    encoding: "utf-8",
    maxBuffer: 64 * 1024 * 1024
  });
  return listing.split("\n");
}
async function extractGithubArchive(archivePath, extractRoot) {
  assertTarballEntryPathsSafe(listTarballEntries(archivePath));
  mkdirSync(extractRoot, { recursive: true });
  const absExtract = resolve(extractRoot);
  execFileSync("tar", ["-xzf", archivePath, "-C", absExtract, "--no-same-owner"], {
    stdio: "pipe"
  });
  return findPluginInExtracted(absExtract);
}
var PLUGIN_DIRS = [
  ".cursor-plugin",
  ".claude-plugin",
  "agents",
  "commands",
  "docs",
  "hooks",
  "rules",
  "scripts",
  "skills",
  "src",
  "templates",
  "cli"
];
var PLUGIN_FILES = [
  "CHANGELOG.md",
  "LICENSE",
  "README.md",
  "package.json",
  "plugin.json",
  "package-lock.json"
];
function copyPluginTree(src, dest, dryRun) {
  const absSrc = resolve(src);
  if (dryRun) return;
  if (existsSync(dest)) {
    const backup = `${dest}.backup-${Date.now()}`;
    cpSync(dest, backup, { recursive: true });
    rmSync(dest, { recursive: true, force: true });
  }
  mkdirSync(dest, { recursive: true });
  for (const dir of PLUGIN_DIRS) {
    const from = join(absSrc, dir);
    if (existsSync(from)) {
      const to = join(dest, dir);
      cpSync(from, to, { recursive: true });
    }
  }
  for (const file of PLUGIN_FILES) {
    const from = join(absSrc, file);
    if (existsSync(from)) {
      cpSync(from, join(dest, file));
    }
  }
}
function ensurePluginDependencies(installDir, dryRun) {
  if (dryRun) return;
  if (existsSync(join(installDir, "cli", "spec-plugin-probe.mjs"))) return;
  if (existsSync(join(installDir, "node_modules", "tsx"))) return;
  if (!existsSync(join(installDir, "package.json"))) return;
  try {
    execFileSync("npm", ["install", "--omit=dev"], {
      cwd: installDir,
      stdio: "pipe",
      timeout: 12e4
    });
  } catch {
  }
}
function probeRootsForHost(host, env) {
  switch (host) {
    case "codex":
      return codexPluginScanRoots(env);
    case "claude-code":
      return [...cursorPluginScanRoots(), ...claudePluginScanRoots()];
    default:
      return cursorPluginScanRoots();
  }
}
async function installSpecPlugin(options) {
  const env = options.env ?? process.env;
  const host = options.host ?? detectAgentHost(env);
  const layout = resolveHostInstallLayout(host, env);
  const releaseRef = options.releaseRef ?? DEFAULT_SPEC_SYSTEM_RELEASE_REF;
  const dryRun = options.dryRun ?? false;
  const installPath = layout.pluginRoot;
  const before = probeSpecPlugin(options.requiredVersion, {
    repoRoot: options.repoRoot,
    env
  });
  if (before.status === "ok") {
    return {
      action: "none",
      probe: before,
      installPath: before.pluginRoot,
      releaseRef,
      host,
      message: before.message
    };
  }
  let sourcePluginRoot;
  let sourceVersion = options.requiredVersion;
  if (options.sourceDir) {
    sourcePluginRoot = resolve(options.sourceDir);
  } else if (env.ZOTO_SPEC_INSTALL_SOURCE_DIR) {
    sourcePluginRoot = resolve(env.ZOTO_SPEC_INSTALL_SOURCE_DIR);
  } else if (dryRun) {
    sourcePluginRoot = installPath;
  } else {
    const tmp = join(env.TMPDIR ?? "/tmp", `zoto-spec-install-${Date.now()}`);
    const archive = join(tmp, "zoto-agents.tgz");
    mkdirSync(tmp, { recursive: true });
    const url = `${OFFICIAL_SPEC_SYSTEM_INSTALL_URL}/archive/refs/tags/${releaseRef}.tar.gz`;
    await downloadFile(url, archive);
    sourcePluginRoot = await extractGithubArchive(archive, join(tmp, "extract"));
  }
  if (!dryRun) {
    const pkg = JSON.parse(readFileSync(join(sourcePluginRoot, "package.json"), "utf-8"));
    if (!pkg.version || !parseSemver(pkg.version)) {
      throw new Error("Source plugin has no semver package.json version");
    }
    sourceVersion = pkg.version;
  }
  copyPluginTree(sourcePluginRoot, installPath, dryRun);
  ensurePluginDependencies(installPath, dryRun);
  if (layout.registerClaude) registerClaudePlugin(installPath, dryRun);
  const after = probeSpecPlugin(options.requiredVersion, {
    repoRoot: options.repoRoot,
    env: { ...env, ZOTO_SPEC_PLUGIN_ROOT: installPath },
    cursorPluginsRoots: [dirname(installPath), ...probeRootsForHost(host, env)]
  });
  return {
    action: before.status === "missing" ? "installed" : "upgraded",
    probe: after,
    installPath,
    releaseRef,
    host,
    message: dryRun ? `Would install Spec System ${sourceVersion} to ${installPath} from ${releaseRef}` : `Installed Spec System ${sourceVersion} to ${installPath} from ${OFFICIAL_SPEC_SYSTEM_INSTALL_URL} @ ${releaseRef}. Reload the host before continuing.`
  };
}

// scripts/spec-plugin-install.ts
async function main() {
  const reqIdx = process.argv.indexOf("--required");
  const required = reqIdx >= 0 ? process.argv[reqIdx + 1] : "0.10.0";
  const refIdx = process.argv.indexOf("--ref");
  const releaseRef = refIdx >= 0 ? process.argv[refIdx + 1] : void 0;
  const srcIdx = process.argv.indexOf("--source-dir");
  const sourceDir = srcIdx >= 0 ? process.argv[srcIdx + 1] : void 0;
  const hostIdx = process.argv.indexOf("--host");
  const hostArg = hostIdx >= 0 ? process.argv[hostIdx + 1] : void 0;
  const host = hostArg === "cursor" || hostArg === "claude-code" || hostArg === "codex" ? hostArg : void 0;
  const dryRun = process.argv.includes("--dry-run");
  const repoIdx = process.argv.indexOf("--repo-root");
  const repoRoot = repoIdx >= 0 ? process.argv[repoIdx + 1] : void 0;
  const result = await installSpecPlugin({
    requiredVersion: required,
    releaseRef,
    sourceDir,
    host,
    dryRun,
    repoRoot
  });
  console.log(
    JSON.stringify(
      {
        action: result.action,
        host: result.host,
        installPath: result.installPath,
        releaseRef: result.releaseRef,
        message: result.message,
        probe: result.probe
      },
      null,
      2
    )
  );
  process.exit(result.probe.status === "ok" ? 0 : 1);
}
main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(2);
});
