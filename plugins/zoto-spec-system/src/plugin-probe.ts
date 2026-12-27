import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  claudePluginScanRoots,
  codexPluginScanRoots,
  cursorPluginScanRoots,
} from "./plugin-hosts.js";
import { compareSemver, parseSemver, semverGte } from "./semver.js";

export const INCEPTION_TEMPLATE_CAPABILITY = "inception-templates";
export const DEFAULT_MIN_SPEC_VERSION_FOR_INCEPTION = "0.9.0";

export type SpecPluginStatus =
  | "ok"
  | "missing"
  | "outdated"
  | "missing_capability";

export interface SpecPluginProbeResult {
  status: SpecPluginStatus;
  pluginRoot: string | null;
  installedVersion: string | null;
  requiredVersion: string;
  capabilities: string[];
  installSource: string;
  reloadRequired: boolean;
  message: string;
}

export interface ResolveSpecPluginOptions {
  repoRoot?: string;
  env?: NodeJS.ProcessEnv;
  cursorPluginsRoots?: string[];
}

function hasSpecPluginMarkers(root: string): boolean {
  return (
    existsSync(join(root, ".cursor-plugin", "plugin.json")) &&
    existsSync(join(root, "templates", "schema", "config.schema.json"))
  );
}

function hasInceptionTemplateSupport(root: string): boolean {
  return existsSync(join(root, "templates", "schema", "inception-template.schema.json"));
}

function readPackageVersion(pluginRoot: string): string | null {
  const pkgPath = join(pluginRoot, "package.json");
  if (!existsSync(pkgPath)) return null;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf-8")) as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : null;
  } catch {
    return null;
  }
}

function scanForPluginName(dir: string, depth: number): string[] {
  if (depth <= 0 || !existsSync(dir)) return [];
  const hits: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const full = join(dir, entry.name);
    if (entry.name === "zoto-spec-system" && hasSpecPluginMarkers(full)) {
      hits.push(full);
    }
    hits.push(...scanForPluginName(full, depth - 1));
  }
  return hits;
}

function pickBestCandidate(candidates: string[]): string | null {
  if (candidates.length === 0) return null;
  type Scored = { path: string; semver: [number, number, number] | null; mtime: number };
  const scored: Scored[] = candidates.map((path) => ({
    path,
    semver: (() => {
      const ver = readPackageVersion(path);
      return ver ? parseSemver(ver) : null;
    })(),
    mtime: statSync(path).mtimeMs,
  }));
  const withSemver = scored.filter((s) => s.semver !== null);
  const pool = withSemver.length > 0 ? withSemver : scored;
  pool.sort((a, b) => {
    if (a.semver && b.semver) {
      const cmp = compareSemver(
        `${a.semver[0]}.${a.semver[1]}.${a.semver[2]}`,
        `${b.semver[0]}.${b.semver[1]}.${b.semver[2]}`,
      );
      if (cmp !== 0) return cmp > 0 ? -1 : 1;
    }
    return b.mtime - a.mtime;
  });
  return pool[0]?.path ?? null;
}

export function resolveSpecPluginRoot(
  options: ResolveSpecPluginOptions = {},
): string | null {
  const env = options.env ?? process.env;
  const repoRoot = options.repoRoot ? resolve(options.repoRoot) : process.cwd();

  const monorepo = join(repoRoot, "plugins", "zoto-spec-system");
  if (hasSpecPluginMarkers(monorepo)) return monorepo;

  const envRoot = env.ZOTO_SPEC_PLUGIN_ROOT;
  if (envRoot) {
    const abs = resolve(repoRoot, envRoot);
    if (hasSpecPluginMarkers(abs)) return abs;
  }

  const roots =
    options.cursorPluginsRoots ??
  [
    ...cursorPluginScanRoots(),
    ...claudePluginScanRoots(),
    ...codexPluginScanRoots(env),
  ];

  const candidates: string[] = [];
  for (const base of roots) {
    candidates.push(...scanForPluginName(base, 4));
  }
  return pickBestCandidate(candidates);
}

export function readSpecPluginCapabilities(pluginRoot: string): string[] {
  const marker = join(pluginRoot, "templates", "capabilities.json");
  if (!existsSync(marker)) {
    return hasSpecPluginMarkers(pluginRoot) ? [INCEPTION_TEMPLATE_CAPABILITY] : [];
  }
  try {
    const json = JSON.parse(readFileSync(marker, "utf-8")) as { capabilities?: unknown };
    if (!Array.isArray(json.capabilities)) {
    return hasInceptionTemplateSupport(pluginRoot) ? [INCEPTION_TEMPLATE_CAPABILITY] : [];
  }
    return json.capabilities.filter((c): c is string => typeof c === "string");
  } catch {
    return hasInceptionTemplateSupport(pluginRoot) ? [INCEPTION_TEMPLATE_CAPABILITY] : [];
  }
}

export function probeSpecPlugin(
  requiredVersion = DEFAULT_MIN_SPEC_VERSION_FOR_INCEPTION,
  options: ResolveSpecPluginOptions = {},
): SpecPluginProbeResult {
  const installSource =
    "https://github.com/zotoio/zoto-agents (marketplace plugin `zoto-spec-system`, or copy `plugins/zoto-spec-system/` from tag v" +
    requiredVersion +
    "+)";

  const pluginRoot = resolveSpecPluginRoot(options);
  if (!pluginRoot) {
    return {
      status: "missing",
      pluginRoot: null,
      installedVersion: null,
      requiredVersion,
      capabilities: [],
      installSource,
      reloadRequired: true,
      message:
        "Zoto Spec System is not installed. Install from zotoio/zoto-agents (cursor plugin install zoto-spec-system) then reload the host.",
    };
  }

  const installedVersion = readPackageVersion(pluginRoot);
  if (!installedVersion || !semverGte(installedVersion, requiredVersion)) {
    return {
      status: "outdated",
      pluginRoot,
      installedVersion,
      requiredVersion,
      capabilities: readSpecPluginCapabilities(pluginRoot),
      installSource,
      reloadRequired: true,
      message:
        installedVersion == null
          ? `Spec System at ${pluginRoot} has no readable package.json version; need >= ${requiredVersion} for inception templates.`
          : `Spec System ${installedVersion} is older than required ${requiredVersion} for inception templates.`,
    };
  }

  const capabilities = readSpecPluginCapabilities(pluginRoot);
  if (!hasInceptionTemplateSupport(pluginRoot) || !capabilities.includes(INCEPTION_TEMPLATE_CAPABILITY)) {
    return {
      status: "missing_capability",
      pluginRoot,
      installedVersion,
      requiredVersion,
      capabilities,
      installSource,
      reloadRequired: true,
      message:
        "Installed Spec System lacks inception template support (missing templates/schema/inception-template.schema.json). Upgrade from zotoio/zoto-agents.",
    };
  }

  return {
    status: "ok",
    pluginRoot,
    installedVersion,
    requiredVersion,
    capabilities,
    installSource,
    reloadRequired: false,
    message: `Spec System ${installedVersion} at ${pluginRoot} supports inception templates.`,
  };
}