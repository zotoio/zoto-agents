import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { probeSpecPlugin, resolveSpecPluginRoot } from "./plugin-probe.js";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

describe("spec plugin probe", () => {
  it("resolves the monorepo plugin during development", () => {
    const root = resolveSpecPluginRoot({ repoRoot });
    expect(root).toBeTruthy();
    expect(root).toMatch(/zoto-spec-system$/);
  });

  it("reports ok for the in-tree plugin version", () => {
    const result = probeSpecPlugin("0.10.0", { repoRoot });
    expect(result.status).toBe("ok");
    expect(result.installedVersion).toMatch(/^0\.10\./);
  });

  it("reports outdated when requirement is unrealistically high", () => {
    const result = probeSpecPlugin("99.0.0", { repoRoot });
    expect(result.status).toBe("outdated");
  });
});