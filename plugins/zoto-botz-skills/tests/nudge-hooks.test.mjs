import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordFromPayload, traceFilePath } from "../hooks/trace-lib.mjs";
import { userTraceFilePath } from "../hooks/sink-lib.mjs";
import {
  formatSessionEndNotice,
  nudgesPath,
  pendingPath,
  runSessionEndNudge,
  runSessionStartNudge,
} from "../hooks/nudge-lib.mjs";

const root = join(import.meta.dirname, "..");
const isolatedUserLogs = mkdtempSync(join(tmpdir(), "botz-nudge-user-logs-"));
process.env.BOTZ_USER_LOG_DIR = isolatedUserLogs;

const GUID = "e15acdf95d3e485a93845e01468bb679";
const SKILL = "botz-mcp";

function tempProject() {
  return mkdtempSync(join(tmpdir(), "botz-nudge-"));
}

function loadPayload(project, sessionId, overrides = {}) {
  return {
    hook_event_name: "afterMCPExecution",
    conversation_id: sessionId,
    session_id: sessionId,
    tool_name: "skill_get_compressed",
    tool_input: JSON.stringify({ name: SKILL }),
    result_json: JSON.stringify({ name: SKILL, id: GUID, version: 9 }),
    duration: 40,
    mcp_server_name: "botz",
    workspace_roots: [project],
    ...overrides,
  };
}

function recordLoads(project, sessionId, count, tsBase = Date.now()) {
  for (let i = 0; i < count; i += 1) {
    const recorded = recordFromPayload(loadPayload(project, sessionId), {
      nowMs: tsBase + i * 1000,
      env: process.env,
    });
    assert.equal(recorded.recorded, true, recorded.reason);
  }
}

function runHook(script, payload, env = {}) {
  return spawnSync(process.execPath, [join(root, "hooks", script)], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    env: { ...process.env, BOTZ_USER_LOG_DIR: isolatedUserLogs, ...env },
  });
}

function parseOut(result) {
  assert.equal(result.status, 0, result.stderr);
  const text = String(result.stdout || "").trim();
  return text ? JSON.parse(text) : {};
}

test("session-end nudge fires at threshold with token/speed copy", () => {
  const project = tempProject();
  const sessionId = "sess-nudge-end-hot";
  recordLoads(project, sessionId, 5);
  const body = parseOut(runHook("nudge-session-end.mjs", {
    hook_event_name: "sessionEnd",
    session_id: sessionId,
    workspace_roots: [project],
  }));
  assert.match(body.user_message, /You used `botz-mcp` 5 times this session/);
  assert.match(body.user_message, /tokens/);
  assert.match(body.user_message, /ms/);
  assert.match(body.user_message, /\/z-botz-optimize botz-mcp/);
  assert.match(body.user_message, /after you confirm/);
  assert.doesNotMatch(body.user_message, /skill_evolve|skill_fork|skill_request/);
  assert.ok(existsSync(pendingPath(project)));
});

test("session-end nudge stays silent below threshold", () => {
  const project = tempProject();
  const sessionId = "sess-nudge-end-cold";
  recordLoads(project, sessionId, 4);
  const body = parseOut(runHook("nudge-session-end.mjs", {
    hook_event_name: "sessionEnd",
    session_id: sessionId,
    workspace_roots: [project],
  }));
  assert.equal(body.user_message, undefined);
  assert.deepEqual(body, {});
});

test("session-start nudge fires on 7-day rollup", () => {
  const project = tempProject();
  const now = Date.now();
  for (let s = 0; s < 3; s += 1) {
    recordLoads(project, `sess-week-${s}`, 5, now - (s + 1) * 3600 * 1000);
  }
  const body = parseOut(runHook("nudge-session-start.mjs", {
    hook_event_name: "sessionStart",
    session_id: "sess-week-now",
    workspace_roots: [project],
  }));
  assert.match(body.user_message, /You used `botz-mcp` 15 times in the last 7 days/);
  assert.match(body.user_message, /tokens/);
  assert.match(body.user_message, /ms/);
  assert.match(body.user_message, /\/z-botz-optimize botz-mcp/);
  const nudges = JSON.parse(readFileSync(nudgesPath(project), "utf8"));
  assert.ok(nudges[GUID]);
  assert.equal(nudges[GUID].times_nudged, 1);
});

test("debounce prevents session-start re-nudge inside window", () => {
  const project = tempProject();
  const now = Date.now();
  for (let s = 0; s < 3; s += 1) {
    recordLoads(project, `sess-deb-${s}`, 5, now - (s + 1) * 3600 * 1000);
  }
  const first = parseOut(runHook("nudge-session-start.mjs", {
    hook_event_name: "sessionStart",
    session_id: "sess-deb-a",
    workspace_roots: [project],
  }));
  assert.match(first.user_message, /15 times in the last 7 days/);
  const second = parseOut(runHook("nudge-session-start.mjs", {
    hook_event_name: "sessionStart",
    session_id: "sess-deb-b",
    workspace_roots: [project],
  }));
  assert.equal(second.user_message, undefined);
  const nudges = JSON.parse(readFileSync(nudgesPath(project), "utf8"));
  assert.equal(nudges[GUID].times_nudged, 1);
});

test("BOTZ_OPT_NUDGE_DISABLED=true silences both hooks", () => {
  const project = tempProject();
  const sessionId = "sess-nudge-disabled";
  recordLoads(project, sessionId, 5);
  const env = { BOTZ_OPT_NUDGE_DISABLED: "true" };
  const end = parseOut(runHook("nudge-session-end.mjs", {
    hook_event_name: "sessionEnd",
    session_id: sessionId,
    workspace_roots: [project],
  }, env));
  assert.deepEqual(end, {});
  for (let s = 0; s < 3; s += 1) {
    recordLoads(project, `sess-dis-${s}`, 5);
  }
  const start = parseOut(runHook("nudge-session-start.mjs", {
    hook_event_name: "sessionStart",
    session_id: "sess-dis-now",
    workspace_roots: [project],
  }, env));
  assert.deepEqual(start, {});
});

test("policy.json optimise_nudges:false silences both hooks", () => {
  const project = tempProject();
  mkdirSync(join(project, ".botz"), { recursive: true, mode: 0o700 });
  writeFileSync(join(project, ".botz", "policy.json"), `${JSON.stringify({ optimise_nudges: false })}\n`);
  recordLoads(project, "sess-policy", 5);
  const end = parseOut(runHook("nudge-session-end.mjs", {
    hook_event_name: "sessionEnd",
    session_id: "sess-policy",
    workspace_roots: [project],
  }));
  assert.deepEqual(end, {});
  const start = parseOut(runHook("nudge-session-start.mjs", {
    hook_event_name: "sessionStart",
    session_id: "sess-policy-start",
    workspace_roots: [project],
  }));
  assert.deepEqual(start, {});
});

test("steering nudge_enable false silences nudges; missing steering defaults enabled", () => {
  const project = tempProject();
  mkdirSync(join(project, ".botz"), { recursive: true, mode: 0o700 });
  writeFileSync(
    join(project, ".botz", "optimize-steering.json"),
    `${JSON.stringify({ nudge_enable: false })}\n`,
  );
  recordLoads(project, "sess-steer", 5);
  const silenced = runSessionEndNudge({
    session_id: "sess-steer",
    workspace_roots: [project],
  }, { env: { ...process.env, HOME: project } });
  assert.deepEqual(silenced, {});

  const open = tempProject();
  recordLoads(open, "sess-steer-default", 5);
  const fired = runSessionEndNudge({
    session_id: "sess-steer-default",
    workspace_roots: [open],
  }, { env: { ...process.env, HOME: open } });
  assert.match(fired.user_message, /botz-mcp/);
});

test("hooks fail open on bad JSON and still exit 0", () => {
  for (const script of ["nudge-session-end.mjs", "nudge-session-start.mjs"]) {
    const result = spawnSync(process.execPath, [join(root, "hooks", script)], {
      input: "{not-json",
      encoding: "utf8",
      env: { ...process.env, BOTZ_USER_LOG_DIR: isolatedUserLogs },
    });
    assert.equal(result.status, 0, script);
    assert.equal(String(result.stdout).trim(), "{}");
  }
});

test("hooks.json registers sessionStart and sessionEnd nudges after flush", () => {
  const hooks = JSON.parse(readFileSync(join(root, "hooks/hooks.json"), "utf8"));
  const start = hooks.hooks.sessionStart.map((row) => row.command).join("\n");
  const end = hooks.hooks.sessionEnd.map((row) => row.command);
  assert.match(start, /nudge-session-start\.mjs/);
  assert.match(end[0], /flush-session\.mjs/);
  assert.match(end[1], /nudge-session-end\.mjs/);
  assert.equal(hooks.hooks.afterMCPExecution.length, 1);
  assert.ok(hooks.hooks.beforeMCPExecution);
});

test("/z-botz-optimize command opens with rationale and dispatches to the analyse skill", () => {
  const text = readFileSync(join(root, "commands/z-botz-optimize.md"), "utf8");
  assert.match(text, /^---\nname: z-botz-optimize\n/m);
  assert.match(
    text,
    /description: "Measure skill\/MCP token and wall-time cost, then \(after confirmation\) consider an eval-proven cheaper skill at equal or higher quality\."/,
  );
  const body = text.split("---").slice(2).join("---").trim();
  assert.match(body, /^Repeated skill and MCP use burns tokens and wall time/);
  assert.match(body, /botz-optimize-skills/);
  assert.match(body, /skill-optimizer-agent/);
  assert.match(body, /\/z-botz-optimize --since 7d/);
  assert.match(body, /BOTZ_OPT_NUDGE_DISABLED/);
  assert.match(body, /optimise_nudges/);
  assert.ok(existsSync(join(root, "skills/botz-optimize-skills/SKILL.md")));
});

test("session-end notice helper matches the documented wording", () => {
  const text = formatSessionEndNotice({
    skill_name: "botz-mcp",
    skill_guid: GUID,
    loads: 5,
    tokens: 100,
    wall: 200,
  });
  assert.equal(
    text,
    "You used `botz-mcp` 5 times this session, costing about 100 tokens and 200 ms. Run `/z-botz-optimize botz-mcp` to measure that cost and (after you confirm) consider an eval-proven cheaper version at equal or higher quality.",
  );
});

test("session-start reads local traces and does not require metrics_session_report", () => {
  const project = tempProject();
  recordLoads(project, "sess-local-only", 15);
  assert.ok(existsSync(traceFilePath(project, "sess-local-only")));
  assert.ok(existsSync(userTraceFilePath(project, "sess-local-only", process.env)));
  const body = runSessionStartNudge({
    session_id: "sess-local-start",
    workspace_roots: [project],
  }, { env: process.env });
  assert.match(body.user_message, /15 times in the last 7 days/);
  const rollup = JSON.parse(readFileSync(join(project, ".botz", "nudges-rollup.json"), "utf8"));
  assert.equal(rollup.metrics_session_report, "local_only");
  assert.equal(rollup.source, "local");
});
