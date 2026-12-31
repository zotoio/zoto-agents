/**
 * Shared advisory-nudge helpers for sessionStart / sessionEnd hooks.
 *
 * Notices are user-visible and never start generate. Default path reads
 * local traces only. Steering `nudge_enable` is honoured when a steering
 * file exists; missing files default to enabled.
 */
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  FILE_MODE,
  epochSeconds,
  projectRoot,
  readSessionEvents,
  resolveSessionId,
} from "./trace-lib.mjs";
import { ensurePrivateDir, readLocalTraces, userTraceFilePath } from "./sink-lib.mjs";

export const DEFAULT_LOADS = 5;
export const DEFAULT_WEEKLY = 15;
export const DEFAULT_DEBOUNCE_HOURS = 48;
export const ROLLUP_TTL_MS = 15 * 60 * 1000;
export const WEEK_SECONDS = 7 * 24 * 3600;

const LOAD_TOOLS = new Set([
  "skill_get",
  "skill_get_compressed",
  "skill_resource_get",
  "skill_resources_get",
  "skill_install",
]);

function truthy(value) {
  return String(value || "").toLowerCase() === "true";
}

function intEnv(env, key, fallback) {
  const n = Number(env[key]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function nudgeLoadsThreshold(env = process.env) {
  return intEnv(env, "BOTZ_OPT_NUDGE_LOADS", DEFAULT_LOADS);
}

export function nudgeWeeklyThreshold(env = process.env) {
  return intEnv(env, "BOTZ_OPT_NUDGE_WEEKLY", DEFAULT_WEEKLY);
}

export function nudgeDebounceHours(env = process.env) {
  return intEnv(env, "BOTZ_OPT_NUDGE_DEBOUNCE_HOURS", DEFAULT_DEBOUNCE_HOURS);
}

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    const doc = JSON.parse(readFileSync(path, "utf8"));
    return doc && typeof doc === "object" ? doc : null;
  } catch {
    return null;
  }
}

function writePrivateJson(path, doc) {
  ensurePrivateDir(dirname(path));
  writeFileSync(path, `${JSON.stringify(doc)}\n`, { mode: FILE_MODE });
  chmodSync(path, FILE_MODE);
}

export function nudgesPath(root) {
  return join(root, ".botz", "nudges.json");
}

export function rollupPath(root) {
  return join(root, ".botz", "nudges-rollup.json");
}

export function pendingPath(root) {
  return join(root, ".botz", "nudges-pending.json");
}

function steeringPaths(root, env) {
  const override = String(env.BOTZ_OPT_STEERING_PATH || "").trim();
  if (override) return [resolve(override)];
  const home = String(env.HOME || env.USERPROFILE || homedir() || "").trim() || homedir();
  return [
    join(home, ".botz", "optimize-steering.json"),
    join(root, ".botz", "optimize-steering.json"),
  ];
}

/** Project steering overrides user. Missing / invalid files leave nudges enabled. */
export function steeringNudgeEnabled(root, env = process.env) {
  let enabled = true;
  for (const path of steeringPaths(root, env)) {
    const doc = readJson(path);
    if (!doc) continue;
    if (doc.nudge_enable === false) enabled = false;
    if (doc.nudge_enable === true) enabled = true;
  }
  return enabled;
}

export function nudgesDisabled(root, env = process.env) {
  if (truthy(env.BOTZ_OPT_NUDGE_DISABLED)) return true;
  const policy = readJson(join(root, ".botz", "policy.json"));
  if (policy && policy.optimise_nudges === false) return true;
  if (!steeringNudgeEnabled(root, env)) return true;
  return false;
}

export function isSkillLoad(event) {
  return LOAD_TOOLS.has(String(event && event.tool || ""));
}

export function skillKey(event) {
  if (event && event.skill_guid) return String(event.skill_guid);
  if (event && event.skill_name) return String(event.skill_name);
  return null;
}

export function aggregateLoads(events) {
  const skills = {};
  for (const event of events || []) {
    if (!isSkillLoad(event)) continue;
    const key = skillKey(event);
    if (!key) continue;
    const row = skills[key] || {
      skill_guid: event.skill_guid ? String(event.skill_guid) : key,
      skill_name: event.skill_name ? String(event.skill_name) : key,
      loads: 0,
      tokens: 0,
      wall: 0,
    };
    row.loads += 1;
    row.tokens += Number(event.tokens_total) || 0;
    row.wall += Number(event.wall_ms) || 0;
    if (event.skill_name) row.skill_name = String(event.skill_name);
    skills[key] = row;
  }
  return skills;
}

export function formatSessionEndNotice(row) {
  const name = row.skill_name || row.skill_guid;
  return (
    `You used \`${name}\` ${row.loads} times this session, costing about ${row.tokens} tokens ` +
    `and ${row.wall} ms. Run \`/z-botz-optimize ${name}\` to measure that cost and ` +
    `(after you confirm) consider an eval-proven cheaper version at equal or higher quality.`
  );
}

export function formatSessionStartNotice(row) {
  const name = row.skill_name || row.skill_guid;
  return (
    `You used \`${name}\` ${row.loads} times in the last 7 days, costing about ${row.tokens} tokens ` +
    `and ${row.wall} ms. Run \`/z-botz-optimize ${name}\` to measure that cost and ` +
    `(after you confirm) consider an eval-proven cheaper version at equal or higher quality.`
  );
}

export function noticeResponse(messages) {
  if (!messages.length) return {};
  const user_message = messages.join("\n");
  return {
    user_message,
    additional_context:
      `${user_message}\nThis nudge is advisory only. Do not start skill_evolve, ` +
      `skill_fork, or skill_request. Wait for the user to run /z-botz-optimize and confirm.`,
  };
}

export function readNudges(root) {
  return readJson(nudgesPath(root)) || {};
}

export function recordNudge(root, guid, nowSec = epochSeconds()) {
  const doc = readNudges(root);
  const prev = doc[guid] && typeof doc[guid] === "object" ? doc[guid] : {};
  doc[guid] = {
    last_nudge_at: nowSec,
    times_nudged: (Number(prev.times_nudged) || 0) + 1,
  };
  try {
    writePrivateJson(nudgesPath(root), doc);
  } catch {
    // fail open
  }
  return doc[guid];
}

export function isDebounced(root, guid, env = process.env, nowSec = epochSeconds()) {
  const row = readNudges(root)[guid];
  if (!row || !Number.isFinite(Number(row.last_nudge_at))) return false;
  const windowSec = nudgeDebounceHours(env) * 3600;
  return nowSec - Number(row.last_nudge_at) < windowSec;
}

function sessionEvents(root, sessionId, env) {
  const project = readSessionEvents(root, sessionId);
  if (project.length) return project;
  try {
    const local = readLocalTraces({ root, sessionId, env });
    if (local.events && local.events.length) return local.events;
  } catch {
    // fall through
  }
  try {
    const userFile = userTraceFilePath(root, sessionId, env);
    if (!existsSync(userFile)) return [];
    const events = [];
    for (const line of readFileSync(userFile, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        events.push(JSON.parse(line));
      } catch {
        // skip
      }
    }
    return events;
  } catch {
    return [];
  }
}

function overThreshold(skills, threshold) {
  return Object.values(skills)
    .filter((row) => row.loads >= threshold)
    .sort((a, b) => b.loads - a.loads || b.tokens - a.tokens);
}

function writePending(root, messages) {
  try {
    writePrivateJson(pendingPath(root), { messages, written_at: epochSeconds() });
  } catch {
    // fail open
  }
}

export function takePending(root) {
  const path = pendingPath(root);
  const doc = readJson(path);
  const messages = doc && Array.isArray(doc.messages) ? doc.messages.filter(Boolean) : [];
  try {
    if (existsSync(path)) writePrivateJson(path, { messages: [], written_at: epochSeconds() });
  } catch {
    // fail open
  }
  return messages;
}

export function runSessionEndNudge(payload = {}, opts = {}) {
  const env = opts.env || process.env;
  const root = opts.root || projectRoot(payload, env);
  if (nudgesDisabled(root, env)) return {};
  const sessionId = resolveSessionId(payload, root, env);
  const skills = aggregateLoads(sessionEvents(root, sessionId, env));
  const hits = overThreshold(skills, nudgeLoadsThreshold(env));
  if (!hits.length) return {};
  const nowSec = epochSeconds(opts.nowMs);
  const messages = [];
  for (const row of hits) {
    // AUTOMATION-HOOK: when CRUX user memories include an auto-optimise
    // trust level for this skill guid, skip the advisory nudge and go
    // straight to confirmation. Nudges still never auto-start generate.
    messages.push(formatSessionEndNotice(row));
    recordNudge(root, row.skill_guid, nowSec);
  }
  writePending(root, messages);
  return noticeResponse(messages);
}

function weeklyEvents(root, env, nowMs) {
  const local = readLocalTraces({ root, env });
  const cutoff = nowMs / 1000 - WEEK_SECONDS;
  return (local.events || []).filter((event) => Number(event.ts) >= cutoff);
}

export function loadWeeklyRollup(root, env = process.env, nowMs = Date.now()) {
  const cached = readJson(rollupPath(root));
  if (
    cached &&
    Number.isFinite(Number(cached.computed_at_ms)) &&
    nowMs - Number(cached.computed_at_ms) < ROLLUP_TTL_MS &&
    cached.skills &&
    typeof cached.skills === "object"
  ) {
    return cached.skills;
  }
  const skills = aggregateLoads(weeklyEvents(root, env, nowMs));
  try {
    writePrivateJson(rollupPath(root), {
      computed_at_ms: nowMs,
      window_days: 7,
      source: "local",
      metrics_session_report: "local_only",
      skills,
    });
  } catch {
    // fail open
  }
  return skills;
}

export function runSessionStartNudge(payload = {}, opts = {}) {
  const env = opts.env || process.env;
  const root = opts.root || projectRoot(payload, env);
  if (nudgesDisabled(root, env)) return {};
  const nowMs = opts.nowMs || Date.now();
  const nowSec = epochSeconds(nowMs);
  const messages = takePending(root);
  const skills = loadWeeklyRollup(root, env, nowMs);
  const hits = overThreshold(skills, nudgeWeeklyThreshold(env));
  for (const row of hits) {
    if (isDebounced(root, row.skill_guid, env, nowSec)) continue;
    // AUTOMATION-HOOK: when CRUX user memories include an auto-optimise
    // trust level for this skill guid, skip the advisory nudge and go
    // straight to confirmation. Nudges still never auto-start generate.
    messages.push(formatSessionStartNotice(row));
    recordNudge(root, row.skill_guid, nowSec);
  }
  return noticeResponse(messages);
}
