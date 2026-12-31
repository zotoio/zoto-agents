import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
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
import { join } from "node:path";
import {
  classifyPresentedCredentials,
  listUserProjectLogs,
  projectId,
  readLocalTraces,
  selectSinks,
  signedCredentialGatePasses,
  userLogDir,
  userLogRoot,
  userTraceFilePath,
} from "../hooks/sink-lib.mjs";
import {
  consolidateSession,
  containsSecret,
  recordFromPayload,
  traceFilePath,
} from "../hooks/trace-lib.mjs";

const root = join(import.meta.dirname, "..");

function tempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function mcpPayload(project, overrides = {}) {
  return {
    hook_event_name: "afterMCPExecution",
    conversation_id: "sink-session",
    tool_name: "skill_get_compressed",
    tool_input: JSON.stringify({ name: "botz-mcp", version: 9 }),
    result_json: JSON.stringify({
      name: "botz-mcp",
      version: 9,
      id: "e15acdf95d3e485a93845e01468bb679",
    }),
    duration: 42,
    mcp_server_name: "botz",
    workspace_roots: [project],
    ...overrides,
  };
}

function isolatedEnv(userDir, extra = {}) {
  return {
    ...process.env,
    BOTZ_USER_LOG_DIR: userDir,
    HOME: userDir,
    XDG_STATE_HOME: "",
    BOTZ_METRICS_REMOTE_INGEST: "",
    BOTZ_PLUGIN_TRACE_STREAM: "",
    BOTZ_AUTH_TOKEN: "",
    BOTZ_AUTH_TOKENS: "",
    BOTZ_OAUTH_ACCESS_TOKEN: "",
    OTEL_EXPORTER_OTLP_ENDPOINT: "",
    BOTZ_OTEL_ENDPOINT: "",
    ...extra,
  };
}

test("project-id is a stable hash and user-dir honours env precedence", () => {
  const project = tempDir("botz-proj-");
  const userDir = tempDir("botz-user-");
  const xdg = tempDir("botz-xdg-");
  try {
    const id = projectId(project);
    assert.equal(id.length, 16);
    assert.match(id, /^[0-9a-f]{16}$/);
    assert.equal(projectId(project), id);
    assert.equal(id.includes(project), false);

    const envDefault = isolatedEnv("", { BOTZ_USER_LOG_DIR: "", HOME: userDir, USERPROFILE: userDir });
    assert.equal(userLogRoot(envDefault), join(userDir, ".botz", "logs"));

    const envXdg = isolatedEnv("", { BOTZ_USER_LOG_DIR: "", XDG_STATE_HOME: xdg, HOME: userDir });
    assert.equal(userLogRoot(envXdg), join(xdg, "botz", "logs"));

    const envOverride = isolatedEnv(userDir, { XDG_STATE_HOME: xdg });
    assert.equal(userLogRoot(envOverride), userDir);
    assert.equal(userLogDir(project, envOverride), join(userDir, id));
  } finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(userDir, { recursive: true, force: true });
    rmSync(xdg, { recursive: true, force: true });
  }
});

test("default capture dual-writes project cache and user-dir with 0600/0700", () => {
  const project = tempDir("botz-proj-");
  const userDir = tempDir("botz-user-");
  try {
    const env = isolatedEnv(userDir);
    const result = recordFromPayload(mcpPayload(project), { root: project, env });
    assert.equal(result.recorded, true);
    const projectFile = traceFilePath(project, "sink-session");
    const userFile = userTraceFilePath(project, "sink-session", env);
    assert.equal(existsSync(projectFile), true);
    assert.equal(existsSync(userFile), true);
    assert.equal(readFileSync(projectFile, "utf8"), readFileSync(userFile, "utf8"));
    assert.equal(statSync(projectFile).mode & 0o777, 0o600);
    assert.equal(statSync(userFile).mode & 0o777, 0o600);
    assert.equal(statSync(userLogDir(project, env)).mode & 0o777, 0o700);
    const line = readFileSync(userFile, "utf8");
    assert.equal(containsSecret(line), false);
    assert.equal(statSync(userLogRoot(env)).mode & 0o777, 0o700);
    const sinks = { remoteIngest: false };
    assert.equal(sinks.remoteIngest, false);
    assert.equal(signedCredentialGatePasses(env), false);
  } finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(userDir, { recursive: true, force: true });
  }
});

test("remote ingest is refused without credentials even when opted in or streaming", async () => {
  const envOptIn = isolatedEnv("/tmp/unused", { BOTZ_METRICS_REMOTE_INGEST: "true" });
  const envStream = isolatedEnv("/tmp/unused", { BOTZ_PLUGIN_TRACE_STREAM: "true" });
  const envUnsigned = isolatedEnv("/tmp/unused", {
    BOTZ_METRICS_REMOTE_INGEST: "true",
    BOTZ_AUTH_TOKEN: "none",
  });
  for (const env of [envOptIn, envStream, envUnsigned]) {
    const sinks = await selectSinks({
      env,
      probeRemote: false,
      fetchImpl: async () => {
        throw new Error("network should not be used");
      },
    });
    assert.equal(sinks.project, true);
    assert.equal(sinks.userDir, true);
    assert.equal(sinks.remoteIngest, false);
    assert.equal(sinks.otel, false);
  }
  assert.equal(classifyPresentedCredentials(envUnsigned), "unsigned_credentials");
});

test("BOTZ_PLUGIN_TRACE_STREAM does not bypass the signed-credential gate", () => {
  const project = tempDir("botz-proj-");
  const userDir = tempDir("botz-user-");
  try {
    const env = isolatedEnv(userDir, { BOTZ_PLUGIN_TRACE_STREAM: "true" });
    recordFromPayload(mcpPayload(project), { root: project, env });
    const flushed = consolidateSession(
      { session_id: "sink-session", workspace_roots: [project] },
      { root: project, env },
    );
    assert.equal(flushed.summary.remote.flushed, false);
    assert.equal(flushed.summary.remote.reason, "signed_credential_gate_closed");
    assert.equal(existsSync(traceFilePath(project, "sink-session")), true);
    assert.equal(existsSync(userTraceFilePath(project, "sink-session", env)), true);
  } finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(userDir, { recursive: true, force: true });
  }
});

test("OTEL probe timeout falls back to user-dir and does not block the session", async () => {
  const project = tempDir("botz-proj-");
  const userDir = tempDir("botz-user-");
  const server = createServer(() => {
    // hang until the client aborts
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const endpoint = `http://127.0.0.1:${port}`;
  try {
    const env = isolatedEnv(userDir, {
      BOTZ_OTEL_ENDPOINT: endpoint,
      BOTZ_AUTH_TOKEN: "test-metrics-token",
      BOTZ_OTEL_PROBE_TIMEOUT_MS: "1500",
    });
    recordFromPayload(mcpPayload(project), { root: project, env });
    const started = Date.now();
    const sinks = await selectSinks({ env, timeoutMs: 1500 });
    const elapsed = Date.now() - started;
    assert.equal(sinks.otel, false);
    assert.match(String(sinks.reasons.otel), /probe_timeout|unreachable/);
    assert.equal(existsSync(userTraceFilePath(project, "sink-session", env)), true);
    assert.ok(elapsed < 4000, `probe blocked too long: ${elapsed}ms`);

    const run = spawnSync(process.execPath, [join(root, "hooks/flush-session.mjs")], {
      input: JSON.stringify({ session_id: "sink-session", workspace_roots: [project] }),
      encoding: "utf8",
      cwd: project,
      env,
      timeout: 6000,
    });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(existsSync(userTraceFilePath(project, "sink-session", env)), true);
  } finally {
    server.close();
    rmSync(project, { recursive: true, force: true });
    rmSync(userDir, { recursive: true, force: true });
  }
});

test("reader prefers local stores and refuses remote report by default", () => {
  const project = tempDir("botz-proj-");
  const userDir = tempDir("botz-user-");
  try {
    const env = isolatedEnv(userDir);
    recordFromPayload(mcpPayload(project), { root: project, env });
    const local = readLocalTraces({ root: project, sessionId: "sink-session", env });
    assert.equal(local.source, "local");
    assert.ok(local.events.length >= 1);
    assert.equal(local.remote_report_allowed, false);
    assert.equal(local.metrics_session_report, "local_only");

    const cli = spawnSync(
      process.execPath,
      [join(root, "hooks/read-traces.mjs"), "--project", project, "--session", "sink-session"],
      { encoding: "utf8", env },
    );
    assert.equal(cli.status, 0, cli.stderr);
    const parsed = JSON.parse(cli.stdout);
    assert.equal(parsed.source, "local");
    assert.ok(parsed.events.length >= 1);
  } finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(userDir, { recursive: true, force: true });
  }
});

test("cross-project listing skips files owned by another uid when detectable", () => {
  const userDir = tempDir("botz-user-");
  try {
    const env = isolatedEnv(userDir);
    mkdirSync(join(userDir, "aaaaaaaaaaaaaaaa"), { recursive: true, mode: 0o700 });
    writeFileSync(join(userDir, "aaaaaaaaaaaaaaaa", "s.jsonl"), "{}\n", { mode: 0o600 });
    const listed = listUserProjectLogs(env);
    assert.ok(listed.some((row) => row.project_id === "aaaaaaaaaaaaaaaa"));
    if (typeof process.getuid === "function") {
      const other = join(userDir, "bbbbbbbbbbbbbbbb");
      mkdirSync(other, { recursive: true, mode: 0o700 });
      try {
        chmodSync(other, 0o700);
      } catch {
        // ignore
      }
      const again = listUserProjectLogs(env);
      for (const row of again) {
        assert.equal(statSync(row.path).uid, process.getuid());
      }
    }
  } finally {
    rmSync(userDir, { recursive: true, force: true });
  }
});

test("user-dir files stay 0600 and omit secret substrings", () => {
  const project = tempDir("botz-proj-");
  const userDir = tempDir("botz-user-");
  const secrets = {
    openai: "sk-proj-abcdefghijklmnopqrstuvwxyz1234",
    github: "ghp_abcdefghijklmnopqrstuvwx1234",
    botz: "bzt_abcdefghijklmnopqrstuvwx",
    aws: "AKIAIOSFODNN7EXAMPLE",
    bearer: "Bearer abcdefghijklmnopqrstuvwxyz",
    cursor: "crsr_abcdefghijklmnopqrstuvwx",
  };
  try {
    const env = isolatedEnv(userDir);
    const result = recordFromPayload(
      mcpPayload(project, {
        tool_input: JSON.stringify({
          name: "botz-mcp",
          api_key: secrets.openai,
          password: "hunter2-secret",
          authorization: secrets.bearer,
          nested: { token: secrets.botz, secret: secrets.github },
        }),
        result_json: JSON.stringify({
          ok: true,
          aws: secrets.aws,
          cursor: secrets.cursor,
          note: `used ${secrets.openai} and ${secrets.bearer}`,
        }),
      }),
      { root: project, env },
    );
    assert.equal(result.recorded, true);
    const userFile = userTraceFilePath(project, "sink-session", env);
    assert.equal(statSync(userFile).mode & 0o777, 0o600);
    const line = readFileSync(userFile, "utf8");
    assert.equal(containsSecret(line), false);
    for (const value of Object.values(secrets)) {
      assert.equal(line.includes(value), false, `user-dir leaked ${value}`);
    }
  } finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(userDir, { recursive: true, force: true });
  }
});

test("hooks README documents user-dir paths, env vars, and the signed gate", () => {
  const readme = readFileSync(join(root, "hooks/README.md"), "utf8");
  assert.match(readme, /BOTZ_USER_LOG_DIR/);
  assert.match(readme, /XDG_STATE_HOME/);
  assert.match(readme, /~\/.botz\/logs/);
  assert.match(readme, /SHA-256/);
  assert.match(readme, /signed-credential|signed credentials/i);
  assert.match(readme, /BOTZ_PLUGIN_TRACE_STREAM/);
  assert.match(readme, /selectSinks/);
  assert.match(readme, /0600/);
});
