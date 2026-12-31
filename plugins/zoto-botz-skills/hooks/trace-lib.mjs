/**
 * Shared local-trace helpers for the Botz Skills plugin.
 *
 * Default capture is local-only: project `.botz/traces/` plus the durable
 * user-dir store from sink-lib.mjs. This module never opens a network socket.
 * Remote flush and OTEL export live in sink-lib and stay off unless the
 * signed-credential gate passes.
 */
import { randomBytes, randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  openSync,
  writeSync,
  closeSync,
  readdirSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  applyRetention,
  ensurePrivateDir,
  maybeRemoteFlush as maybeRemoteFlushAsync,
  remoteIngestOptedIn as remoteIngestOptedInFromSink,
  retentionDays,
  signedCredentialGatePasses as signedCredentialGatePassesFromSink,
  userLogDir,
  userLogRoot,
  userTraceFilePath,
} from "./sink-lib.mjs";

export {
  callerHasRemoteAccess,
  classifyPresentedCredentials,
  listUserProjectLogs,
  maybeExportOtel,
  maybeRemoteFlush as maybeRemoteFlushAsync,
  otelEndpoint,
  probeEndpoint,
  projectId,
  readLocalTraces,
  remoteWriteAllowed,
  selectSinks,
  traceStreamEnabled,
  userLogDir,
  userLogRoot,
  userTraceFilePath,
} from "./sink-lib.mjs";

export const EVENT_MAX_BYTES = 4 * 1024;
export const SESSION_MAX_BYTES = 2 * 1024 * 1024;
export const SUMMARY_MAX_CHARS = 160;
export const FILE_MODE = 0o600;
export const DIR_MODE = 0o700;

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const SECRET_KEY_RE = /secret|password|token|key|authorization/i;

/** Patterns that must match or strictly exceed server safety/guards.py redact rules. */
export const SECRET_VALUE_PATTERNS = [
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{8,}\b/g,
  /\bcrsr_[A-Za-z0-9_-]{20,}\b/g,
  /\bbzt_[A-Za-z0-9_-]{8,}\b/g,
  /\bbzp_[A-Za-z0-9_-]{8,}\b/g,
  /\bBearer\s+[A-Za-z0-9._\-+=/]+/gi,
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g,
  /\b(password|secret|api_key|apikey|access_token|client_secret)\s*([:=])\s*(['"]?)([^\s'"\n]{8,})\3/gi,
];

const LEAK_SCAN_PATTERNS = [
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{8,}\b/,
  /\bcrsr_[A-Za-z0-9_-]{20,}\b/,
  /\bbzt_[A-Za-z0-9_-]{8,}\b/,
  /\bbzp_[A-Za-z0-9_-]{8,}\b/,
  /\bBearer\s+[A-Za-z0-9._\-+=/]{8,}/i,
  /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/,
  /\b(password|secret|api_key|apikey|access_token|client_secret)\s*[:=]\s*\S{8,}/i,
];

export function eventMaxBytes(env = process.env) {
  const n = Number(env.BOTZ_TRACE_EVENT_MAX_BYTES);
  return Number.isFinite(n) && n > 0 ? n : EVENT_MAX_BYTES;
}

export function sessionMaxBytes(env = process.env) {
  const n = Number(env.BOTZ_TRACE_SESSION_MAX_BYTES);
  return Number.isFinite(n) && n > 0 ? n : SESSION_MAX_BYTES;
}

export function tracingDisabled(root, env = process.env) {
  if (String(env.BOTZ_PLUGIN_TRACE_DISABLED || "").toLowerCase() === "true") {
    return true;
  }
  const policyPath = join(root, ".botz", "policy.json");
  if (!existsSync(policyPath)) return false;
  try {
    const policy = JSON.parse(readFileSync(policyPath, "utf8"));
    if (!policy || typeof policy !== "object") return false;
    if (policy.trace === false || policy.tracing === false) return true;
    if (policy.plugin_trace === false || policy.plugin_trace_disabled === true) {
      return true;
    }
    if (policy.tracing && typeof policy.tracing === "object" && policy.tracing.enabled === false) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function projectRoot(payload = {}, env = process.env) {
  const roots = payload.workspace_roots;
  if (Array.isArray(roots) && typeof roots[0] === "string" && roots[0]) {
    return resolve(roots[0]);
  }
  if (typeof payload.cwd === "string" && payload.cwd) return resolve(payload.cwd);
  if (typeof env.CURSOR_PROJECT_DIR === "string" && env.CURSOR_PROJECT_DIR) {
    return resolve(env.CURSOR_PROJECT_DIR);
  }
  return resolve(process.cwd());
}

export function sanitizeSessionId(raw) {
  const text = String(raw || "").trim();
  const cleaned = text.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 128);
  return cleaned || "session";
}

export function resolveSessionId(payload = {}, root, env = process.env) {
  if (payload.session_id) return sanitizeSessionId(payload.session_id);
  if (payload.conversation_id) return sanitizeSessionId(payload.conversation_id);
  if (env.BOTZ_PLUGIN_SESSION_ID) return sanitizeSessionId(env.BOTZ_PLUGIN_SESSION_ID);
  const cachePath = join(root, ".botz", ".session-id");
  try {
    if (existsSync(cachePath)) {
      const cached = readFileSync(cachePath, "utf8").trim();
      if (cached) return sanitizeSessionId(cached);
    }
  } catch {
    // mint a new id below
  }
  const minted = randomUUID();
  try {
    ensureDir(join(root, ".botz"));
    writeFileSync(cachePath, `${minted}\n`, { mode: FILE_MODE });
    chmodSync(cachePath, FILE_MODE);
  } catch {
    // still return the minted id for this process
  }
  return minted;
}

export function ulid(nowMs = Date.now()) {
  let time = nowMs;
  const chars = new Array(26);
  for (let i = 9; i >= 0; i -= 1) {
    chars[i] = CROCKFORD[time % 32];
    time = Math.floor(time / 32);
  }
  const rand = randomBytes(10);
  let buffer = 0;
  let bits = 0;
  let idx = 10;
  for (const byte of rand) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5 && idx < 26) {
      bits -= 5;
      chars[idx] = CROCKFORD[(buffer >> bits) & 31];
      idx += 1;
    }
  }
  while (idx < 26) {
    chars[idx] = CROCKFORD[0];
    idx += 1;
  }
  return chars.join("");
}

export function epochSeconds(nowMs = Date.now()) {
  return Number((nowMs / 1000).toFixed(6));
}

export function parseMaybeJson(value) {
  if (value == null) return null;
  if (typeof value === "object") return value;
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

export function byteLength(value) {
  if (value == null) return 0;
  if (typeof value === "string") return Buffer.byteLength(value, "utf8");
  try {
    return Buffer.byteLength(JSON.stringify(value), "utf8");
  } catch {
    return Buffer.byteLength(String(value), "utf8");
  }
}

function redactText(text) {
  let out = String(text);
  out = out.replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED:aws_access_key]");
  out = out.replace(/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, "[REDACTED:github_token]");
  out = out.replace(/\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{8,}\b/g, "[REDACTED:api_secret_key]");
  out = out.replace(/\bcrsr_[A-Za-z0-9_-]{20,}\b/g, "[REDACTED:cursor_api_key]");
  out = out.replace(/\bbzt_[A-Za-z0-9_-]{8,}\b/g, "[REDACTED:botz_iam_token]");
  out = out.replace(/\bbzp_[A-Za-z0-9_-]{8,}\b/g, "[REDACTED:botz_platform_key]");
  out = out.replace(/\bBearer\s+[A-Za-z0-9._\-+=/]+/gi, "Bearer [REDACTED]");
  out = out.replace(
    /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g,
    "[REDACTED:private_key_block]",
  );
  out = out.replace(
    /\b(password|secret|api_key|apikey|access_token|client_secret)\s*([:=])\s*(['"]?)([^\s'"\n]{8,})\3/gi,
    (_m, key, sep) => `${key}${sep}[REDACTED]`,
  );
  return out;
}

export function redactValue(value, key = "") {
  if (key && SECRET_KEY_RE.test(key)) {
    return "[REDACTED]";
  }
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item));
  if (value && typeof value === "object") {
    const out = {};
    for (const [childKey, childVal] of Object.entries(value)) {
      out[childKey] = redactValue(childVal, childKey);
    }
    return out;
  }
  return value;
}

export function containsSecret(text) {
  const sample = String(text || "");
  return LEAK_SCAN_PATTERNS.some((re) => re.test(sample));
}

export function buildSummary(args, result) {
  const redactedArgs = redactValue(parseMaybeJson(args) ?? args ?? {});
  const redactedResult = redactValue(parseMaybeJson(result) ?? result ?? {});
  let argsText;
  let resultText;
  try {
    argsText = typeof redactedArgs === "string" ? redactedArgs : JSON.stringify(redactedArgs);
  } catch {
    argsText = String(redactedArgs);
  }
  try {
    resultText = typeof redactedResult === "string" ? redactedResult : JSON.stringify(redactedResult);
  } catch {
    resultText = String(redactedResult);
  }
  const combined = `args=${argsText} result=${resultText}`.replace(/\s+/g, " ").trim();
  const summary = combined.length <= SUMMARY_MAX_CHARS
    ? combined
    : `${combined.slice(0, SUMMARY_MAX_CHARS - 1)}…`;
  if (containsSecret(summary)) {
    return "args=[REDACTED] result=[REDACTED]";
  }
  return summary;
}

function asObject(value) {
  const parsed = parseMaybeJson(value);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  return {};
}

/**
 * Read the short-lived canary assignment stash written by canary-steer.
 * Kept local to this module so trace-lib does not import canary-lib
 * (canary-lib already imports session helpers from here).
 */
function lookupTraceCohort(root, sessionId, skill) {
  const stashPath = join(root, ".botz", ".canary-active.json");
  if (!existsSync(stashPath)) return null;
  try {
    const stash = JSON.parse(readFileSync(stashPath, "utf8"));
    if (!stash || typeof stash !== "object") return null;
    if (sessionId && stash.session_id && stash.session_id !== sessionId) return null;
    const assignments = stash.assignments;
    if (!assignments || typeof assignments !== "object") return null;
    const keys = [];
    if (skill.skill_guid) keys.push(String(skill.skill_guid));
    if (skill.skill_name) {
      const name = String(skill.skill_name);
      keys.push(name);
      const at = name.lastIndexOf("@");
      if (at > 0) keys.push(name.slice(0, at), name.slice(at + 1));
    }
    for (const key of keys) {
      const hit = assignments[key];
      if (hit && (hit.cohort === "live" || hit.cohort === "canary")) return hit.cohort;
    }
  } catch {
    return null;
  }
  return null;
}

function pickSkillFields(tool, args, result) {
  const a = asObject(args);
  const r = asObject(result);
  const structured = asObject(r.structuredContent) || {};
  const nested = asObject(r.result);
  const name = a.name || a.skill_name || a.agent_name
    || structured.name || nested.name || r.name || null;
  const version = a.version ?? structured.version ?? nested.version ?? r.version ?? null;
  const guid = a.guid || a.id || a.skill_guid
    || structured.id || structured.guid || nested.id || nested.guid || r.id || r.guid || null;
  return {
    skill_name: name == null ? null : String(name).slice(0, 128),
    skill_version: version == null ? null : version,
    skill_guid: guid == null ? null : String(guid).slice(0, 128),
    tool,
  };
}

function deriveOutcome(payload, result) {
  const r = asObject(result);
  const reason = r.reason_code || r.reasonCode || null;
  if (payload.error || payload.error_message || r.isError === true || r.error) {
    return { outcome: "error", reason_code: reason ? String(reason).slice(0, 128) : "tool_error" };
  }
  if (r.warning || r.outcome === "warn" || r.status === "warn") {
    return { outcome: "warn", reason_code: reason ? String(reason).slice(0, 128) : null };
  }
  return { outcome: "ok", reason_code: reason ? String(reason).slice(0, 128) : null };
}

function hostTokens(payload) {
  const usage = payload.usage && typeof payload.usage === "object" ? payload.usage : {};
  const tin = payload.tokens_in ?? usage.input_tokens ?? usage.tokens_in;
  const tout = payload.tokens_out ?? usage.output_tokens ?? usage.tokens_out;
  if (Number.isFinite(Number(tin)) && Number.isFinite(Number(tout))) {
    const tokens_in = Math.max(0, Math.round(Number(tin)));
    const tokens_out = Math.max(0, Math.round(Number(tout)));
    return {
      tokens_in,
      tokens_out,
      tokens_total: tokens_in + tokens_out,
      tokens_source: "host",
    };
  }
  return null;
}

export function estimateTokens(args, result) {
  const argsText = typeof args === "string" ? args : JSON.stringify(args ?? "");
  const resultText = typeof result === "string" ? result : JSON.stringify(result ?? "");
  const tokens_in = Math.ceil(String(argsText).length / 4);
  const tokens_out = Math.ceil(String(resultText).length / 4);
  return {
    tokens_in,
    tokens_out,
    tokens_total: tokens_in + tokens_out,
    tokens_source: "estimate",
  };
}

export function deriveEvent(payload = {}, opts = {}) {
  const root = opts.root || projectRoot(payload, opts.env);
  const session_id = resolveSessionId(payload, root, opts.env);
  const tool = String(payload.tool_name || payload.tool || "unknown").slice(0, 128);
  const args = payload.tool_input ?? payload.args ?? {};
  const result = payload.result_json ?? payload.tool_output ?? payload.result ?? {};
  const skill = pickSkillFields(tool, args, result);
  const tokens = hostTokens(payload) || estimateTokens(args, result);
  const { outcome, reason_code } = deriveOutcome(payload, result);
  const wall = Number(payload.duration ?? payload.wall_ms ?? 0);
  const event = {
    event_id: ulid(opts.nowMs),
    ts: epochSeconds(opts.nowMs),
    session_id,
    tool,
    skill_name: skill.skill_name,
    skill_version: skill.skill_version,
    skill_guid: skill.skill_guid,
    cohort: lookupTraceCohort(root, session_id, skill),
    wall_ms: Number.isFinite(wall) && wall >= 0 ? wall : 0,
    tokens_in: tokens.tokens_in,
    tokens_out: tokens.tokens_out,
    tokens_total: tokens.tokens_total,
    tokens_source: tokens.tokens_source,
    args_bytes: byteLength(args),
    result_bytes: byteLength(result),
    outcome,
    summary: buildSummary(args, result),
    mcp_server_name: payload.mcp_server_name ? String(payload.mcp_server_name).slice(0, 128) : null,
  };
  if (reason_code) event.reason_code = reason_code;
  return event;
}

export function serializeEvent(event, maxBytes = EVENT_MAX_BYTES) {
  let current = { ...event };
  let line = JSON.stringify(current);
  if (Buffer.byteLength(line, "utf8") <= maxBytes) {
    if (containsSecret(line)) {
      current.summary = "args=[REDACTED] result=[REDACTED]";
      line = JSON.stringify(current);
    }
    if (containsSecret(line)) return null;
    return line;
  }
  current.summary = String(current.summary || "").slice(0, 40);
  line = JSON.stringify(current);
  if (Buffer.byteLength(line, "utf8") <= maxBytes && !containsSecret(line)) return line;
  current.summary = "[truncated]";
  delete current.mcp_server_name;
  line = JSON.stringify(current);
  if (Buffer.byteLength(line, "utf8") <= maxBytes && !containsSecret(line)) return line;
  return null;
}

function ensureDir(dir) {
  ensurePrivateDir(dir);
}

function tracesDir(root) {
  return join(root, ".botz", "traces");
}

export function traceFilePath(root, sessionId) {
  return join(tracesDir(root), `${sanitizeSessionId(sessionId)}.jsonl`);
}

function rotatedPath(file, n) {
  return `${file}.${n}`;
}

function listRotated(file) {
  const dir = dirname(file);
  const base = file.slice(dir.length + 1);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.startsWith(`${base}.`) && /^\d+$/.test(name.slice(base.length + 1)))
    .map((name) => ({ n: Number(name.slice(base.length + 1)), path: join(dir, name) }))
    .sort((a, b) => a.n - b.n);
}

function trimFileToCap(path, maxBytes) {
  if (!existsSync(path)) return;
  let size = statSync(path).size;
  if (size <= maxBytes) return;
  const text = readFileSync(path, "utf8");
  const lines = text.split("\n").filter((line) => line.length > 0);
  while (lines.length > 0 && Buffer.byteLength(`${lines.join("\n")}\n`, "utf8") > maxBytes) {
    lines.shift();
  }
  const next = lines.length ? `${lines.join("\n")}\n` : "";
  writeFileSync(path, next, { mode: FILE_MODE });
  chmodSync(path, FILE_MODE);
  size = statSync(path).size;
  if (size > maxBytes) {
    unlinkSync(path);
  }
}

export function rotateIfNeeded(file, incomingBytes, maxBytes = SESSION_MAX_BYTES) {
  if (!existsSync(file)) return;
  const size = statSync(file).size;
  if (size + incomingBytes <= maxBytes) {
    if (size > maxBytes) trimFileToCap(file, maxBytes);
    return;
  }
  const rotated = listRotated(file);
  for (let i = rotated.length - 1; i >= 0; i -= 1) {
    renameSync(rotated[i].path, rotatedPath(file, rotated[i].n + 1));
  }
  renameSync(file, rotatedPath(file, 1));
  for (const item of listRotated(file)) {
    trimFileToCap(item.path, maxBytes);
  }
}

function appendLine(file, line) {
  const dir = dirname(file);
  ensureDir(dir);
  const existed = existsSync(file);
  const fd = openSync(file, "a", FILE_MODE);
  try {
    writeSync(fd, `${line}\n`);
  } finally {
    closeSync(fd);
  }
  chmodSync(file, FILE_MODE);
  if (!existed) chmodSync(file, FILE_MODE);
}

export function recordFromPayload(payload = {}, opts = {}) {
  const env = opts.env || process.env;
  const root = opts.root || projectRoot(payload, env);
  if (tracingDisabled(root, env)) {
    return { recorded: false, reason: "disabled" };
  }
  const event = deriveEvent(payload, { ...opts, root, env });
  const line = serializeEvent(event, opts.eventMaxBytes || eventMaxBytes(env));
  if (!line) {
    return { recorded: false, reason: "secret_or_oversize" };
  }
  const file = traceFilePath(root, event.session_id);
  const incoming = Buffer.byteLength(`${line}\n`, "utf8");
  const cap = opts.sessionMaxBytes || sessionMaxBytes(env);
  rotateIfNeeded(file, incoming, cap);
  appendLine(file, line);
  let userPath = null;
  try {
    userPath = userTraceFilePath(root, event.session_id, env);
    ensurePrivateDir(userLogRoot(env));
    ensurePrivateDir(userLogDir(root, env));
    rotateIfNeeded(userPath, incoming, cap);
    appendLine(userPath, line);
    applyRetention(userLogDir(root, env), retentionDays(env));
  } catch {
    userPath = null;
  }
  return { recorded: true, path: file, userPath, event, line };
}

export function readSessionEvents(root, sessionId) {
  const file = traceFilePath(root, sessionId);
  const files = [];
  const rotated = listRotated(file).sort((a, b) => b.n - a.n);
  for (const item of rotated) files.push(item.path);
  if (existsSync(file)) files.push(file);
  const events = [];
  for (const path of files) {
    if (!existsSync(path)) continue;
    const text = readFileSync(path, "utf8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        events.push(JSON.parse(line));
      } catch {
        // skip corrupt lines; fail open
      }
    }
  }
  return events;
}

export function signedCredentialGatePasses(env = process.env) {
  return signedCredentialGatePassesFromSink(env);
}

export function remoteIngestOptedIn(env = process.env) {
  return remoteIngestOptedInFromSink(env);
}

/**
 * Sync gate used by consolidateSession. Default path never calls
 * metrics_session_record, mcp.botz.ai, or hosted OTEL. Actual network
 * flush is async in maybeRemoteFlushAsync / flush-session.mjs.
 * BOTZ_PLUGIN_TRACE_STREAM never bypasses the credential check.
 */
export function maybeRemoteFlush(_events, env = process.env) {
  if (!remoteIngestOptedIn(env)) {
    return { flushed: false, reason: "local_only_default" };
  }
  if (!signedCredentialGatePasses(env)) {
    return { flushed: false, reason: "signed_credential_gate_closed" };
  }
  return { flushed: false, reason: "remote_flush_ready" };
}

export function consolidateSession(payload = {}, opts = {}) {
  const env = opts.env || process.env;
  const root = opts.root || projectRoot(payload, env);
  if (tracingDisabled(root, env)) {
    return { consolidated: false, reason: "disabled" };
  }
  const sessionId = resolveSessionId(payload, root, env);
  const events = readSessionEvents(root, sessionId);
  const summary = {
    session_id: sessionId,
    event_count: events.length,
    tools: {},
    outcomes: { ok: 0, warn: 0, error: 0 },
    tokens_total: 0,
    wall_ms: 0,
    consolidated_at: epochSeconds(),
    remote: maybeRemoteFlush(events, env),
  };
  for (const event of events) {
    const tool = event.tool || "unknown";
    summary.tools[tool] = (summary.tools[tool] || 0) + 1;
    if (event.outcome && summary.outcomes[event.outcome] != null) {
      summary.outcomes[event.outcome] += 1;
    }
    summary.tokens_total += Number(event.tokens_total) || 0;
    summary.wall_ms += Number(event.wall_ms) || 0;
  }
  const summaryPath = join(tracesDir(root), `${sanitizeSessionId(sessionId)}.summary.json`);
  try {
    ensureDir(tracesDir(root));
    const body = `${JSON.stringify(summary)}\n`;
    if (!containsSecret(body)) {
      writeFileSync(summaryPath, body, { mode: FILE_MODE });
      chmodSync(summaryPath, FILE_MODE);
      try {
        const userDir = userLogDir(root, env);
        ensurePrivateDir(userLogRoot(env));
        ensureDir(userDir);
        const userSummary = join(userDir, `${sanitizeSessionId(sessionId)}.summary.json`);
        writeFileSync(userSummary, body, { mode: FILE_MODE });
        chmodSync(userSummary, FILE_MODE);
        applyRetention(userDir, retentionDays(env));
      } catch {
        // user-dir summary is best-effort; project cache already wrote
      }
    }
  } catch {
    return { consolidated: false, reason: "write_failed", summary };
  }
  return { consolidated: true, path: summaryPath, summary, events };
}

export async function readStdin(stream = process.stdin) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks.map((c) => (Buffer.isBuffer(c) ? c : Buffer.from(c)))).toString("utf8");
}

export function parseHookPayload(raw) {
  if (!raw || !String(raw).trim()) return {};
  return JSON.parse(String(raw));
}
