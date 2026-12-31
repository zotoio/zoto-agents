import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assignCohort,
  cohortFilePath,
  hashSessionId,
  steerFromPayload,
} from "../hooks/canary-lib.mjs";

const isolatedUserLogs = mkdtempSync(join(tmpdir(), "botz-cohort-user-logs-"));
process.env.BOTZ_USER_LOG_DIR = isolatedUserLogs;

const GUID = "e15acdf95d3e485a93845e01468bb679";

function tempProject() {
  return mkdtempSync(join(tmpdir(), "botz-cohort-"));
}

function writeCohort(project) {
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
  };
  writeFileSync(cohortFilePath(project, GUID), `${JSON.stringify(doc, null, 2)}\n`, { mode: 0o600 });
}

function payload(project, sessionId) {
  return {
    hook_event_name: "beforeMCPExecution",
    conversation_id: sessionId,
    tool_name: "skill_get_compressed",
    tool_input: JSON.stringify({ name: "botz-mcp" }),
    workspace_roots: [project],
  };
}

test("cohort assignment is session-sticky and hash-mod-2 deterministic", () => {
  const project = tempProject();
  try {
    writeCohort(project);
    const sessionId = "sess-sticky-01";
    const expected = (hashSessionId(sessionId) % 2 === 0) ? "live" : "canary";
    assert.equal(assignCohort(sessionId), expected);
    const first = steerFromPayload(payload(project, sessionId), { root: project });
    assert.equal(first.cohort, expected);
    for (let i = 0; i < 8; i += 1) {
      const again = steerFromPayload(payload(project, sessionId), { root: project });
      assert.equal(again.cohort, expected);
    }
    const stored = JSON.parse(readFileSync(cohortFilePath(project, GUID), "utf8"));
    assert.equal(stored.sessions[sessionId].cohort, expected);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});

test("live and canary sessions do not observe each other's assignment", () => {
  const project = tempProject();
  try {
    writeCohort(project);
    let liveId = null;
    let canaryId = null;
    for (let i = 0; i < 40 && (!liveId || !canaryId); i += 1) {
      const sid = `sess-split-${i}`;
      const cohort = assignCohort(sid);
      if (cohort === "live" && !liveId) liveId = sid;
      if (cohort === "canary" && !canaryId) canaryId = sid;
    }
    assert.ok(liveId && canaryId);
    const live = steerFromPayload(payload(project, liveId), { root: project });
    const canary = steerFromPayload(payload(project, canaryId), { root: project });
    assert.equal(live.cohort, "live");
    assert.equal(canary.cohort, "canary");
    const stored = JSON.parse(readFileSync(cohortFilePath(project, GUID), "utf8"));
    assert.equal(stored.sessions[liveId].cohort, "live");
    assert.equal(stored.sessions[canaryId].cohort, "canary");
    assert.notEqual(stored.sessions[liveId].cohort, stored.sessions[canaryId].cohort);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});
