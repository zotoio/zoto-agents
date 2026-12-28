import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import {
  assertTarballEntryPathsSafe,
  initCruxMemories,
  installUserPlugins,
  isAllowedDownloadHost,
  verifyUserPlugins,
} from "./user-plugins.mjs";

const REPO_ROOT = resolve(import.meta.dirname, "..");

describe("user-plugins security guards", () => {
  it("allows only HTTPS GitHub archive hosts", () => {
    assert.equal(isAllowedDownloadHost("https://github.com/zotoio/zoto-agents/archive/main.tar.gz"), true);
    assert.equal(isAllowedDownloadHost("https://codeload.github.com/zotoio/zoto-agents/tar.gz/main"), true);
    assert.equal(isAllowedDownloadHost("https://objects.githubusercontent.com/some/blob"), true);
    assert.equal(isAllowedDownloadHost("http://github.com/zotoio/zoto-agents/archive/main.tar.gz"), false);
    assert.equal(isAllowedDownloadHost("https://evil.example/archive.tar.gz"), false);
    assert.equal(isAllowedDownloadHost("not-a-url"), false);
  });

  it("rejects path traversal and absolute tarball entries", () => {
    assert.doesNotThrow(() => assertTarballEntryPathsSafe(["zoto-agents-main/plugins/crux-compress/README.md"]));
    assert.throws(() => assertTarballEntryPathsSafe(["zoto-agents-main/../../etc/passwd"]), /path traversal/i);
    assert.throws(() => assertTarballEntryPathsSafe(["/etc/passwd"]), /absolute path/i);
  });
});

describe("user-level install, verify, update, and CRUX memory enablement in clean HOME", () => {
  it("installs, verifies all hooks & MCP, enables project CRUX memories, and updates safely with backups", async () => {
    const sandbox = mkdtempSync(join(tmpdir(), "zoto-user-plugins-test-"));
    const fakeHome = join(sandbox, "home");
    const externalProject = join(sandbox, "demo-game-repo");
    mkdirSync(join(fakeHome, ".cursor"), { recursive: true });
    mkdirSync(externalProject, { recursive: true });

    try {
      // Seed an existing ~/.cursor/mcp.json entry with restricted 0600 permissions
      const mcpPath = join(fakeHome, ".cursor", "mcp.json");
      writeFileSync(
        mcpPath,
        JSON.stringify({ mcpServers: { "existing-tool": { command: "echo", args: ["hi"] } } }, null, 2) + "\n",
        "utf-8",
      );
      chmodSync(mcpPath, 0o600);

      // 1. Install all three d20-preset plugins into clean HOME
      const installRes = await installUserPlugins({
        preset: "d20",
        sourceDir: REPO_ROOT,
        home: fakeHome,
        log: () => {},
      });
      assert.equal(installRes.installed.length, 3);
      assert.deepEqual(
        installRes.installed.map((p) => p.name),
        ["open-game-studio", "crux-compress", "zoto-spec-system"],
      );

      // Existing MCP entry & permissions preserved, d20-open-game-studio added, backup written
      const mergedMcp = JSON.parse(readFileSync(mcpPath, "utf-8"));
      assert.ok(mergedMcp.mcpServers["existing-tool"], "must preserve pre-existing MCP servers");
      assert.ok(mergedMcp.mcpServers["d20-open-game-studio"], "must add d20-open-game-studio MCP server");
      assert.equal(statSync(mcpPath).mode & 0o777, 0o600);
      const mcpBackups = readdirSync(join(fakeHome, ".cursor")).filter((f) => f.startsWith("mcp.json.bak-"));
      assert.equal(mcpBackups.length, 1);

      // Installed open-game-studio/mcp.json resolves ${PLUGIN_ROOT}, repo source keeps ${PLUGIN_ROOT}
      const installedOgsMcp = readFileSync(
        join(fakeHome, ".cursor", "plugins", "local", "open-game-studio", "mcp.json"),
        "utf-8",
      );
      assert.equal(installedOgsMcp.includes("${PLUGIN_ROOT}"), false);
      assert.equal(
        readFileSync(join(REPO_ROOT, "plugins", "open-game-studio", "mcp.json"), "utf-8").includes("${PLUGIN_ROOT}"),
        true,
      );

      // 2. Enable CRUX + memories in an external project repo preserving AGENTS.md
      const projectAgents = join(externalProject, "AGENTS.md");
      writeFileSync(projectAgents, "# Demo Game Repo\n\nKeep this section intact.\n", "utf-8");
      const cruxRes = initCruxMemories({
        projectDir: externalProject,
        home: fakeHome,
        log: () => {},
      });
      assert.equal(cruxRes.agentsAction, "prepended");
      assert.ok(existsSync(join(externalProject, "CRUX.md")));
      assert.ok(existsSync(join(externalProject, ".crux", "crux.json")));
      assert.ok(existsSync(join(externalProject, ".crux", "memory-index.yml")));
      const updatedAgents = readFileSync(projectAgents, "utf-8");
      assert.match(updatedAgents, /<CRUX\b/);
      assert.ok(updatedAgents.includes("Keep this section intact."));
      const projMemCfg = JSON.parse(readFileSync(join(externalProject, ".crux", "crux-memories.json"), "utf-8"));
      assert.equal(
        projMemCfg.flags.some((f) => f.enableMemories === "true"),
        true,
      );

      // 3. Full live verification (manifests, registration, ALL hooks of all 3 plugins, MCP JSON-RPC, project CRUX)
      const verifyRes = await verifyUserPlugins({
        preset: "d20",
        home: fakeHome,
        projectDir: externalProject,
        log: () => {},
      });
      assert.equal(
        verifyRes.ok,
        true,
        `verify failed: ${JSON.stringify(verifyRes.checks.filter((c) => !c.ok), null, 2)}`,
      );

      // 4. Add a custom user memory & re-run update to ensure safe backup + preservation
      const customUserMem = join(fakeHome, ".crux", "memories", "core", "custom-note.memory.md");
      writeFileSync(customUserMem, "---\ntitle: Custom Note\ntype: core\nstrength: 5\n---\nKeep me.\n", "utf-8");

      const updateRes = await installUserPlugins({
        preset: "d20",
        sourceDir: REPO_ROOT,
        home: fakeHome,
        log: () => {},
      });
      assert.ok(updateRes.backupRoot && existsSync(updateRes.backupRoot), "update must back up previous plugins");
      assert.ok(existsSync(join(updateRes.backupRoot, "open-game-studio")));
      assert.ok(existsSync(join(updateRes.backupRoot, "crux-compress")));
      assert.ok(existsSync(join(updateRes.backupRoot, "zoto-spec-system")));
      assert.ok(existsSync(customUserMem), "update must preserve existing user memories");

      // 5. Run the standalone self-installed CLI helper from externalProject (outside zoto-agents!)
      const helperVerify = spawnSync(
        process.execPath,
        [updateRes.helperPath, "verify", "--project", externalProject, "--json"],
        {
          cwd: externalProject,
          encoding: "utf-8",
          env: { ...process.env, HOME: fakeHome },
          timeout: 60_000,
        },
      );
      assert.equal(helperVerify.status, 0, `standalone helper verify failed:\n${helperVerify.stdout}\n${helperVerify.stderr}`);
      const parsedSummary = JSON.parse(helperVerify.stdout);
      assert.equal(parsedSummary.ok, true);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it("preserves existing live and dangling symlinks inside backup directory instead of removing them", async () => {
    const sandbox = mkdtempSync(join(tmpdir(), "zoto-user-plugins-symlink-"));
    const fakeHome = join(sandbox, "home");
    const liveTarget = join(sandbox, "live-target");
    const danglingTarget = join(sandbox, "does-not-exist-target");
    const localPluginsDir = join(fakeHome, ".cursor", "plugins", "local");
    mkdirSync(liveTarget, { recursive: true });
    mkdirSync(localPluginsDir, { recursive: true });
    writeFileSync(join(liveTarget, "marker.txt"), "keep-target-untouched\n", "utf-8");

    try {
      symlinkSync(liveTarget, join(localPluginsDir, "open-game-studio"));
      symlinkSync(danglingTarget, join(localPluginsDir, "zoto-spec-system"));

      const res = await installUserPlugins({
        plugins: ["open-game-studio", "zoto-spec-system"],
        sourceDir: REPO_ROOT,
        home: fakeHome,
        withMcp: false,
        withUserMemories: false,
        log: () => {},
      });

      assert.ok(res.backupRoot && existsSync(res.backupRoot), "expected backup directory to be created");

      const backedLive = join(res.backupRoot, "open-game-studio");
      assert.equal(lstatSync(backedLive).isSymbolicLink(), true, "live symlink must be preserved as a symlink in backup");
      assert.equal(readlinkSync(backedLive), liveTarget);
      assert.equal(readFileSync(join(liveTarget, "marker.txt"), "utf-8"), "keep-target-untouched\n");

      const backedDangling = join(res.backupRoot, "zoto-spec-system");
      assert.equal(
        lstatSync(backedDangling).isSymbolicLink(),
        true,
        "dangling symlink must be preserved as a symlink in backup",
      );
      assert.equal(readlinkSync(backedDangling), danglingTarget);

      assert.equal(lstatSync(join(localPluginsDir, "open-game-studio")).isDirectory(), true);
      assert.equal(lstatSync(join(localPluginsDir, "zoto-spec-system")).isDirectory(), true);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });
});
