import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { installSpecPlugin } from "./plugin-install.js";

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