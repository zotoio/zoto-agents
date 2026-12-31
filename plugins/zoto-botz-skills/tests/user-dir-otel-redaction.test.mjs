import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  containsSecret,
  recordFromPayload,
  userLogDir,
} from "../hooks/trace-lib.mjs";
import { maybeExportOtel, remoteWriteAllowed } from "../hooks/sink-lib.mjs";

const SECRET = "ghp_abcdefghijklmnopqrstuvwxyz1234";
const PLATFORM = "bzp_abcdefghijklmnopqrstuvwxyz";

function tempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function walkFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) walkFiles(path, out);
    else out.push(path);
  }
  return out;
}

test("capture smoke redacts secrets from user-dir logs and keeps 0600 files", async () => {
  const project = tempDir("botz-d12-proj-");
  const userDir = tempDir("botz-d12-user-");
  const env = {
    ...process.env,
    BOTZ_USER_LOG_DIR: userDir,
    HOME: userDir,
    BOTZ_METRICS_REMOTE_INGEST: "",
    BOTZ_PLUGIN_TRACE_STREAM: "",
    BOTZ_AUTH_TOKEN: "",
    BOTZ_OTEL_ENDPOINT: "",
  };
  try {
    const recorded = recordFromPayload(
      {
        hook_event_name: "afterMCPExecution",
        conversation_id: "d12-session",
        tool_name: "skill_feedback",
        tool_input: JSON.stringify({ name: "botz-mcp", token: SECRET, key: PLATFORM }),
        result_json: JSON.stringify({ ok: true, leaked: SECRET }),
        workspace_roots: [project],
      },
      { root: project, env },
    );
    assert.equal(recorded.recorded, true);
    const files = [
      ...walkFiles(join(project, ".botz")),
      ...walkFiles(userLogDir(project, env)),
    ];
    assert.ok(files.length >= 1);
    for (const path of files) {
      const mode = statSync(path).mode & 0o777;
      assert.equal(mode, 0o600, path);
      const text = readFileSync(path, "utf8");
      assert.equal(text.includes(SECRET), false, path);
      assert.equal(text.includes(PLATFORM), false, path);
      assert.equal(containsSecret(text), false, path);
    }
    const exported = await maybeExportOtel([recorded.event], env, {
      fetchImpl: async () => {
        throw new Error("OTEL must not be called on the local-only default");
      },
    });
    assert.equal(exported.exported, false);
    const gate = remoteWriteAllowed(env, "otel");
    assert.equal(gate.allowed, false);
    const payload = JSON.stringify(recorded.event);
    assert.equal(payload.includes(SECRET), false);
    assert.equal(containsSecret(payload), false);
  } finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(userDir, { recursive: true, force: true });
  }
});
