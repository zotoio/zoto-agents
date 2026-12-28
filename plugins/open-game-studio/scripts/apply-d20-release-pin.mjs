#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const pluginDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(pluginDir, "../..");
const pinPath = join(pluginDir, "d20-release-pin.json");

function loadPin() {
  return JSON.parse(readFileSync(pinPath, "utf8"));
}

function applyClaude(pin) {
  const file = join(repoRoot, ".claude-plugin/marketplace.json");
  const doc = JSON.parse(readFileSync(file, "utf8"));
  const entry = doc.plugins.find((p) => p.name === "open-game-studio");
  if (!entry) throw new Error("open-game-studio missing from .claude-plugin/marketplace.json");
  entry.source = { ...pin.claude };
  writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
}

function applyCodex(pin) {
  const file = join(repoRoot, ".agents/plugins/marketplace.json");
  const doc = JSON.parse(readFileSync(file, "utf8"));
  const entry = doc.plugins.find((p) => p.name === "open-game-studio");
  if (!entry) throw new Error("open-game-studio missing from .agents/plugins/marketplace.json");
  entry.source = {
    source: pin.codex.source,
    url: pin.codex.url,
    ref: pin.codex.ref,
    sha: pin.codex.sha,
  };
  writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
}

function parseRefArg(argv) {
  const idx = argv.indexOf("--ref");
  if (idx >= 0 && argv[idx + 1]) return argv[idx + 1];
  return null;
}

function syncPinFromUpstream(overrideRef) {
  const upstream = join(pluginDir, "upstream.json");
  const pin = loadPin();
  if (existsSync(upstream)) {
    const rec = JSON.parse(readFileSync(upstream, "utf8"));
    if (rec.commit) {
      pin.commit = rec.commit;
      pin.claude.sha = rec.commit;
      pin.codex.sha = rec.commit;
    }
  }
  if (overrideRef) {
    pin.claude.ref = overrideRef;
    pin.codex.ref = overrideRef;
  }
  writeFileSync(pinPath, `${JSON.stringify(pin, null, 2)}\n`);
  return pin;
}

const pin = syncPinFromUpstream(parseRefArg(process.argv.slice(2)));
applyClaude(pin);
applyCodex(pin);
console.log(`apply-d20-release-pin: ${pin.repo} @ ${pin.commit} (ref=${pin.claude.ref}, tag=${pin.tag})`);
