import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { existsSync, rmSync } from "node:fs";
import {
  assertTarballEntryPathsSafe,
  installSpecPlugin,
  readJsonFile,
} from "./plugin-install.js";
import { detectAgentHost } from "./plugin-hosts.js";

const source = join(import.meta.dirname, "..");

describe("spec plugin install", () => {
  it("reports none when a compatible plugin is already present", async () => {
    const result = await installSpecPlugin({
      requiredVersion: "0.10.0",
      sourceDir: source,
      env: { ...process.env, ZOTO_SPEC_PLUGIN_ROOT: source },
      dryRun: true,
    });
    expect(result.action).toBe("none");
    expect(result.probe.status).toBe("ok");
  });

  it("rejects tarball listings with path traversal", () => {
    expect(() => assertTarballEntryPathsSafe(["safe/pkg/file.txt"])).not.toThrow();
    expect(() => assertTarballEntryPathsSafe(["evil/../../../etc/passwd"])).toThrow(
      /path traversal/i,
    );
    expect(() => assertTarballEntryPathsSafe(["/etc/passwd"])).toThrow(/absolute path/i);
  });

  it("readJsonFile reports parse errors instead of empty object", () => {
    const tmp = join(import.meta.dirname, "..", ".test-json-read");
    mkdirSync(tmp, { recursive: true });
    const bad = join(tmp, "bad.json");
    writeFileSync(bad, "{not-json", "utf-8");
    const result = readJsonFile(bad);
    expect(result.ok).toBe(false);
    rmSync(tmp, { recursive: true, force: true });
  });

  it("detectAgentHost does not choose Claude from settings.json alone", () => {
    const host = detectAgentHost({
      HOME: homedir(),
      CURSOR_AGENT: undefined,
      CLAUDE_CODE: undefined,
    } as NodeJS.ProcessEnv);
    expect(host).not.toBe("claude-code");
  });

  it("copy includes plugin.json in dry-run source tree", () => {
    expect(existsSync(join(source, "plugin.json"))).toBe(true);
    expect(existsSync(join(source, ".claude-plugin", "plugin.json"))).toBe(true);
  });

  it("dry-run install describes upgrade path when outdated", async () => {
    const result = await installSpecPlugin({
      requiredVersion: "99.0.0",
      sourceDir: source,
      env: { ...process.env, ZOTO_SPEC_PLUGIN_ROOT: source },
      dryRun: true,
    });
    expect(result.action).not.toBe("none");
    expect(result.message).toMatch(/Would install|install/i);
  });
});