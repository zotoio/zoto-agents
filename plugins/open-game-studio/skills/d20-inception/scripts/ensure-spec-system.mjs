#!/usr/bin/env node
/**
 * Ensure Zoto Spec System is present, installs or upgrades from zotoio/zoto-agents when needed.
 *
 * Usage:
 *   node skills/d20-inception/scripts/ensure-spec-system.mjs [--required 0.10.0] [--install] [--no-install] [--dry-run]
 *
 * Exit 0 when ok; non-zero when install failed. JSON on stdout. Run with --help for details.
 */

import { spawnSync } from "node:child_process";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { get as httpsGet } from "node:https";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REQUIRED_DEFAULT = "0.10.0";
const RELEASE_REF_DEFAULT = process.env.ZOTO_SPEC_INSTALL_REF ?? "v0.10.0";
const INSTALL_REPO = "zotoio/zoto-agents";
const INSTALL_URL = `https://github.com/${INSTALL_REPO}`;
const PLUGIN_SUBPATH = "plugins/zoto-spec-system";

function parseSemver(v) {
  const m = String(v).trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function semverGte(installed, required) {
  const a = parseSemver(installed);
  const b = parseSemver(required);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return true;
}

function hasMarkers(root) {
  return (
    existsSync(join(root, ".cursor-plugin", "plugin.json")) &&
    existsSync(join(root, "templates", "schema", "config.schema.json"))
  );
}

function hasInception(root) {
  return existsSync(join(root, "templates", "schema", "inception-template.schema.json"));
}

function readVersion(root) {
  try {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf-8"));
    return typeof pkg.version === "string" ? pkg.version : null;
  } catch {
    return null;
  }
}

function scanPlugins(base, depth) {
  if (depth <= 0 || !existsSync(base)) return [];
  const hits = [];
  for (const ent of readdirSync(base, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const full = join(base, ent.name);
    if (ent.name === "zoto-spec-system" && hasMarkers(full)) hits.push(full);
    hits.push(...scanPlugins(full, depth - 1));
  }
  return hits;
}

function probeRoots() {
  const home = homedir();
  return [
    process.env.ZOTO_SPEC_PLUGIN_ROOT && resolve(process.env.ZOTO_SPEC_PLUGIN_ROOT),
    join(home, ".cursor", "plugins", "local"),
    join(home, ".cursor", "plugins"),
    join(home, ".cursor", "plugins", "cache"),
    join(home, ".claude", "plugins"),
    join(process.env.CODEX_HOME ?? join(home, ".codex"), "plugins", "local"),
    join(process.env.CODEX_HOME ?? join(home, ".codex"), "plugins"),
  ].filter(Boolean);
}

function resolvePluginRoot() {
  const env = process.env.ZOTO_SPEC_PLUGIN_ROOT;
  if (env && hasMarkers(resolve(env))) return resolve(env);
  const candidates = probeRoots().flatMap((b) => scanPlugins(b, 4));
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const va = parseSemver(readVersion(a) ?? "0.0.0");
    const vb = parseSemver(readVersion(b) ?? "0.0.0");
    if (va && vb) {
      for (let i = 0; i < 3; i++) {
        if (va[i] !== vb[i]) return vb[i] - va[i];
      }
    }
    return statSync(b).mtimeMs - statSync(a).mtimeMs;
  });
  return candidates[0];
}

function probe(required) {
  const root = resolvePluginRoot();
  if (!root) {
    return { status: "missing", pluginRoot: null, installedVersion: null, requiredVersion: required };
  }
  const version = readVersion(root);
  if (!version || !semverGte(version, required) || !hasInception(root)) {
    return {
      status: !hasInception(root) ? "missing_capability" : "outdated",
      pluginRoot: root,
      installedVersion: version,
      requiredVersion: required,
    };
  }
  return {
    status: "ok",
    pluginRoot: root,
    installedVersion: version,
    requiredVersion: required,
    reloadRequired: false,
  };
}

async function downloadFile(url, dest) {
  await new Promise((resolvePromise, reject) => {
    const fetch = (u, n) => {
      httpsGet(u, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          if (!res.headers.location) reject(new Error("redirect"));
          else fetch(res.headers.location, n + 1);
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        const out = createWriteStream(dest);
        res.pipe(out);
        out.on("finish", resolvePromise);
        out.on("error", reject);
      }).on("error", reject);
    };
    fetch(url, 0);
  });
}

function findPluginInExtract(root) {
  const direct = join(root, PLUGIN_SUBPATH);
  if (existsSync(direct)) return direct;
  for (const ent of readdirSync(root, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const c = join(root, ent.name, PLUGIN_SUBPATH);
    if (existsSync(c)) return c;
  }
  return null;
}

async function extractArchive(archive, dest) {
  mkdirSync(dest, { recursive: true });
  spawnSync("tar", ["-xzf", archive, "-C", dest], { stdio: "pipe" });
  const plugin = findPluginInExtract(dest);
  if (!plugin) throw new Error(`Missing ${PLUGIN_SUBPATH} in archive`);
  return plugin;
}

function runInstallCli(pluginRoot, args, dryRun) {
  const run = join(pluginRoot, "scripts", "spec-run.mjs");
  const bundled = join(pluginRoot, "cli", "spec-plugin-install.mjs");
  const cmd = existsSync(run)
    ? [process.execPath, run, "spec-plugin-install", "--", ...args]
    : existsSync(bundled)
      ? [process.execPath, bundled, ...args]
      : null;
  if (!cmd) throw new Error("Install CLI not found in downloaded Spec System plugin");
  if (dryRun) return { status: 0, stdout: '{"action":"dry-run"}' };
  return spawnSync(cmd[0], cmd.slice(1), {
    encoding: "utf-8",
    env: { ...process.env, ZOTO_SPEC_PLUGIN_ROOT: pluginRoot },
  });
}

async function install(required, dryRun) {
  const sourceDir = process.env.ZOTO_SPEC_INSTALL_SOURCE_DIR;
  let stagingRoot = sourceDir ? resolve(sourceDir) : null;

  if (!stagingRoot) {
    const url = `${INSTALL_URL}/archive/refs/tags/${RELEASE_REF_DEFAULT}.tar.gz`;
    if (dryRun) return { action: "dry-run", url };
    const tmp = join(process.env.TMPDIR ?? "/tmp", `d20-spec-install-${Date.now()}`);
    const archive = join(tmp, "zoto-agents.tgz");
    mkdirSync(tmp, { recursive: true });
    await downloadFile(url, archive);
    stagingRoot = await extractArchive(archive, join(tmp, "extract"));
  }

  const args = [
    "--required",
    required,
    "--ref",
    RELEASE_REF_DEFAULT,
    "--source-dir",
    stagingRoot,
    ...(dryRun ? ["--dry-run"] : []),
  ];

  const res = runInstallCli(stagingRoot, args, dryRun);
  if (res.status !== 0) {
    throw new Error(res.stderr || res.stdout || "spec-plugin-install failed");
  }
  return JSON.parse(res.stdout || "{}");
}

const USAGE = `Usage: node ensure-spec-system.mjs [--required <semver>] [--install] [--no-install] [--dry-run]

Ensure Zoto Spec System is present; install or upgrade it from ${INSTALL_URL} when missing or outdated.
JSON result on stdout.

Options:
  --required <semver>  Minimum version (default ${REQUIRED_DEFAULT})
  --install            Install or upgrade when needed (default)
  --no-install         Probe only
  --dry-run            Do not download or install
  -h, --help           Show this help

Environment:
  ZOTO_SPEC_PLUGIN_ROOT         Installed Spec System plugin to probe first
  ZOTO_SPEC_INSTALL_SOURCE_DIR  Install from a local plugin checkout instead of downloading
  ZOTO_SPEC_INSTALL_REF         Release tag to install (default v${REQUIRED_DEFAULT})

Exit codes: 0 ready, 1 not ready, 2 bad usage or error.`;

function checkArgs(args) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--required") {
      if (!parseSemver(args[++i] ?? "")) return "--required needs a semver value";
    } else if (!["--install", "--no-install", "--dry-run"].includes(args[i])) {
      return `Unknown option: ${args[i]}`;
    }
  }
  return null;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE);
    return;
  }
  const usageError = checkArgs(args);
  if (usageError) {
    console.error(`${usageError}\n\n${USAGE}`);
    process.exit(2);
  }
  const reqIdx = process.argv.indexOf("--required");
  const required = reqIdx >= 0 ? process.argv[reqIdx + 1] : REQUIRED_DEFAULT;
  const doInstall = !process.argv.includes("--no-install");
  const dryRun = process.argv.includes("--dry-run");

  let state = probe(required);
  let installResult = null;

  if (state.status !== "ok" && doInstall) {
    installResult = await install(required, dryRun);
    if (!dryRun) state = probe(required);
  }

  const payload = {
    ...state,
    installSource: INSTALL_URL,
    releaseRef: RELEASE_REF_DEFAULT,
    installResult,
    reloadRequired: state.status !== "ok" || Boolean(installResult?.probe?.reloadRequired),
    message:
      state.status === "ok"
        ? `Spec System ${state.installedVersion} ready at ${state.pluginRoot}.`
        : `Spec System ${state.status}; install from ${INSTALL_URL} @ ${RELEASE_REF_DEFAULT}.`,
  };

  console.log(JSON.stringify(payload, null, 2));
  process.exit(state.status === "ok" ? 0 : 1);
}

main().catch((err) => {
  console.error(JSON.stringify({ status: "error", message: String(err) }));
  process.exit(2);
});