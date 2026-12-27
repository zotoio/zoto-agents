#!/usr/bin/env node
/**
 * Lightweight secret scan for release gates. Uses gitleaks when installed;
 * otherwise applies conservative heuristics (no network).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const SKIP_DIRS = new Set([".git", "node_modules", "dist", "artifacts", "coverage", "__pycache__"]);
const TEXT_EXT = /\.(md|mdc|json|mjs|js|cjs|ts|tsx|py|yml|yaml|toml|sh|svg|html|css)$/i;

const HEURISTICS = [
  { name: "aws-access-key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "github-pat", re: /\bghp_[A-Za-z0-9]{20,}\b/ },
  { name: "github-oauth", re: /\bgho_[A-Za-z0-9]{20,}\b/ },
  { name: "openai-sk", re: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { name: "private-key-block", re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

function die(msg, code = 1) {
  console.error(`scan-secrets: ${msg}`);
  process.exit(code);
}

function hasGitleaks() {
  const r = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
  return r.status === 0;
}

function runGitleaks() {
  const r = spawnSync("gitleaks", ["detect", "--source", ROOT, "--no-banner", "--redact"], {
    encoding: "utf8",
  });
  if (r.status === 0) {
    console.log("scan-secrets: gitleaks — 0 leaks");
    return;
  }
  const out = `${r.stdout || ""}\n${r.stderr || ""}`.trim();
  die(`gitleaks reported issues:\n${out}`, r.status || 2);
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const abs = join(dir, name);
    let st;
    try {
      st = statSync(abs);
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(abs, out);
    else if (st.isFile() && (TEXT_EXT.test(name) || name === "LICENSE")) out.push(abs);
  }
  return out;
}

function heuristicScan() {
  const hits = [];
  for (const file of walk(ROOT)) {
    const rel = relative(ROOT, file);
    if (rel.startsWith("scripts/test") || rel.includes("fixtures")) continue;
    const text = readFileSync(file, "utf8");
    for (const { name, re } of HEURISTICS) {
      if (re.test(text)) hits.push({ rel, rule: name });
    }
  }
  if (hits.length) {
    for (const h of hits.slice(0, 20)) console.error(`  ${h.rule}: ${h.rel}`);
    die(`heuristic scan found ${hits.length} possible secret(s); install gitleaks for full coverage`);
  }
  console.log("scan-secrets: heuristic scan — 0 matches (install gitleaks for stronger coverage)");
}

function main() {
  if (hasGitleaks()) runGitleaks();
  else heuristicScan();
}

main();