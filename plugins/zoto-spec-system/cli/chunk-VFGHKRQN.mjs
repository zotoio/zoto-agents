import { createRequire as __specCreateRequire } from "module"; const require = __specCreateRequire(import.meta.url);

// src/plugin-probe.ts
import { existsSync as existsSync2, readdirSync, readFileSync, statSync } from "fs";
import { join as join2, resolve } from "path";

// src/plugin-hosts.ts
import { existsSync } from "fs";
import { homedir } from "os";
import { join } from "path";
function parseAgentHostOverride(raw) {
  if (!raw) return void 0;
  const v = raw.trim().toLowerCase();
  if (v === "cursor" || v === "claude-code" || v === "codex") return v;
  return void 0;
}
function detectAgentHost(env = process.env) {
  const override = parseAgentHostOverride(env.ZOTO_AGENT_HOST);
  if (override) return override;
  if (env.CURSOR_AGENT === "1" || env.CURSOR_TRACE_ID || env.CURSOR_CLOUD_AGENT || env.CURSOR_SESSION_ID) {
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
function resolveHostInstallLayout(host, env = process.env) {
  const home = homedir();
  const pluginName = "zoto-spec-system";
  switch (host) {
    case "claude-code":
      return {
        host,
        pluginRoot: join(home, ".cursor", "plugins", "local", pluginName),
        reloadRequired: true,
        registerClaude: true
      };
    case "codex": {
      const codexHome = env.CODEX_HOME ?? join(home, ".codex");
      return {
        host,
        pluginRoot: join(codexHome, "plugins", "local", pluginName),
        reloadRequired: true,
        registerClaude: false
      };
    }
    case "cursor":
    default:
      return {
        host: host === "unknown" ? "cursor" : host,
        pluginRoot: join(home, ".cursor", "plugins", "local", pluginName),
        reloadRequired: true,
        registerClaude: env.CLAUDE_CODE === "1" || env.CLAUDE_CODE_CLI === "1" || existsSync(join(home, ".claude", "plugins", "installed_plugins.json"))
      };
  }
}
function cursorPluginScanRoots() {
  const home = homedir();
  return [
    join(home, ".cursor", "plugins", "local"),
    join(home, ".cursor", "plugins"),
    join(home, ".cursor", "plugins", "cache")
  ];
}
function claudePluginScanRoots() {
  return [join(homedir(), ".claude", "plugins")];
}
function codexPluginScanRoots(env = process.env) {
  const codexHome = env.CODEX_HOME ?? join(homedir(), ".codex");
  return [join(codexHome, "plugins", "local"), join(codexHome, "plugins")];
}

// src/semver.ts
function parseSemver(version) {
  const m = version.trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}
function semverGte(installed, required) {
  return compareSemver(installed, required) >= 0;
}

// src/plugin-probe.ts
var INCEPTION_TEMPLATE_CAPABILITY = "inception-templates";
var DEFAULT_MIN_SPEC_VERSION_FOR_INCEPTION = "0.9.0";
function hasSpecPluginMarkers(root) {
  return existsSync2(join2(root, ".cursor-plugin", "plugin.json")) && existsSync2(join2(root, "templates", "schema", "config.schema.json"));
}
function hasInceptionTemplateSupport(root) {
  return existsSync2(join2(root, "templates", "schema", "inception-template.schema.json"));
}
function readPackageVersion(pluginRoot) {
  const pkgPath = join2(pluginRoot, "package.json");
  if (!existsSync2(pkgPath)) return null;
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
    return typeof pkg.version === "string" ? pkg.version : null;
  } catch {
    return null;
  }
}
function scanForPluginName(dir, depth) {
  if (depth <= 0 || !existsSync2(dir)) return [];
  const hits = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const full = join2(dir, entry.name);
    if (entry.name === "zoto-spec-system" && hasSpecPluginMarkers(full)) {
      hits.push(full);
    }
    hits.push(...scanForPluginName(full, depth - 1));
  }
  return hits;
}
function pickBestCandidate(candidates) {
  if (candidates.length === 0) return null;
  const scored = candidates.map((path) => ({
    path,
    semver: (() => {
      const ver = readPackageVersion(path);
      return ver ? parseSemver(ver) : null;
    })(),
    mtime: statSync(path).mtimeMs
  }));
  const withSemver = scored.filter((s) => s.semver !== null);
  const pool = withSemver.length > 0 ? withSemver : scored;
  pool.sort((a, b) => {
    if (a.semver && b.semver) {
      const cmp = compareSemver(
        `${a.semver[0]}.${a.semver[1]}.${a.semver[2]}`,
        `${b.semver[0]}.${b.semver[1]}.${b.semver[2]}`
      );
      if (cmp !== 0) return cmp > 0 ? -1 : 1;
    }
    return b.mtime - a.mtime;
  });
  return pool[0]?.path ?? null;
}
function resolveSpecPluginRoot(options = {}) {
  const env = options.env ?? process.env;
  const repoRoot = options.repoRoot ? resolve(options.repoRoot) : process.cwd();
  const monorepo = join2(repoRoot, "plugins", "zoto-spec-system");
  if (hasSpecPluginMarkers(monorepo)) return monorepo;
  const envRoot = env.ZOTO_SPEC_PLUGIN_ROOT;
  if (envRoot) {
    const abs = resolve(repoRoot, envRoot);
    if (hasSpecPluginMarkers(abs)) return abs;
  }
  const roots = options.cursorPluginsRoots ?? [
    ...cursorPluginScanRoots(),
    ...claudePluginScanRoots(),
    ...codexPluginScanRoots(env)
  ];
  const candidates = [];
  for (const base of roots) {
    candidates.push(...scanForPluginName(base, 4));
  }
  return pickBestCandidate(candidates);
}
function readSpecPluginCapabilities(pluginRoot) {
  const marker = join2(pluginRoot, "templates", "capabilities.json");
  if (!existsSync2(marker)) {
    return hasSpecPluginMarkers(pluginRoot) ? [INCEPTION_TEMPLATE_CAPABILITY] : [];
  }
  try {
    const json = JSON.parse(readFileSync(marker, "utf-8"));
    if (!Array.isArray(json.capabilities)) {
      return hasInceptionTemplateSupport(pluginRoot) ? [INCEPTION_TEMPLATE_CAPABILITY] : [];
    }
    return json.capabilities.filter((c) => typeof c === "string");
  } catch {
    return hasInceptionTemplateSupport(pluginRoot) ? [INCEPTION_TEMPLATE_CAPABILITY] : [];
  }
}
function probeSpecPlugin(requiredVersion = DEFAULT_MIN_SPEC_VERSION_FOR_INCEPTION, options = {}) {
  const installSource = "https://github.com/zotoio/zoto-agents (marketplace plugin `zoto-spec-system`, or copy `plugins/zoto-spec-system/` from tag v" + requiredVersion + "+)";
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
      message: "Zoto Spec System is not installed. Install from zotoio/zoto-agents (cursor plugin install zoto-spec-system) then reload the host."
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
      message: installedVersion == null ? `Spec System at ${pluginRoot} has no readable package.json version; need >= ${requiredVersion} for inception templates.` : `Spec System ${installedVersion} is older than required ${requiredVersion} for inception templates.`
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
      message: "Installed Spec System lacks inception template support (missing templates/schema/inception-template.schema.json). Upgrade from zotoio/zoto-agents."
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
    message: `Spec System ${installedVersion} at ${pluginRoot} supports inception templates.`
  };
}

export {
  detectAgentHost,
  resolveHostInstallLayout,
  cursorPluginScanRoots,
  claudePluginScanRoots,
  codexPluginScanRoots,
  parseSemver,
  probeSpecPlugin
};
