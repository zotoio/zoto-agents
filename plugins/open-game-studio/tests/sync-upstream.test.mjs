import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const pluginDir = dirname(dirname(fileURLToPath(import.meta.url)));
const syncScript = join(pluginDir, "scripts/sync-upstream.mjs");
const map = JSON.parse(readFileSync(join(pluginDir, "scripts/upstream-map.json"), "utf8"));

function runSync(args) {
  return spawnSync(process.execPath, [syncScript, ...args], {
    encoding: "utf8",
    cwd: pluginDir,
  });
}

test("upstream.json records the pinned D20 commit", () => {
  const record = JSON.parse(readFileSync(join(pluginDir, "upstream.json"), "utf8"));
  assert.equal(record.repo, "zotoio/D20");
  assert.match(record.commit, /^[0-9a-f]{40}$/);
  assert.equal(record.commit, map.defaultRef);
});

test("synced skills and security-guard are present", () => {
  assert.ok(existsSync(join(pluginDir, "skills/game-director/SKILL.md")));
  assert.ok(existsSync(join(pluginDir, "hooks/security-guard.mjs")));
  assert.ok(existsSync(join(pluginDir, "hooks.json")));
  assert.ok(existsSync(join(pluginDir, "SECURITY-REVIEW.md")));
  assert.ok(existsSync(join(pluginDir, "THIRD_PARTY_NOTICES.md")));
});

test("marketplace-owned sync tooling survives under scripts/", () => {
  assert.ok(existsSync(join(pluginDir, "scripts/sync-upstream.mjs")));
  assert.ok(existsSync(join(pluginDir, "scripts/upstream-map.json")));
});

test("Cursor hook adapters and hook evals survive under hooks/", () => {
  assert.ok(existsSync(join(pluginDir, "hooks/adapt-pre-tool-use.mjs")));
  assert.ok(existsSync(join(pluginDir, "hooks/hooks.json")));
  assert.ok(existsSync(join(pluginDir, "hooks/evals/hooks.json")));
});

test("package rewrite maps upstream package name to marketplace scope", () => {
  const pkgUp = JSON.parse(readFileSync(join(pluginDir, "package.upstream.json"), "utf8"));
  assert.equal(pkgUp.name, "@zoto-agents/open-game-studio");
});

test("--check is idempotent against a local D20 checkout when available", () => {
  const dir = process.env.D20_CHECKOUT || "/tmp/d20-upstream";
  if (!existsSync(join(dir, "plugin.json"))) {
    // Skip quietly when the private checkout is not mounted in CI.
    return;
  }
  const first = runSync(["--check", "--dir", dir, "--ref", map.defaultRef]);
  assert.equal(first.status, 0, first.stderr || first.stdout);
  const second = runSync(["--dir", dir, "--ref", map.defaultRef]);
  assert.equal(second.status, 0, second.stderr || second.stdout);
  const third = runSync(["--check", "--dir", dir, "--ref", map.defaultRef]);
  assert.equal(third.status, 0, third.stderr || third.stdout);
});

test("skill evals directories are preserved across a local resync", () => {
  const dir = process.env.D20_CHECKOUT || "/tmp/d20-upstream";
  if (!existsSync(join(dir, "plugin.json"))) return;

  const marker = join(pluginDir, "skills/game-director/evals/evals.json");
  assert.ok(existsSync(marker), "expected marketplace skill evals to exist before resync");
  const before = createHash("sha256").update(readFileSync(marker)).digest("hex");
  const res = runSync(["--dir", dir, "--ref", map.defaultRef]);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.ok(existsSync(marker));
  const after = createHash("sha256").update(readFileSync(marker)).digest("hex");
  assert.equal(after, before);
});

test("--check fails when a mapped file is tampered", () => {
  const dir = process.env.D20_CHECKOUT || "/tmp/d20-upstream";
  if (!existsSync(join(dir, "plugin.json"))) return;

  const target = join(pluginDir, "AGENTS.md");
  const original = readFileSync(target);
  try {
    writeFileSync(target, `${original}\n# tampered\n`);
    const res = runSync(["--check", "--dir", dir, "--ref", map.defaultRef]);
    assert.equal(res.status, 2);
  } finally {
    writeFileSync(target, original);
  }
});
