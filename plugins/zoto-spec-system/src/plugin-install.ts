import { execFileSync } from "node:child_process";
import {
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { get as httpsGet } from "node:https";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  type AgentHost,
  claudePluginScanRoots,
  codexPluginScanRoots,
  cursorPluginScanRoots,
  detectAgentHost,
  resolveHostInstallLayout,
} from "./plugin-hosts.js";
import { probeSpecPlugin, type SpecPluginProbeResult } from "./plugin-probe.js";
import { parseSemver } from "./semver.js";

export const OFFICIAL_SPEC_SYSTEM_INSTALL_REPO = "zotoio/zoto-agents";
export const OFFICIAL_SPEC_SYSTEM_INSTALL_URL = `https://github.com/${OFFICIAL_SPEC_SYSTEM_INSTALL_REPO}`;
export const DEFAULT_SPEC_SYSTEM_RELEASE_REF = "v0.10.0";

const PLUGIN_SUBPATH = "plugins/zoto-spec-system";
const PLUGIN_NAME = "zoto-spec-system";
const PLUGIN_ID = `${PLUGIN_NAME}@local`;

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  "github.com",
  "codeload.github.com",
  "objects.githubusercontent.com",
]);

export interface InstallSpecPluginOptions {
  requiredVersion: string;
  releaseRef?: string;
  sourceDir?: string;
  host?: AgentHost;
  dryRun?: boolean;
  env?: NodeJS.ProcessEnv;
  repoRoot?: string;
}

export interface InstallSpecPluginResult {
  action: "none" | "installed" | "upgraded";
  probe: SpecPluginProbeResult;
  installPath: string | null;
  releaseRef: string;
  host: AgentHost;
  message: string;
}

type JsonReadResult =
  | { ok: true; data: Record<string, unknown>; missing: boolean }
  | { ok: false; error: string; path: string };

function readJsonFile(path: string): JsonReadResult {
  if (!existsSync(path)) {
    return { ok: true, data: {}, missing: true };
  }
  try {
    const raw = readFileSync(path, "utf-8");
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      return { ok: false, error: "JSON root must be an object", path };
    }
    return { ok: true, data, missing: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg, path };
  }
}

function registerClaudePlugin(installDir: string, dryRun: boolean): void {
  const claudePlugins = join(homedir(), ".claude", "plugins", "installed_plugins.json");
  const pluginsRead = readJsonFile(claudePlugins);
  if (!pluginsRead.ok) {
    throw new Error(
      `Refusing to install: cannot parse ${pluginsRead.path} (${pluginsRead.error}). Fix the file manually and retry.`,
    );
  }
  const data = pluginsRead.data;
  const plugins = (data.plugins ?? {}) as Record<string, unknown[]>;
  const existing = Array.isArray(plugins[PLUGIN_ID]) ? plugins[PLUGIN_ID] : [];
  const filtered = existing.filter(
    (e) =>
      !(
        e &&
        typeof e === "object" &&
        (e as Record<string, unknown>).scope === "user"
      ),
  );
  filtered.unshift({ scope: "user", installPath: installDir });
  plugins[PLUGIN_ID] = filtered;
  data.plugins = plugins;
  if (dryRun) return;
  mkdirSync(dirname(claudePlugins), { recursive: true });
  writeFileSync(claudePlugins, `${JSON.stringify(data, null, 2)}\n`, "utf-8");

  const settingsPath = join(homedir(), ".claude", "settings.json");
  const settingsRead = readJsonFile(settingsPath);
  if (!settingsRead.ok) {
    throw new Error(
      `Refusing to install: cannot parse ${settingsRead.path} (${settingsRead.error}). Fix the file manually and retry.`,
    );
  }
  const settings = settingsRead.data;
  const enabled = (settings.enabledPlugins ?? {}) as Record<string, boolean>;
  enabled[PLUGIN_ID] = true;
  settings.enabledPlugins = enabled;
  mkdirSync(dirname(settingsPath), { recursive: true });
  writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, "utf-8");
}

function assertAllowedDownloadUrl(currentUrl: string): void {
  let host: string;
  try {
    host = new URL(currentUrl).hostname.toLowerCase();
  } catch {
    throw new Error(`Invalid download URL: ${currentUrl}`);
  }
  if (!ALLOWED_DOWNLOAD_HOSTS.has(host)) {
    throw new Error(`Refusing download from untrusted host: ${host}`);
  }
}

async function downloadFile(url: string, destFile: string): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const fetch = (currentUrl: string, redirects: number) => {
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

function findPluginInExtracted(extractRoot: string): string {
  const direct = join(extractRoot, PLUGIN_SUBPATH);
  if (existsSync(direct)) return resolve(direct);
  for (const ent of readdirSync(extractRoot, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const candidate = join(extractRoot, ent.name, PLUGIN_SUBPATH);
    if (existsSync(candidate)) return resolve(candidate);
  }
  throw new Error(`Extracted archive missing ${PLUGIN_SUBPATH}`);
}

/** Reject absolute paths and `..` members before extraction (path traversal). */
export function assertTarballEntryPathsSafe(entries: string[]): void {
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

function listTarballEntries(archivePath: string): string[] {
  const listing = execFileSync("tar", ["-tzf", archivePath], {
    encoding: "utf-8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return listing.split("\n");
}

async function extractGithubArchive(archivePath: string, extractRoot: string): Promise<string> {
  assertTarballEntryPathsSafe(listTarballEntries(archivePath));
  mkdirSync(extractRoot, { recursive: true });
  const absExtract = resolve(extractRoot);
  execFileSync("tar", ["-xzf", archivePath, "-C", absExtract, "--no-same-owner"], {
    stdio: "pipe",
  });
  return findPluginInExtracted(absExtract);
}

const PLUGIN_DIRS = [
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
  "cli",
] as const;

const PLUGIN_FILES = [
  "CHANGELOG.md",
  "LICENSE",
  "README.md",
  "package.json",
  "plugin.json",
  "package-lock.json",
] as const;

function copyPluginTree(src: string, dest: string, dryRun: boolean): void {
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

function ensurePluginDependencies(installDir: string, dryRun: boolean): void {
  if (dryRun) return;
  if (existsSync(join(installDir, "cli", "spec-plugin-probe.mjs"))) return;
  if (existsSync(join(installDir, "node_modules", "tsx"))) return;
  if (!existsSync(join(installDir, "package.json"))) return;
  try {
    execFileSync("npm", ["install", "--omit=dev"], {
      cwd: installDir,
      stdio: "pipe",
      timeout: 120_000,
    });
  } catch {
    // Optional — prebuilt cli/ bundles avoid this.
  }
}

function probeRootsForHost(host: AgentHost, env: NodeJS.ProcessEnv): string[] {
  switch (host) {
    case "codex":
      return codexPluginScanRoots(env);
    case "claude-code":
      return [...cursorPluginScanRoots(), ...claudePluginScanRoots()];
    default:
      return cursorPluginScanRoots();
  }
}

export async function installSpecPlugin(
  options: InstallSpecPluginOptions,
): Promise<InstallSpecPluginResult> {
  const env = options.env ?? process.env;
  const host = options.host ?? detectAgentHost(env);
  const layout = resolveHostInstallLayout(host, env);
  const releaseRef = options.releaseRef ?? DEFAULT_SPEC_SYSTEM_RELEASE_REF;
  const dryRun = options.dryRun ?? false;
  const installPath = layout.pluginRoot;

  const before = probeSpecPlugin(options.requiredVersion, {
    repoRoot: options.repoRoot,
    env,
  });

  if (before.status === "ok") {
    return {
      action: "none",
      probe: before,
      installPath: before.pluginRoot,
      releaseRef,
      host,
      message: before.message,
    };
  }

  let sourcePluginRoot: string;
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
    const pkg = JSON.parse(readFileSync(join(sourcePluginRoot, "package.json"), "utf-8")) as {
      version?: string;
    };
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
    cursorPluginsRoots: [dirname(installPath), ...probeRootsForHost(host, env)],
  });

  return {
    action: before.status === "missing" ? "installed" : "upgraded",
    probe: after,
    installPath,
    releaseRef,
    host,
    message: dryRun
      ? `Would install Spec System ${sourceVersion} to ${installPath} from ${releaseRef}`
      : `Installed Spec System ${sourceVersion} to ${installPath} from ${OFFICIAL_SPEC_SYSTEM_INSTALL_URL} @ ${releaseRef}. Reload the host before continuing.`,
  };
}

export async function ensureSpecPlugin(
  requiredVersion: string,
  options: Omit<InstallSpecPluginOptions, "requiredVersion"> = {},
): Promise<InstallSpecPluginResult> {
  return installSpecPlugin({ ...options, requiredVersion });
}

export { readJsonFile };