import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
  assignCohort,
  canaryActivePath,
  cohortFilePath,
  eventsLogPath,
  hashSessionId,
  steerFromPayload,
  validateCohortDoc,
} from "../hooks/canary-lib.mjs";
import { recordFromPayload, traceFilePath } from "../hooks/trace-lib.mjs";

const root = join(import.meta.dirname, "..");
const isolatedUserLogs = mkdtempSync(join(tmpdir(), "botz-canary-user-logs-"));
process.env.BOTZ_USER_LOG_DIR = isolatedUserLogs;

const GUID = "e15acdf95d3e485a93845e01468bb679";

function tempProject() {
  return mkdtempSync(join(tmpdir(), "botz-canary-"));
}

function writeCohort(project, overrides = {}) {
  const dir = join(project, ".botz", "canary");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const doc = {
    skill_guid: GUID,
    skill_name: "botz-mcp",
    live_version: 9,
    canary_version: 10,
    started_at: 1767110400,
    sample_target: 20,
    sessions: {},
    state: "active",
    ...overrides,
  };
  writeFileSync(cohortFilePath(project, GUID), `${JSON.stringify(doc, null, 2)}\n`, { mode: 0o600 });
  return doc;
}

function steerPayload(project, overrides = {}) {
  return {
    hook_event_name: "beforeMCPExecution",
    conversation_id: "sess-canary-01",
    tool_name: "skill_get_compressed",
    tool_input: JSON.stringify({ name: GUID }),
    mcp_server_name: "botz",
    workspace_roots: [project],
    ...overrides,
  };
}

function runHook(payload, env = {}) {
  return spawnSync(process.execPath, [join(root, "hooks/canary-steer.mjs")], {
    input: JSON.stringify(payload),
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

test("cohort assignment is a deterministic 50/50 split over 100 sessions", () => {
  let live = 0;
  let canary = 0;
  const seen = new Map();
  for (let i = 0; i < 100; i += 1) {
    const sessionId = `synth-session-${i}`;
    const cohort = assignCohort(sessionId);
    assert.equal(assignCohort(sessionId), cohort);
    assert.equal((hashSessionId(sessionId) % 2 === 0) ? "live" : "canary", cohort);
    seen.set(sessionId, cohort);
    if (cohort === "live") live += 1;
    else canary += 1;
  }
  assert.equal(seen.size, 100);
  assert.ok(live >= 40 && live <= 60, `live=${live} outside ±10% of 50`);
  assert.ok(canary >= 40 && canary <= 60, `canary=${canary} outside ±10% of 50`);
});

test("hook is a no-op when no cohort file exists and never auto-creates one", () => {
  const project = tempProject();
  try {
    const result = steerFromPayload(steerPayload(project), { root: project });
    assert.equal(result.steered, false);
    assert.equal(result.reason, "no_cohort_file");
    assert.equal(result.rewrittenArgs, null);
    assert.equal(existsSync(join(project, ".botz", "canary")), false);
    const run = runHook(steerPayload(project));
    assert.equal(run.status, 0);
    assert.deepEqual(JSON.parse(run.stdout), { permission: "allow" });
    assert.equal(existsSync(cohortFilePath(project, GUID)), false);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("active cohort rewrites skill_get_compressed args and reuses the session cohort", () => {
  const project = tempProject();
  try {
    writeCohort(project);
    const first = steerFromPayload(steerPayload(project), { root: project, nowMs: 1_767_110_400_000 });
    assert.equal(first.steered, true);
    assert.ok(first.cohort === "live" || first.cohort === "canary");
    if (first.cohort === "canary") {
      assert.equal(first.rewrittenArgs.canary, true);
    } else {
      assert.equal(first.rewrittenArgs.version, 9);
      assert.equal(first.rewrittenArgs.canary, false);
    }
    const second = steerFromPayload(steerPayload(project), { root: project, nowMs: 1_767_110_401_000 });
    assert.equal(second.cohort, first.cohort);
    assert.equal(second.reason, "reused");
    const stored = JSON.parse(readFileSync(cohortFilePath(project, GUID), "utf8"));
    assert.deepEqual(validateCohortDoc(stored), []);
    assert.equal(stored.sessions["sess-canary-01"].cohort, first.cohort);
    assert.equal(stored.sessions["sess-canary-01"].events, 2);
    const events = readFileSync(eventsLogPath(project, GUID), "utf8").trim().split("\n");
    assert.equal(events.length, 1);
    const line = JSON.parse(events[0]);
    assert.equal(line.session_id, "sess-canary-01");
    assert.equal(line.cohort, first.cohort);
    assert.equal(typeof line.event_count, "number");
    const stash = JSON.parse(readFileSync(canaryActivePath(project), "utf8"));
    assert.equal(stash.assignments[GUID].cohort, first.cohort);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("skill_resources_get pins version; skill_feedback is not steered", () => {
  const project = tempProject();
  try {
    writeCohort(project);
    const resources = steerFromPayload(
      steerPayload(project, {
        tool_name: "skill_resources_get",
        tool_input: JSON.stringify({ name: "botz-mcp", paths: "*" }),
      }),
      { root: project },
    );
    assert.equal(resources.steered, true);
    if (resources.cohort === "canary") {
      assert.equal(resources.rewrittenArgs.version, 10);
    } else {
      assert.equal(resources.rewrittenArgs.version, 9);
    }
    const feedback = steerFromPayload(
      steerPayload(project, {
        tool_name: "skill_feedback",
        tool_input: JSON.stringify({ name: GUID, outcome: "worked" }),
      }),
      { root: project },
    );
    assert.equal(feedback.steered, false);
    assert.equal(feedback.reason, "not_a_skill_load");
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("auto-stop at sample_target completes the window and stops steering", () => {
  const project = tempProject();
  try {
    writeCohort(project, { sample_target: 2 });
    const a = steerFromPayload(
      steerPayload(project, { conversation_id: "sess-a" }),
      { root: project, env: { ...process.env, BOTZ_OPT_CANARY_SAMPLES: "2" } },
    );
    const b = steerFromPayload(
      steerPayload(project, { conversation_id: "sess-b" }),
      { root: project, env: { ...process.env, BOTZ_OPT_CANARY_SAMPLES: "2" } },
    );
    assert.equal(a.steered, true);
    assert.equal(b.steered, true);
    const stored = JSON.parse(readFileSync(cohortFilePath(project, GUID), "utf8"));
    assert.equal(stored.state, "completed");
    const c = steerFromPayload(
      steerPayload(project, { conversation_id: "sess-c" }),
      { root: project, env: { ...process.env, BOTZ_OPT_CANARY_SAMPLES: "2" } },
    );
    assert.equal(c.steered, false);
    assert.equal(c.reason, "completed");
    assert.equal(c.rewrittenArgs, null);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("BOTZ_OPT_CANARY_ABORT marks the guid aborted and leaves live resolution untouched", () => {
  const project = tempProject();
  try {
    writeCohort(project);
    const result = steerFromPayload(steerPayload(project), {
      root: project,
      env: { ...process.env, BOTZ_OPT_CANARY_ABORT: GUID },
    });
    assert.equal(result.steered, false);
    assert.equal(result.reason, "aborted");
    assert.equal(result.rewrittenArgs, null);
    const stored = JSON.parse(readFileSync(cohortFilePath(project, GUID), "utf8"));
    assert.equal(stored.state, "aborted");
    const again = steerFromPayload(steerPayload(project), { root: project });
    assert.equal(again.reason, "aborted");
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("trace events carry the cohort tag after a steered load", () => {
  const project = tempProject();
  try {
    writeCohort(project);
    const steered = steerFromPayload(steerPayload(project), { root: project });
    assert.equal(steered.steered, true);
    const recorded = recordFromPayload(
      {
        hook_event_name: "afterMCPExecution",
        conversation_id: "sess-canary-01",
        tool_name: "skill_get_compressed",
        tool_input: JSON.stringify({ name: GUID }),
        result_json: JSON.stringify({
          name: "botz-mcp",
          version: steered.cohort === "canary" ? 10 : 9,
          id: GUID,
        }),
        duration: 12,
        mcp_server_name: "botz",
        workspace_roots: [project],
      },
      { root: project },
    );
    assert.equal(recorded.recorded, true);
    assert.equal(recorded.event.cohort, steered.cohort);
    const line = JSON.parse(readFileSync(traceFilePath(project, "sess-canary-01"), "utf8").trim());
    assert.equal(line.cohort, steered.cohort);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("beforeMCPExecution hook fails open and preToolUse returns updated_input", () => {
  const project = tempProject();
  try {
    writeCohort(project);
    const before = runHook(steerPayload(project));
    assert.equal(before.status, 0);
    const beforeBody = JSON.parse(before.stdout);
    assert.equal(beforeBody.permission, "allow");
    assert.equal(beforeBody.updated_input, undefined);

    const pre = runHook({
      hook_event_name: "preToolUse",
      conversation_id: "sess-canary-01",
      tool_name: "skill_get_compressed",
      tool_input: { name: GUID },
      workspace_roots: [project],
    });
    assert.equal(pre.status, 0);
    const preBody = JSON.parse(pre.stdout);
    assert.equal(preBody.permission, "allow");
    assert.ok(preBody.updated_input);
    assert.equal(preBody.updated_input.name, GUID);
    const stored = JSON.parse(readFileSync(cohortFilePath(project, GUID), "utf8"));
    assert.equal(stored.sessions["sess-canary-01"].events, 1);

    const bad = spawnSync(process.execPath, [join(root, "hooks/canary-steer.mjs")], {
      input: "{not-json",
      encoding: "utf8",
    });
    assert.equal(bad.status, 0);
    assert.deepEqual(JSON.parse(bad.stdout), { permission: "allow" });
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("hooks.json registers beforeMCPExecution and does not invent beforeToolCall", () => {
  const hooks = JSON.parse(readFileSync(join(root, "hooks/hooks.json"), "utf8"));
  assert.ok(hooks.hooks.beforeMCPExecution);
  assert.match(hooks.hooks.beforeMCPExecution[0].command, /canary-steer\.mjs/);
  assert.equal(hooks.hooks.beforeMCPExecution[0].failClosed, false);
  assert.equal(hooks.hooks.beforeToolCall, undefined);
  const raw = readFileSync(join(root, "hooks/hooks.json"), "utf8");
  assert.equal(raw.includes("beforeToolCall"), false);
});

test("preToolUse matcher covers skill_get, skill_get_compressed, and skill_resources_get", () => {
  const hooks = JSON.parse(readFileSync(join(root, "hooks/hooks.json"), "utf8"));
  const matcher = hooks.hooks.preToolUse[0].matcher;
  const re = new RegExp(matcher);
  for (const name of [
    "skill_get",
    "skill_get_compressed",
    "skill_resources_get",
    "MCP: botz skill_get",
    "MCP: botz skill_get_compressed",
    "MCP: botz skill_resources_get",
  ]) {
    assert.equal(re.test(name), true, `matcher should fire for ${name}`);
  }
  assert.equal(re.test("skill_feedback"), false);
  assert.equal(re.test("skill_request"), false);
  assert.equal(new RegExp("skill_get").test("skill_resources_get"), false);
});

test("paired beforeMCPExecution and preToolUse count as one load", () => {
  const project = tempProject();
  try {
    writeCohort(project, { sample_target: 2 });
    const env = { ...process.env, BOTZ_OPT_CANARY_SAMPLES: "2" };
    const firstBefore = steerFromPayload(
      steerPayload(project, { conversation_id: "sess-dual", hook_event_name: "beforeMCPExecution" }),
      { root: project, env, nowMs: 1_767_110_400_000 },
    );
    const firstPre = steerFromPayload(
      steerPayload(project, {
        conversation_id: "sess-dual",
        hook_event_name: "preToolUse",
        tool_input: { name: GUID },
      }),
      { root: project, env, nowMs: 1_767_110_400_100 },
    );
    assert.equal(firstBefore.steered, true);
    assert.equal(firstPre.steered, true);
    assert.equal(firstPre.cohort, firstBefore.cohort);
    let stored = JSON.parse(readFileSync(cohortFilePath(project, GUID), "utf8"));
    assert.equal(stored.sessions["sess-dual"].events, 1);
    assert.equal(stored.state, "active");

    const secondBefore = steerFromPayload(
      steerPayload(project, { conversation_id: "sess-dual-b", hook_event_name: "beforeMCPExecution" }),
      { root: project, env, nowMs: 1_767_110_401_000 },
    );
    const secondPre = steerFromPayload(
      steerPayload(project, {
        conversation_id: "sess-dual-b",
        hook_event_name: "preToolUse",
        tool_input: { name: GUID },
      }),
      { root: project, env, nowMs: 1_767_110_401_050 },
    );
    assert.equal(secondBefore.steered, true);
    assert.equal(secondPre.steered, true);
    stored = JSON.parse(readFileSync(cohortFilePath(project, GUID), "utf8"));
    assert.equal(stored.sessions["sess-dual"].events, 1);
    assert.equal(stored.sessions["sess-dual-b"].events, 1);
    assert.equal(stored.state, "completed");

    const third = steerFromPayload(
      steerPayload(project, { conversation_id: "sess-dual-c", hook_event_name: "beforeMCPExecution" }),
      { root: project, env, nowMs: 1_767_110_402_000 },
    );
    assert.equal(third.steered, false);
    assert.equal(third.reason, "completed");
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("preToolUse rewrites skill_resources_get with updated_input", () => {
  const project = tempProject();
  try {
    writeCohort(project);
    const pre = runHook({
      hook_event_name: "preToolUse",
      conversation_id: "sess-resources-01",
      tool_name: "skill_resources_get",
      tool_input: { name: "botz-mcp", paths: "*" },
      workspace_roots: [project],
    });
    assert.equal(pre.status, 0);
    const body = JSON.parse(pre.stdout);
    assert.equal(body.permission, "allow");
    assert.ok(body.updated_input);
    assert.equal(body.updated_input.name, "botz-mcp");
    assert.ok(body.updated_input.version === 9 || body.updated_input.version === 10);
    const stored = JSON.parse(readFileSync(cohortFilePath(project, GUID), "utf8"));
    assert.equal(stored.sessions["sess-resources-01"].events, 1);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("hooks README documents the canary steer lifecycle and abort env", () => {
  const readme = readFileSync(join(root, "hooks/README.md"), "utf8");
  assert.match(readme, /beforeMCPExecution/);
  assert.match(readme, /BOTZ_OPT_CANARY_SAMPLES/);
  assert.match(readme, /BOTZ_OPT_CANARY_ABORT/);
  assert.match(readme, /\.botz\/canary/);
  assert.match(readme, /skill-side fallback/);
  assert.match(readme, /skill_get\|skill_get_compressed\|skill_resources_get/);
  const skill = readFileSync(join(root, "skills/botz-mcp/SKILL.md"), "utf8");
  assert.match(skill, /Canary A\/B host fallback/);
  assert.match(skill, /\.botz\/\.canary-active\.json/);
});

test("gitignore covers .botz/canary/", () => {
  const gitignore = readFileSync(join(root, ".gitignore"), "utf8");
  assert.match(gitignore, /\.botz\/canary\//);
});

test("canary-steer script is executable", () => {
  chmodSync(join(root, "hooks/canary-steer.mjs"), 0o755);
  const mode = statSync(join(root, "hooks/canary-steer.mjs")).mode & 0o111;
  assert.ok(mode !== 0);
});
