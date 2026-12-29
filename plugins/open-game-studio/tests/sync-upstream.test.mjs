import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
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

test("package.json bin CLIs exist and preserve executable mode", () => {
  const pkg = JSON.parse(readFileSync(join(pluginDir, "package.json"), "utf8"));
  assert.ok(pkg.bin && typeof pkg.bin === "object", "expected bin entries in package.json");
  for (const name of ["d20-visual-qa", "d20-hero-asset", "d20-capture-webgl"]) {
    assert.ok(pkg.bin[name], `missing bin entry ${name}`);
    const abs = join(pluginDir, pkg.bin[name]);
    assert.ok(existsSync(abs), `bin target missing: ${pkg.bin[name]}`);
    assert.notEqual(statSync(abs).mode & 0o111, 0, `bin target must be executable: ${pkg.bin[name]}`);
  }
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

function writeFixtureCheckout(root, { envLeak = false } = {}) {
  mkdirSync(join(root, "hooks"), { recursive: true });
  mkdirSync(join(root, "skills", "demo"), { recursive: true });
  mkdirSync(join(root, "scripts"), { recursive: true });
  mkdirSync(join(root, "assets"), { recursive: true });
  writeFileSync(join(root, "plugin.json"), '{"name":"open-game-studio"}\n');
  writeFileSync(join(root, "hooks.json"), "{}\n");
  mkdirSync(join(root, "commands"), { recursive: true });
  writeFileSync(join(root, "commands/D20-inception.md"), "---\nname: D20-inception\ndescription: fixture\n---\n");
  writeFileSync(
    join(root, "mcp.json"),
    '{"$schema":"https://agent-plugins.org/schemas/1.1.0/mcp.schema.json","mcpServers":{}}\n',
  );
  writeFileSync(join(root, "LICENSE"), "MIT\n");
  writeFileSync(join(root, "README.md"), "fixture\n");
  writeFileSync(join(root, "AGENTS.md"), "fixture\n");
  writeFileSync(join(root, "SECURITY-REVIEW.md"), "fixture\n");
  writeFileSync(join(root, "THIRD_PARTY_NOTICES.md"), "fixture\n");
  writeFileSync(join(root, "package.json"), '{"name":"open-game-studio-plugin"}\n');
  writeFileSync(join(root, "hooks", "security-guard.mjs"), "export {}\n");
  writeFileSync(join(root, "skills", "demo", "SKILL.md"), "---\nname: demo\ndescription: fixture skill for sync tests\n---\n");
  mkdirSync(join(root, "skills", "demo", "scripts"), { recursive: true });
  writeFileSync(join(root, "skills", "demo", "scripts", "cli.py"), "#!/usr/bin/env python3\nprint('ok')\n");
  chmodSync(join(root, "skills", "demo", "scripts", "cli.py"), 0o755);
  writeFileSync(join(root, "scripts", "validate-plugin.mjs"), "export {}\n");
  writeFileSync(join(root, "assets", "icon.svg"), "<svg></svg>\n");
  mkdirSync(join(root, ".crux"), { recursive: true });
  writeFileSync(join(root, ".crux/crux.json"), '{"version":"2.11.8"}\n');
  writeFileSync(
    join(root, ".crux/crux-memories.json"),
    '{"flags":[{"enableMemories":"true"}],"cruxMemories":{"storage":{"indexFile":".crux/memory-index.yml"}}}\n',
  );
  writeFileSync(join(root, ".crux/memory-index.yml"), "entries: []\n");
  mkdirSync(join(root, "memories/core"), { recursive: true });
  writeFileSync(join(root, "memories/core/fixture.memory.md"), "---\nid: fixture\n---\nfixture\n");
  writeFileSync(join(root, "CRUX.md"), "version: 2.11.8\n");
  if (envLeak) {
    writeFileSync(join(root, "skills", "demo", ".env.production"), "SECRET=should-not-copy\n");
    writeFileSync(join(root, "skills", "demo", ".env"), "SECRET=should-not-copy\n");
  }
}

function git(cwd, args) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return (r.stdout || "").trim();
}

test("sync refuses dotenv files and mismatched --dir revisions", () => {
  const fixture = mkdtempSync(join(tmpdir(), "ogs-sync-fixture-"));
  const dest = mkdtempSync(join(tmpdir(), "ogs-sync-dest-"));
  try {
    writeFixtureCheckout(fixture, { envLeak: true });
    git(fixture, ["init"]);
    git(fixture, ["config", "user.email", "sync-test@example.com"]);
    git(fixture, ["config", "user.name", "sync-test"]);
    git(fixture, ["add", "-f", "."]);
    git(fixture, ["commit", "-m", "fixture"]);
    const sha = git(fixture, ["rev-parse", "HEAD"]);

    const mismatch = runSync(["--dir", fixture, "--ref", map.defaultRef, "--dest", dest]);
    assert.notEqual(mismatch.status, 0, "expected SHA mismatch to fail");

    const synced = runSync(["--dir", fixture, "--ref", sha, "--dest", dest]);
    assert.equal(synced.status, 0, synced.stderr || synced.stdout);
    assert.equal(
      existsSync(join(dest, "skills/demo/.env.production")),
      false,
      ".env.production must not be copied into the marketplace plugin",
    );
    assert.equal(existsSync(join(dest, "skills/demo/.env")), false);
    assert.equal(existsSync(join(dest, "skills/demo/SKILL.md")), true);
    assert.notEqual(
      statSync(join(dest, "skills/demo/scripts/cli.py")).mode & 0o111,
      0,
      "synced executable scripts must preserve +x mode",
    );
    const record = JSON.parse(readFileSync(join(dest, "upstream.json"), "utf8"));
    assert.equal(record.commit, sha);

    writeFileSync(join(fixture, "README.md"), "dirty\n");
    const dirty = runSync(["--dir", fixture, "--ref", sha, "--dest", dest]);
    assert.notEqual(dirty.status, 0, "dirty checkout must be refused");
  } finally {
    rmSync(fixture, { recursive: true, force: true });
    rmSync(dest, { recursive: true, force: true });
  }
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
