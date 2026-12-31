/**
 * Canary A/B session orchestration for the Botz Skills plugin.
 *
 * After paired-eval passes and the user opts in, the optimisation workflow
 * writes `.botz/canary/<guid>.json`. This module never creates that file.
 * The beforeMCPExecution hook assigns a deterministic 50/50 session cohort,
 * rewrites skill-load args, and stashes the assignment for the trace recorder.
 *
 * Fail open for the user session. Never steer skill_feedback / skill_request /
 * skill_promote. Never auto-create a cohort file.
 */
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  FILE_MODE,
  epochSeconds,
  parseMaybeJson,
  projectRoot,
  resolveSessionId,
} from "./trace-lib.mjs";
import { ensurePrivateDir } from "./sink-lib.mjs";

export const STEER_TOOLS = new Set([
  "skill_get",
  "skill_get_compressed",
  "skill_resources_get",
]);
export const DEFAULT_SAMPLE_TARGET = 20;
export const COHORT_STATES = new Set(["active", "completed", "aborted"]);
export const COHORTS = new Set(["live", "canary"]);
/** Cursor fires both beforeMCPExecution and preToolUse for one MCP skill load. */
export const PAIRED_HOOK_EVENTS = new Set(["beforeMCPExecution", "preToolUse"]);
export const DUAL_EVENT_WINDOW_MS = 5000;

const GUID_FILE_RE = /^[A-Za-z0-9._-]+\.json$/;

export function canaryDir(root) {
  return join(root, ".botz", "canary");
}

export function cohortFilePath(root, guid) {
  return join(canaryDir(root), `${sanitizeGuid(guid)}.json`);
}

export function eventsLogPath(root, guid) {
  return join(canaryDir(root), `${sanitizeGuid(guid)}.events.jsonl`);
}

export function canaryActivePath(root) {
  return join(root, ".botz", ".canary-active.json");
}

export function sanitizeGuid(raw) {
  const text = String(raw || "").trim();
  const cleaned = text.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 128);
  return cleaned || "unknown";
}

/**
 * Cheap deterministic hash of a session id. SHA-256 is stable across Node
 * versions; the first 32 bits feed the spec's `hash(session_id) % 2` split.
 */
export function hashSessionId(sessionId) {
  const digest = createHash("sha256").update(String(sessionId || ""), "utf8").digest();
  return digest.readUInt32BE(0);
}

export function assignCohort(sessionId) {
  return (hashSessionId(sessionId) % 2 === 0) ? "live" : "canary";
}

export function sampleTarget(doc, env = process.env) {
  const fromEnv = Number(env.BOTZ_OPT_CANARY_SAMPLES);
  if (Number.isFinite(fromEnv) && fromEnv > 0) return Math.floor(fromEnv);
  const fromDoc = Number(doc && doc.sample_target);
  if (Number.isFinite(fromDoc) && fromDoc > 0) return Math.floor(fromDoc);
  return DEFAULT_SAMPLE_TARGET;
}

export function abortGuid(env = process.env) {
  const raw = String(env.BOTZ_OPT_CANARY_ABORT || "").trim();
  return raw || null;
}

export function normalizeToolName(raw) {
  let name = String(raw || "").trim();
  if (name.toLowerCase().startsWith("mcp:")) {
    name = name.slice(4).trim();
  }
  const parts = name.split(/[:/]/);
  name = parts[parts.length - 1] || name;
  const underscored = name.replace(/^mcp[_-]?/i, "");
  for (const tool of STEER_TOOLS) {
    if (name === tool || underscored === tool || name.endsWith(`_${tool}`) || name.endsWith(`.${tool}`)) {
      return tool;
    }
  }
  return name;
}

export function isSteerTool(toolName) {
  return STEER_TOOLS.has(normalizeToolName(toolName));
}

function asObject(value) {
  const parsed = parseMaybeJson(value);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return { ...parsed };
  return {};
}

export function parseToolArgs(payload = {}) {
  return asObject(payload.tool_input ?? payload.args ?? payload.arguments ?? {});
}

function skillRefFromArgs(args) {
  const guid = args.guid || args.id || args.skill_guid || null;
  const name = args.name || args.skill_name || null;
  return {
    guid: guid == null ? null : String(guid),
    name: name == null ? null : String(name),
  };
}

function nameCandidates(name) {
  if (!name) return [];
  const text = String(name).trim();
  const out = [text];
  const at = text.lastIndexOf("@");
  if (at > 0) {
    out.push(text.slice(0, at));
    out.push(text.slice(at + 1));
  }
  return out.filter(Boolean);
}

export function validateCohortDoc(doc) {
  const errors = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return ["cohort file must be an object"];
  }
  if (typeof doc.skill_guid !== "string" || !doc.skill_guid.trim()) {
    errors.push("skill_guid must be a non-empty string");
  }
  if (!Number.isInteger(doc.live_version) || doc.live_version < 1) {
    errors.push("live_version must be an integer >= 1");
  }
  if (!Number.isInteger(doc.canary_version) || doc.canary_version < 1) {
    errors.push("canary_version must be an integer >= 1");
  }
  if (typeof doc.started_at !== "number" || !Number.isFinite(doc.started_at)) {
    errors.push("started_at must be a unix timestamp number");
  }
  if (doc.sample_target != null && (!Number.isInteger(doc.sample_target) || doc.sample_target < 1)) {
    errors.push("sample_target must be an integer >= 1");
  }
  if (!COHORT_STATES.has(doc.state)) {
    errors.push("state must be active|completed|aborted");
  }
  if (!doc.sessions || typeof doc.sessions !== "object" || Array.isArray(doc.sessions)) {
    errors.push("sessions must be an object");
  } else {
    for (const [sid, row] of Object.entries(doc.sessions)) {
      if (!row || typeof row !== "object") {
        errors.push(`sessions.${sid} must be an object`);
        continue;
      }
      if (!COHORTS.has(row.cohort)) errors.push(`sessions.${sid}.cohort must be live|canary`);
      if (typeof row.assigned_at !== "number") errors.push(`sessions.${sid}.assigned_at must be a number`);
      if (!Number.isInteger(row.events) || row.events < 0) {
        errors.push(`sessions.${sid}.events must be an integer >= 0`);
      }
    }
  }
  return errors;
}

function readJsonFile(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function writePrivateJson(path, value) {
  const dir = join(path, "..");
  ensurePrivateDir(dir);
  const tmp = `${path}.${process.pid}.tmp`;
  const body = `${JSON.stringify(value, null, 2)}\n`;
  writeFileSync(tmp, body, { mode: FILE_MODE });
  chmodSync(tmp, FILE_MODE);
  renameSync(tmp, path);
  chmodSync(path, FILE_MODE);
}

function appendPrivateLine(path, line) {
  ensurePrivateDir(join(path, ".."));
  const existed = existsSync(path);
  writeFileSync(path, existed ? `${readFileSync(path, "utf8")}${line}\n` : `${line}\n`, {
    mode: FILE_MODE,
  });
  chmodSync(path, FILE_MODE);
}

export function loadCohortFile(root, guid) {
  const path = cohortFilePath(root, guid);
  const doc = readJsonFile(path);
  if (!doc) return null;
  return { path, doc };
}

export function listCohortFiles(root) {
  const dir = canaryDir(root);
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    if (!GUID_FILE_RE.test(name) || name.endsWith(".events.jsonl")) continue;
    if (name.includes(".events.")) continue;
    const path = join(dir, name);
    const doc = readJsonFile(path);
    if (!doc || typeof doc !== "object") continue;
    out.push({ path, doc, guid: String(doc.skill_guid || name.replace(/\.json$/, "")) });
  }
  return out;
}

function cohortMatchesRef(doc, ref) {
  const guid = String(doc.skill_guid || "");
  const skillName = doc.skill_name ? String(doc.skill_name) : "";
  const needles = [];
  if (ref.guid) needles.push(ref.guid);
  needles.push(...nameCandidates(ref.name));
  for (const needle of needles) {
    if (!needle) continue;
    if (needle === guid) return true;
    if (skillName && needle === skillName) return true;
    if (guid.startsWith(needle) && needle.length >= 8) return true;
    if (skillName && needle.startsWith(`${skillName}@`)) return true;
  }
  return false;
}

export function findCohortForArgs(root, args) {
  const ref = skillRefFromArgs(args);
  if (ref.guid) {
    const direct = loadCohortFile(root, ref.guid);
    if (direct) return direct;
  }
  if (ref.name) {
    const asGuid = loadCohortFile(root, ref.name);
    if (asGuid) return asGuid;
    for (const candidate of nameCandidates(ref.name)) {
      const hit = loadCohortFile(root, candidate);
      if (hit) return hit;
    }
  }
  for (const item of listCohortFiles(root)) {
    if (cohortMatchesRef(item.doc, ref)) return { path: item.path, doc: item.doc };
  }
  return null;
}

export function totalEvents(doc) {
  let sum = 0;
  const sessions = doc && doc.sessions && typeof doc.sessions === "object" ? doc.sessions : {};
  for (const row of Object.values(sessions)) {
    sum += Number(row && row.events) || 0;
  }
  return sum;
}

export function rewriteSkillArgs(tool, args, doc, cohort) {
  const next = { ...args };
  const liveVersion = Number(doc.live_version);
  const canaryVersion = Number(doc.canary_version);
  if (cohort === "canary") {
    if (tool === "skill_resources_get") {
      next.version = canaryVersion;
      delete next.canary;
    } else {
      next.canary = true;
      delete next.version;
    }
  } else {
    next.version = liveVersion;
    if (tool !== "skill_resources_get") next.canary = false;
  }
  return next;
}

function persistCohort(path, doc) {
  writePrivateJson(path, doc);
}

function writeAssignmentEvent(root, guid, sessionId, cohort, eventCount, nowMs) {
  const line = JSON.stringify({
    ts: epochSeconds(nowMs),
    session_id: sessionId,
    cohort,
    event_count: eventCount,
  });
  appendPrivateLine(eventsLogPath(root, guid), line);
}

export function readCanaryActive(root) {
  return readJsonFile(canaryActivePath(root));
}

export function stashCanaryActive(root, sessionId, guid, assignment, nowMs = Date.now(), lastCount = undefined) {
  const path = canaryActivePath(root);
  const current = readCanaryActive(root) || {};
  const sameSession = current.session_id === sessionId;
  const assignments = sameSession && current.assignments && typeof current.assignments === "object"
    ? { ...current.assignments }
    : {};
  assignments[guid] = assignment;
  if (assignment.skill_name) assignments[assignment.skill_name] = assignment;
  const next = {
    session_id: sessionId,
    updated_at: epochSeconds(nowMs),
    assignments,
  };
  const lastCounts = current.last_counts && typeof current.last_counts === "object"
    ? { ...current.last_counts }
    : {};
  if (lastCount !== undefined) {
    lastCounts[sessionId] = lastCount;
    next.last_count = lastCount;
  } else if (sameSession && current.last_count) {
    next.last_count = current.last_count;
  }
  if (Object.keys(lastCounts).length) next.last_counts = lastCounts;
  writePrivateJson(path, next);
}

/**
 * True when this fire is the second Cursor event of the same skill load.
 * beforeMCPExecution and preToolUse both invoke canary-steer; counting both
 * would reach sample_target after half the intended loads.
 */
export function isPairedSecondFire(lastCount, { sessionId, guid, tool, eventName, nowMs } = {}) {
  if (!lastCount || lastCount.paired) return false;
  if (String(lastCount.session_id || "") !== String(sessionId || "")) return false;
  if (String(lastCount.guid || "") !== String(guid || "")) return false;
  if (String(lastCount.tool || "") !== String(tool || "")) return false;
  const lastEvent = String(lastCount.event || "");
  const current = String(eventName || "");
  if (!PAIRED_HOOK_EVENTS.has(lastEvent) || !PAIRED_HOOK_EVENTS.has(current)) return false;
  if (lastEvent === current) return false;
  const age = Number(nowMs) - Number(lastCount.at_ms);
  return Number.isFinite(age) && age >= 0 && age <= DUAL_EVENT_WINDOW_MS;
}

export function clearCanaryActive(root) {
  const path = canaryActivePath(root);
  try {
    if (existsSync(path)) unlinkSync(path);
  } catch {
    // fail open
  }
}

export function lookupActiveCohort(root, { sessionId, skillGuid, skillName } = {}) {
  const stash = readCanaryActive(root);
  if (!stash || !stash.assignments || typeof stash.assignments !== "object") return null;
  if (sessionId && stash.session_id && stash.session_id !== sessionId) return null;
  const keys = [];
  if (skillGuid) keys.push(String(skillGuid));
  if (skillName) keys.push(...nameCandidates(skillName));
  for (const key of keys) {
    const hit = stash.assignments[key];
    if (hit && COHORTS.has(hit.cohort)) return hit.cohort;
  }
  const values = Object.values(stash.assignments).filter((row) => row && COHORTS.has(row.cohort));
  const unique = new Set(values.map((row) => `${row.skill_guid || ""}:${row.cohort}`));
  if (unique.size === 1) return values[0].cohort;
  return null;
}

function matchesAbort(doc, env) {
  const target = abortGuid(env);
  if (!target) return false;
  if (target === String(doc.skill_guid)) return true;
  if (doc.skill_name && target === String(doc.skill_name)) return true;
  return false;
}

/**
 * Apply abort / auto-stop, assign or reuse a session cohort, rewrite args.
 * Never creates a cohort file. Returns a result the hook and tests share.
 */
export function steerFromPayload(payload = {}, opts = {}) {
  const env = opts.env || process.env;
  const root = opts.root || projectRoot(payload, env);
  const nowMs = opts.nowMs || Date.now();
  const tool = normalizeToolName(payload.tool_name || payload.tool || "");
  const args = parseToolArgs(payload);
  const idle = {
    steered: false,
    permission: "allow",
    rewrittenArgs: null,
    cohort: null,
    guid: null,
    reason: "inert",
    tool,
    args,
  };

  if (!isSteerTool(tool)) {
    return { ...idle, reason: "not_a_skill_load" };
  }

  const found = findCohortForArgs(root, args);
  if (!found) {
    return { ...idle, reason: "no_cohort_file" };
  }

  const doc = found.doc;
  const guid = String(doc.skill_guid || "");
  const schemaErrors = validateCohortDoc({
    sample_target: DEFAULT_SAMPLE_TARGET,
    sessions: {},
    ...doc,
  });
  if (schemaErrors.length) {
    return { ...idle, guid, reason: "invalid_cohort_file" };
  }

  if (matchesAbort(doc, env) && doc.state !== "aborted") {
    doc.state = "aborted";
    persistCohort(found.path, doc);
  }

  if (doc.state === "aborted") {
    return { ...idle, guid, reason: "aborted" };
  }

  const sessionId = resolveSessionId(payload, root, env);
  const eventName = String(payload.hook_event_name || payload.hookEventName || "");
  const stash = readCanaryActive(root);
  const lastCount = (stash && stash.last_counts && stash.last_counts[sessionId])
    || (stash && stash.session_id === sessionId ? stash.last_count : null)
    || null;
  const pairedSecond = isPairedSecondFire(lastCount, {
    sessionId,
    guid,
    tool,
    eventName,
    nowMs,
  });

  const target = sampleTarget(doc, env);
  if (doc.state === "completed" || totalEvents(doc) >= target) {
    if (doc.state === "active") {
      doc.state = "completed";
      persistCohort(found.path, doc);
    }
    // The load that reached sample_target may still need the paired rewrite
    // event (preToolUse.updated_input) after the counting event completed.
    if (!pairedSecond) {
      return { ...idle, guid, reason: "completed" };
    }
  }

  if (doc.state !== "active" && !pairedSecond) {
    return { ...idle, guid, reason: `state_${doc.state}` };
  }

  if (!doc.sessions || typeof doc.sessions !== "object") doc.sessions = {};
  let row = doc.sessions[sessionId];
  const firstAssignment = !row;
  if (!row) {
    row = {
      cohort: assignCohort(sessionId),
      assigned_at: epochSeconds(nowMs),
      events: 0,
    };
    doc.sessions[sessionId] = row;
  } else if (!COHORTS.has(row.cohort)) {
    row.cohort = assignCohort(sessionId);
  }

  if (!pairedSecond) {
    row.events = (Number(row.events) || 0) + 1;
  }
  const rewrittenArgs = rewriteSkillArgs(tool, args, doc, row.cohort);
  const eventsNow = totalEvents(doc);
  if (eventsNow >= target) {
    doc.state = "completed";
  }
  persistCohort(found.path, doc);

  if (firstAssignment) {
    writeAssignmentEvent(root, guid, sessionId, row.cohort, eventsNow, nowMs);
  }

  const nextLastCount = pairedSecond
    ? { ...lastCount, paired: true }
    : {
      session_id: sessionId,
      guid,
      tool,
      event: eventName,
      at_ms: nowMs,
      paired: false,
    };

  stashCanaryActive(root, sessionId, guid, {
    cohort: row.cohort,
    skill_guid: guid,
    skill_name: doc.skill_name || args.name || null,
    live_version: doc.live_version,
    canary_version: doc.canary_version,
    rewritten: rewrittenArgs,
  }, nowMs, nextLastCount);

  return {
    steered: true,
    permission: "allow",
    rewrittenArgs,
    cohort: row.cohort,
    guid,
    reason: firstAssignment ? "assigned" : "reused",
    tool,
    args,
    session_id: sessionId,
    state: doc.state,
    event_count: eventsNow,
  };
}

export function hookResponse(result, payload = {}) {
  const eventName = String(payload.hook_event_name || payload.hookEventName || "");
  const body = { permission: "allow" };
  // Cursor beforeMCPExecution is a permission gate (permission / user_message /
  // agent_message). Extra fields can fail schema validation and block the call.
  // preToolUse is the rewrite-capable event and accepts updated_input.
  if (
    result
    && result.steered
    && result.rewrittenArgs
    && eventName === "preToolUse"
  ) {
    body.updated_input = result.rewrittenArgs;
  }
  return body;
}
