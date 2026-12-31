import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  deriveEvent,
  recordFromPayload,
  serializeEvent,
  traceFilePath,
} from "../hooks/trace-lib.mjs";

const isolatedUserLogs = mkdtempSync(join(tmpdir(), "botz-cap-user-logs-"));
process.env.BOTZ_USER_LOG_DIR = isolatedUserLogs;

function tempProject() {
  return mkdtempSync(join(tmpdir(), "botz-cap-"));
}

function mcpPayload(overrides = {}) {
  return {
    hook_event_name: "afterMCPExecution",
    conversation_id: "cap-session",
    tool_name: "skill_get_compressed",
    tool_input: JSON.stringify({ name: "botz-mcp", version: 9 }),
    result_json: JSON.stringify({
      name: "botz-mcp",
      version: 9,
      id: "e15acdf95d3e485a93845e01468bb679",
    }),
    duration: 42,
    mcp_server_name: "botz",
    ...overrides,
  };
}

test("per-event cap keeps serialized lines at or under 4 KB", () => {
  const huge = "x".repeat(20_000);
  const payload = mcpPayload({
    tool_input: JSON.stringify({ name: "botz-mcp", blob: huge }),
    result_json: JSON.stringify({ body: huge }),
  });
  const event = deriveEvent(payload);
  const line = serializeEvent(event);
  assert.ok(line);
  assert.ok(Buffer.byteLength(line, "utf8") <= 4096);
});

test("per-session cap rotates at 2 MB and leaves the newest file intact", () => {
  const project = tempProject();
  try {
    const payload = mcpPayload({
      workspace_roots: [project],
      conversation_id: "rotate-session",
    });
    const opts = { root: project, sessionMaxBytes: 800, eventMaxBytes: 4096 };
    let lastId = null;
    for (let i = 0; i < 12; i += 1) {
      const result = recordFromPayload(payload, { ...opts, nowMs: 1_767_110_400_000 + i });
      assert.equal(result.recorded, true);
      lastId = result.event.event_id;
    }
    const file = traceFilePath(project, "rotate-session");
    assert.equal(existsSync(file), true);
    assert.equal(existsSync(`${file}.1`), true);
    assert.ok(statSync(file).size <= 800);
    assert.ok(statSync(`${file}.1`).size <= 800);
    const current = readFileSync(file, "utf8").trim().split("\n").filter(Boolean);
    assert.ok(current.length >= 1);
    const newest = JSON.parse(current[current.length - 1]);
    assert.equal(newest.event_id, lastId);
    JSON.parse(readFileSync(`${file}.1`, "utf8").trim().split("\n").filter(Boolean)[0]);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});
