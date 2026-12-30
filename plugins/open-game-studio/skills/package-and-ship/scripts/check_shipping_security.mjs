#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const HELP = `Usage: node check_shipping_security.mjs <project-dir> [--json] [--allow-live-reload]

Fail-closed static checks before packaging or releasing a game. Checks whose files are missing are SKIP.

Checks:
  tauri-csp          src-tauri/tauri*.conf.json sets an explicit CSP that is not null
  tauri-version      @tauri-apps/cli and the tauri crate are >= 2.11.1 (CVE-2026-42184)
  capacitor-version  @capacitor/android and @capacitor/ios are >= 8.5.1 (CVE-2026-103922)
  capacitor-url      capacitor.config.(ts|js|json), including synced copies, has no server.url
  env-names          no VITE_ variable in .env* is named like a KEY, SECRET, TOKEN or PASSWORD
  vite-base          vite.config.* sets base to "./"

Options:
  --json                Print a JSON report
  --allow-live-reload   Skip capacitor-url for local live reload. Never use it for a release build.
  -h, --help            Show this help

Env vars: none. Values from .env files are never printed.
Exit codes: 0 no FAIL, 1 at least one FAIL, 2 bad usage or nothing could be checked.`;

const TAURI_FLOOR = [2, 11, 1];
const CAPACITOR_FLOOR = [8, 5, 1];

const results = [];
const report = (id, status, detail) => results.push({ id, status, detail });

function usageError(message) {
  console.error(`check_shipping_security.mjs: ${message}\nRun with --help for usage.`);
  process.exit(2);
}

function parseArgs(argv) {
  const args = { dir: null, json: false, allowLiveReload: false };
  for (const arg of argv) {
    if (arg === "-h" || arg === "--help") {
      console.log(HELP);
      process.exit(0);
    } else if (arg === "--json") args.json = true;
    else if (arg === "--allow-live-reload") args.allowLiveReload = true;
    else if (arg.startsWith("-")) usageError(`unknown option ${arg}`);
    else if (args.dir === null) args.dir = arg;
    else usageError("only one project directory is allowed");
  }
  if (args.dir === null) usageError("missing <project-dir>");
  if (!existsSync(args.dir) || !statSync(args.dir).isDirectory()) usageError(`not a directory: ${args.dir}`);
  return args;
}

const read = (file) => readFileSync(file, "utf8").replace(/^\uFEFF/, "");

/** Lowest version a range allows, or null when the text is not a plain version range. */
function rangeFloor(spec) {
  const floors = String(spec)
    .split("||")
    .map((alternative) => {
      const text = alternative.trim();
      if (!/^[\s\dvxX*.,^~<>=+A-Za-z-]+$/.test(text) || !/^[\^~<>=v\s]*\d/.test(text)) return null;
      if (text.startsWith("<")) return { parts: [0, 0, 0], prerelease: false };
      const found = /(\d+)(?:\.(\d+))?(?:\.(\d+))?(-[0-9A-Za-z.]+)?/.exec(text);
      return { parts: [1, 2, 3].map((i) => Number(found[i] ?? 0)), prerelease: Boolean(found[4]) };
    });
  if (floors.some((f) => f === null)) return null;
  return floors.sort((a, b) => compare(a.parts, b.parts) || Number(b.prerelease) - Number(a.prerelease))[0];
}

const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

function meets(spec, floor) {
  const low = rangeFloor(spec);
  if (!low) return false;
  const order = compare(low.parts, floor);
  return order > 0 || (order === 0 && !low.prerelease);
}

function packageDependencies(root) {
  const file = path.join(root, "package.json");
  if (!existsSync(file)) return { deps: null };
  try {
    const pkg = JSON.parse(read(file));
    return { deps: ["dependencies", "devDependencies", "optionalDependencies"].flatMap((k) => Object.entries(pkg[k] ?? {})) };
  } catch {
    return { deps: null, error: "package.json is not valid JSON" };
  }
}

function checkVersions(id, found, floor) {
  if (found.length === 0) return report(id, "SKIP", "no matching dependency found");
  const bad = found.filter((f) => !meets(f.spec, floor));
  const list = (items) => items.map((f) => `${f.name}@${f.spec} (${f.source})`).join(", ");
  if (bad.length) report(id, "FAIL", `${list(bad)} does not guarantee >= ${floor.join(".")}`);
  else report(id, "PASS", list(found));
}

function cargoTauri(root) {
  const manifest = path.join(root, "src-tauri", "Cargo.toml");
  if (!existsSync(manifest)) return [];
  let section = "";
  let declared = null;
  for (const raw of read(manifest).split("\n")) {
    const line = raw.replace(/(^|\s)#.*$/, "").trim();
    const header = /^\[+([^\]]+)\]+$/.exec(line);
    if (header) {
      section = header[1].trim();
      if (/(^|\.)dependencies\.tauri$/.test(section)) declared ??= "unspecified";
    } else if (/(^|\.)dependencies\.tauri$/.test(section)) {
      const version = /^version\s*=\s*["']([^"']+)["']/.exec(line);
      if (version) declared = version[1];
    } else if (/(^|\.)dependencies$/.test(section)) {
      const entry = /^tauri(\.[\w-]+)?\s*=\s*(.+)$/.exec(line);
      if (!entry) continue;
      const version = entry[1] === ".version" || !entry[1] ? /^["']([^"']+)["']|\bversion\s*=\s*["']([^"']+)["']/.exec(entry[2]) : null;
      declared = version ? (version[1] ?? version[2]) : (declared ?? "unspecified");
    }
  }
  if (declared === null) return [];

  // The lockfile records what is really built, so it outranks a loose range such as "2".
  for (const lock of [path.join(root, "src-tauri", "Cargo.lock"), path.join(root, "Cargo.lock")]) {
    if (!existsSync(lock)) continue;
    const locked = [...read(lock).matchAll(/name = "tauri"\r?\nversion = "([^"]+)"/g)].map((m) => m[1]);
    if (locked.length) return locked.map((spec) => ({ name: "tauri", spec, source: path.relative(root, lock) }));
  }
  return [{ name: "tauri", spec: declared, source: "src-tauri/Cargo.toml" }];
}

function checkTauriCsp(root) {
  const dir = path.join(root, "src-tauri");
  if (!existsSync(dir)) return report("tauri-csp", "SKIP", "no src-tauri directory");
  const names = readdirSync(dir);
  const unreadable = names.filter((n) => /^(tauri.*\.conf\.json5|Tauri.*\.toml)$/.test(n));
  if (unreadable.length) return report("tauri-csp", "FAIL", `cannot verify ${unreadable.join(", ")}; use tauri.conf.json`);
  if (!names.includes("tauri.conf.json")) return report("tauri-csp", "SKIP", "no src-tauri/tauri.conf.json");

  const problems = [];
  for (const name of names.filter((n) => /^tauri(\.[\w-]+)?\.conf\.json$/.test(n))) {
    let conf;
    try {
      conf = JSON.parse(read(path.join(dir, name)));
    } catch {
      problems.push(`${name} is not valid JSON`);
      continue;
    }
    const security = conf?.app?.security ?? conf?.tauri?.security;
    const base = name === "tauri.conf.json";
    // Platform files are merged over the base file, so they only matter when they set csp.
    if (!base && !(security && "csp" in security)) continue;
    const csp = security?.csp;
    const explicit = (typeof csp === "string" && csp.trim() !== "") || (csp !== null && typeof csp === "object" && Object.keys(csp).length > 0);
    if (!explicit) problems.push(`${name}: app.security.csp is ${csp === null ? "null" : "missing or empty"}`);
  }
  if (problems.length) report("tauri-csp", "FAIL", problems.join("; "));
  else report("tauri-csp", "PASS", "explicit CSP set");
}

/** Removes comments while leaving string contents (such as https://) intact. */
function stripComments(source) {
  return source.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_, string) => string ?? " ");
}

function objectAt(source, open) {
  let depth = 0;
  const token = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|[{}]/g;
  token.lastIndex = open;
  for (let m = token.exec(source); m; m = token.exec(source)) {
    if (m[0] === "{") depth++;
    else if (m[0] === "}" && --depth === 0) return source.slice(open, m.index + 1);
  }
  return source.slice(open);
}

/** Why a script config cannot be cleared of server.url, or null when it can. */
function scriptServerProblem(source) {
  const code = stripComments(source);
  if (/\bserver(\?)?\.url\s*=[^=]|\bserver\[\s*["']url["']\s*\]\s*=[^=]/.test(code)) return "assigns server.url";
  if (/[{,]\s*server\s*[,}]/.test(code)) return "server is a variable, so server.url cannot be verified";
  for (const m of code.matchAll(/(?:\bserver["']?\s*:|\.server\s*=)\s*/g)) {
    const at = m.index + m[0].length;
    if (code[at] !== "{") return "server is not an object literal, so server.url cannot be verified";
    const block = objectAt(code, at);
    if (/(\burl["']?\s*:)|[{,]\s*url\s*[,}]/.test(block)) return "sets server.url";
    if (block.includes("...")) return "server spreads another object, so server.url cannot be verified";
  }
  return null;
}

function checkCapacitorUrl(root, allowLiveReload) {
  const files = [
    "capacitor.config.ts",
    "capacitor.config.js",
    "capacitor.config.json",
    "android/app/src/main/assets/capacitor.config.json",
    "ios/App/App/capacitor.config.json",
  ].filter((f) => existsSync(path.join(root, f)));
  if (files.length === 0) return report("capacitor-url", "SKIP", "no capacitor.config file");
  if (allowLiveReload) return report("capacitor-url", "SKIP", "waived by --allow-live-reload; never release this build");

  const problems = [];
  for (const file of files) {
    const text = read(path.join(root, file));
    if (file.endsWith(".json")) {
      try {
        if (JSON.parse(text)?.server?.url !== undefined) problems.push(`${file} sets server.url`);
      } catch {
        problems.push(`${file} is not valid JSON`);
      }
    } else {
      const problem = scriptServerProblem(text);
      if (problem) problems.push(`${file} ${problem}`);
    }
  }
  if (problems.length) report("capacitor-url", "FAIL", problems.join("; "));
  else report("capacitor-url", "PASS", files.join(", "));
}

function checkEnvNames(root) {
  const files = readdirSync(root).filter((n) => /^\.env(\..+)?$/.test(n) && statSync(path.join(root, n)).isFile());
  if (files.length === 0) return report("env-names", "SKIP", "no .env files");
  const bad = [];
  for (const file of files) {
    for (const [, name] of read(path.join(root, file)).matchAll(/^\s*(?:export\s+)?(VITE_[\w.-]*)\s*[=:]/gm)) {
      if (/KEY|SECRET|TOKEN|PASSWORD/i.test(name)) bad.push(`${name} in ${file}`);
    }
  }
  if (bad.length) report("env-names", "FAIL", `client-exposed secret names: ${bad.join(", ")}`);
  else report("env-names", "PASS", files.join(", "));
}

function checkViteBase(root) {
  const files = readdirSync(root).filter((n) => /^vite\.config\.(js|mjs|cjs|ts|mts|cts)$/.test(n));
  if (files.length === 0) return report("vite-base", "SKIP", "no vite.config file");
  const bad = files.filter((f) => !/\bbase\s*:\s*(["'`])\.\/\1/.test(stripComments(read(path.join(root, f)))));
  if (bad.length) report("vite-base", "FAIL", `${bad.join(", ")} does not set base: "./"`);
  else report("vite-base", "PASS", files.join(", "));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = path.resolve(args.dir);
  const { deps, error } = packageDependencies(root);
  const fromPackage = (names) => (deps ?? []).filter(([name]) => names.includes(name)).map(([name, spec]) => ({ name, spec, source: "package.json" }));

  checkTauriCsp(root);
  const tauri = [...fromPackage(["@tauri-apps/cli"]), ...cargoTauri(root)];
  if (error) {
    report("tauri-version", "FAIL", error);
    report("capacitor-version", "FAIL", error);
  } else {
    checkVersions("tauri-version", tauri, TAURI_FLOOR);
    checkVersions("capacitor-version", fromPackage(["@capacitor/android", "@capacitor/ios"]), CAPACITOR_FLOOR);
  }
  checkCapacitorUrl(root, args.allowLiveReload);
  checkEnvNames(root);
  checkViteBase(root);

  const pass = results.every((r) => r.status !== "FAIL");
  const nothingChecked = results.every((r) => r.status === "SKIP");
  if (args.json) console.log(JSON.stringify({ projectDir: root, pass: pass && !nothingChecked, results }, null, 2));
  else {
    for (const r of results) console.log(`${r.status}  ${r.id}  ${r.detail}`);
    if (nothingChecked) console.log("Nothing was checked. Is this the game project directory? Treat this as not verified.");
  }
  if (!pass) process.exit(1);
  process.exit(nothingChecked ? 2 : 0);
}

try {
  main();
} catch (err) {
  console.error(`check_shipping_security.mjs: could not complete the checks: ${err.message}`);
  process.exit(1);
}
