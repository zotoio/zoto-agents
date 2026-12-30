import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("plugin ships skills, CLI, and MCP", () => {
  assert.equal(existsSync(join(root, "skills/prompt-suite-executor/SKILL.md")), true);
  assert.equal(existsSync(join(root, "bin/model-analysis.mjs")), true);
  assert.equal(existsSync(join(root, "mcp/server.mjs")), true);
});
