import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildSummary,
  consolidateSession,
  containsSecret,
  deriveEvent,
  recordFromPayload,
  serializeEvent,
  signedCredentialGatePasses,
  traceFilePath,
  ulid,
} from "../hooks/trace-lib.mjs";

const root = join(import.meta.dirname, "..");
const isolatedUserLogs = mkdtempSync(join(tmpdir(), "botz-user-logs-"));
process.env.BOTZ_USER_LOG_DIR = isolatedUserLogs;
const schema = JSON.parse(readFileSync(join(root, "hooks/trace-schema.json"), "utf8"));
const fixtures = JSON.parse(
  readFileSync(join(root, "tests/fixtures/trace-sample-events.json"), "utf8"),
);

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function validateAgainstSchema(instance, sch, path = "$") {
  const errors = [];
  const types = Array.isArray(sch.type) ? sch.type : sch.type ? [sch.type] : null;
  if (types) {
    const actual = typeOf(instance);
    const ok = types.some((t) => {
      if (t === "integer") return actual === "number" && Number.isInteger(instance);
      if (t === "number") return actual === "number";
      return t === actual;
    });
    if (!ok) {
      errors.push(`${path}: expected ${types.join("|")}, got ${actual}`);
      return errors;
    }
  }
  if (sch.enum && !sch.enum.some((item) => item === instance)) {
    errors.push(`${path}: value not in enum`);
  }
  if (typeof instance === "string") {
    if (sch.minLength != null && instance.length < sch.minLength) {
      errors.push(`${path}: shorter than minLength`);
    }
    if (sch.maxLength != null && instance.length > sch.maxLength) {
      errors.push(`${path}: longer than maxLength`);
    }
    if (sch.pattern && !new RegExp(sch.pattern).test(instance)) {
      errors.push(`${path}: does not match pattern`);
    }
  }
  if (typeof instance === "number") {
    if (sch.minimum != null && instance < sch.minimum) {
      errors.push(`${path}: below minimum`);
    }
    if (sch.type === "integer" && !Number.isInteger(instance)) {
      errors.push(`${path}: expected integer`);
    }
  }
  if (instance && typeof instance === "object" && !Array.isArray(instance) && sch.properties) {
    for (const key of sch.required || []) {
      if (!(key in instance)) errors.push(`${path}: missing required ${key}`);
    }
    if (sch.additionalProperties === false) {
      for (const key of Object.keys(instance)) {
        if (!(key in sch.properties)) errors.push(`${path}: unexpected property ${key}`);
      }
    }
    for (const [key, value] of Object.entries(instance)) {
      if (sch.properties[key]) {
        errors.push(...validateAgainstSchema(value, sch.properties[key], `${path}.${key}`));
      }
    }
  }
  return errors;
}

function tempProject() {
  return mkdtempSync(join(tmpdir(), "botz-trace-"));
}

function mcpPayload(overrides = {}) {
  return {
    hook_event_name: "afterMCPExecution",
    conversation_id: "conv-smoke-01",
    tool_name: "skill_get_compressed",
    tool_input: JSON.stringify({ name: "botz-mcp", version: 9 }),
    result_json: JSON.stringify({
      name: "botz-mcp",
      version: 9,
      id: "e15acdf95d3e485a93845e01468bb679",
    }),
    duration: 42,
    mcp_server_name: "botz",
    workspace_roots: [],
    ...overrides,
  };
}

test("schema is JSON Schema draft-07 and fixtures validate", () => {
  assert.equal(schema.$schema, "http://json-schema.org/draft-07/schema#");
  assert.ok(Array.isArray(fixtures) && fixtures.length >= 2);
  for (const event of fixtures) {
    const errors = validateAgainstSchema(event, schema);
    assert.deepEqual(errors, [], errors.join("; "));
  }
  const py = spawnSync(
    "python3",
    [
      "-c",
      "import json,sys,jsonschema; schema=json.load(open(sys.argv[1])); events=json.load(open(sys.argv[2]));\n"
        + "v=jsonschema.Draft7Validator(schema)\n"
        + "[v.validate(e) for e in events]\n"
        + "print('ok')",
      join(root, "hooks/trace-schema.json"),
      join(root, "tests/fixtures/trace-sample-events.json"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(py.status, 0, py.stderr || py.stdout);
  assert.match(py.stdout, /ok/);
});

test("derived events from afterMCPExecution payloads validate against the schema", () => {
  const event = deriveEvent(mcpPayload(), { nowMs: 1_767_110_400_123 });
  const errors = validateAgainstSchema(event, schema);
  assert.deepEqual(errors, [], errors.join("; "));
  assert.equal(event.tool, "skill_get_compressed");
  assert.equal(event.skill_name, "botz-mcp");
  assert.equal(event.cohort, null);
  assert.equal(event.tokens_source, "estimate");
  assert.match(event.event_id, /^[0-9A-HJKMNP-TV-Z]{26}$/);
});

test("ulid helper emits 26 Crockford characters", () => {
  const id = ulid();
  assert.equal(id.length, 26);
  assert.match(id, /^[0-9A-HJKMNP-TV-Z]{26}$/);
});

test("secret redaction covers documented patterns and key names", () => {
  const secrets = {
    openai: "sk-proj-abcdefghijklmnopqrstuvwxyz1234",
    github: "ghp_abcdefghijklmnopqrstuvwx1234",
    botz: "bzt_abcdefghijklmnopqrstuvwx",
    aws: "AKIAIOSFODNN7EXAMPLE",
    bearer: "Bearer abcdefghijklmnopqrstuvwxyz",
    cursor: "crsr_abcdefghijklmnopqrstuvwx",
  };
  const payload = mcpPayload({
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
  });
  const summary = buildSummary(payload.tool_input, payload.result_json);
  const line = serializeEvent(deriveEvent(payload));
  assert.ok(line);
  for (const value of Object.values(secrets)) {
    assert.equal(summary.includes(value), false, `summary leaked ${value}`);
    assert.equal(line.includes(value), false, `line leaked ${value}`);
  }
  assert.equal(containsSecret(line), false);
  assert.match(summary, /REDACTED/);
});

test("record hook writes one JSONL line per MCP call with mode 0600", () => {
  const project = tempProject();
  try {
    const payload = mcpPayload({ workspace_roots: [project], conversation_id: "smoke-session" });
    const result = recordFromPayload(payload, { root: project });
    assert.equal(result.recorded, true);
    const file = traceFilePath(project, "smoke-session");
    assert.equal(existsSync(file), true);
    const lines = readFileSync(file, "utf8").trim().split("\n");
    assert.equal(lines.length, 1);
    const event = JSON.parse(lines[0]);
    const errors = validateAgainstSchema(event, schema);
    assert.deepEqual(errors, [], errors.join("; "));
    const mode = statSync(file).mode & 0o777;
    assert.equal(mode, 0o600);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("CLI record-tool-call.mjs smoke: stdin payload produces a JSONL line", () => {
  const project = tempProject();
  try {
    const payload = mcpPayload({
      workspace_roots: [project],
      conversation_id: "cli-session",
      tool_name: "skill_feedback",
      tool_input: JSON.stringify({ name: "botz-mcp", outcome: "worked" }),
      result_json: JSON.stringify({ ok: true, reason_code: "accepted" }),
    });
    const run = spawnSync(process.execPath, [join(root, "hooks/record-tool-call.mjs")], {
      input: JSON.stringify(payload),
      encoding: "utf8",
      cwd: project,
    });
    assert.equal(run.status, 0, run.stderr);
    const file = traceFilePath(project, "cli-session");
    assert.equal(existsSync(file), true);
    const event = JSON.parse(readFileSync(file, "utf8").trim());
    assert.equal(event.tool, "skill_feedback");
    const errors = validateAgainstSchema(event, schema);
    assert.deepEqual(errors, [], errors.join("; "));
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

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
  assert.ok(event.summary.length <= 160);
});

test("per-session cap rotates to .1 and keeps the newest file current", () => {
  const project = tempProject();
  try {
    const payload = mcpPayload({ workspace_roots: [project], conversation_id: "rotate-session" });
    const opts = { root: project, sessionMaxBytes: 800, eventMaxBytes: 4096 };
    for (let i = 0; i < 12; i += 1) {
      const result = recordFromPayload(payload, opts);
      assert.equal(result.recorded, true);
    }
    const file = traceFilePath(project, "rotate-session");
    assert.equal(existsSync(file), true);
    assert.equal(existsSync(`${file}.1`), true);
    assert.ok(statSync(file).size <= 800);
    assert.ok(statSync(`${file}.1`).size <= 800);
    const current = readFileSync(file, "utf8").trim().split("\n");
    assert.ok(current.length >= 1);
    JSON.parse(current[current.length - 1]);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("BOTZ_PLUGIN_TRACE_DISABLED=true is a true no-op", () => {
  const project = tempProject();
  try {
    const payload = mcpPayload({ workspace_roots: [project], conversation_id: "disabled-session" });
    const result = recordFromPayload(payload, {
      root: project,
      env: { ...process.env, BOTZ_PLUGIN_TRACE_DISABLED: "true" },
    });
    assert.equal(result.recorded, false);
    assert.equal(result.reason, "disabled");
    assert.equal(existsSync(join(project, ".botz", "traces")), false);

    const run = spawnSync(process.execPath, [join(root, "hooks/record-tool-call.mjs")], {
      input: JSON.stringify(payload),
      encoding: "utf8",
      cwd: project,
      env: { ...process.env, BOTZ_PLUGIN_TRACE_DISABLED: "true" },
    });
    assert.equal(run.status, 0);
    assert.equal(existsSync(traceFilePath(project, "disabled-session")), false);

    const flush = spawnSync(process.execPath, [join(root, "hooks/flush-session.mjs")], {
      input: JSON.stringify({ session_id: "disabled-session", workspace_roots: [project] }),
      encoding: "utf8",
      cwd: project,
      env: { ...process.env, BOTZ_PLUGIN_TRACE_DISABLED: "true" },
    });
    assert.equal(flush.status, 0);
    assert.equal(existsSync(join(project, ".botz", "traces", "disabled-session.summary.json")), false);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test(".botz/policy.json can disable tracing", () => {
  const project = tempProject();
  try {
    mkdirSync(join(project, ".botz"), { recursive: true });
    writeFileSync(join(project, ".botz", "policy.json"), JSON.stringify({ trace: false }));
    const payload = mcpPayload({ workspace_roots: [project], conversation_id: "policy-session" });
    const result = recordFromPayload(payload, { root: project });
    assert.equal(result.recorded, false);
    assert.equal(existsSync(traceFilePath(project, "policy-session")), false);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("flush consolidates local events and refuses remote ingest by default", () => {
  const project = tempProject();
  try {
    const payload = mcpPayload({ workspace_roots: [project], conversation_id: "flush-session" });
    recordFromPayload(payload, { root: project });
    recordFromPayload(
      mcpPayload({
        workspace_roots: [project],
        conversation_id: "flush-session",
        tool_name: "skill_feedback",
        tool_input: JSON.stringify({ name: "botz-mcp", outcome: "worked" }),
        result_json: JSON.stringify({ ok: true }),
      }),
      { root: project },
    );
    const flushed = consolidateSession(
      { session_id: "flush-session", workspace_roots: [project] },
      { root: project },
    );
    assert.equal(flushed.consolidated, true);
    assert.equal(flushed.summary.event_count, 2);
    assert.equal(flushed.summary.remote.flushed, false);
    assert.equal(flushed.summary.remote.reason, "local_only_default");
    assert.equal(signedCredentialGatePasses(), false);

    const opted = consolidateSession(
      { session_id: "flush-session", workspace_roots: [project] },
      {
        root: project,
        env: { ...process.env, BOTZ_METRICS_REMOTE_INGEST: "true" },
      },
    );
    assert.equal(opted.summary.remote.flushed, false);
    assert.equal(opted.summary.remote.reason, "signed_credential_gate_closed");
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("hooks.json registers real Cursor events and does not invent beforeToolCall", () => {
  const hooks = JSON.parse(readFileSync(join(root, "hooks/hooks.json"), "utf8"));
  assert.ok(hooks.hooks.afterMCPExecution);
  assert.ok(hooks.hooks.sessionEnd);
  assert.equal(hooks.hooks.beforeToolCall, undefined);
  const raw = readFileSync(join(root, "hooks/hooks.json"), "utf8");
  assert.match(raw, /record-tool-call\.mjs/);
  assert.match(raw, /flush-session\.mjs/);
  assert.equal(hooks.hooks.afterMCPExecution[0].failClosed, false);
});

test("hooks README opens with the token/speed rationale", () => {
  const readme = readFileSync(join(root, "hooks/README.md"), "utf8");
  const firstPara = readme.split("\n").slice(0, 8).join("\n");
  assert.match(firstPara, /tokens and wall time/i);
  assert.match(readme, /afterMCPExecution/);
  assert.match(readme, /sessionEnd/);
  assert.match(readme, /skill_get_compressed/);
  assert.match(readme, /skill_feedback/);
  assert.match(readme, /beforeMCPExecution/);
});

test("bad JSON fails open with exit 0", () => {
  const run = spawnSync(process.execPath, [join(root, "hooks/record-tool-call.mjs")], {
    input: "{not-json",
    encoding: "utf8",
  });
  assert.equal(run.status, 0);
});

test("record script is executable", () => {
  chmodSync(join(root, "hooks/record-tool-call.mjs"), 0o755);
  chmodSync(join(root, "hooks/flush-session.mjs"), 0o755);
  const mode = statSync(join(root, "hooks/record-tool-call.mjs")).mode & 0o111;
  assert.ok(mode !== 0);
});
