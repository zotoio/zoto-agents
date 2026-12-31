/**
 * Local sink selection, user-dir store, signed-credential gate, and OTEL fallback.
 *
 * Default capture is local-only: project `.botz/traces/` plus the durable
 * user-dir partition. Remote ingest and hosted OTEL export stay off unless
 * the operator opted in AND credentials look correctly signed. Probe timeout
 * is short; callers must never block the agent session on a remote sink.
 *
 * This module never writes bearer tokens or OAuth secrets to disk or OTEL.
 */
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const FILE_MODE = 0o600;
export const DIR_MODE = 0o700;
export const DEFAULT_RETENTION_DAYS = 30;
export const OTEL_PROBE_TIMEOUT_MS = 1500;
export const PROJECT_ID_HEX_LEN = 16;

const UNSIGNED_MARKERS = /^(none|unsigned|null|undefined|anonymous)$/i;

function truthy(value) {
  return String(value || "").toLowerCase() === "true";
}

function currentUid() {
  try {
    return typeof process.getuid === "function" ? process.getuid() : null;
  } catch {
    return null;
  }
}

export function ownedByCurrentUser(path) {
  const uid = currentUid();
  if (uid == null) return true;
  try {
    return statSync(path).uid === uid;
  } catch {
    return false;
  }
}

export function ensurePrivateDir(dir) {
  mkdirSync(dir, { recursive: true, mode: DIR_MODE });
  try {
    chmodSync(dir, DIR_MODE);
  } catch {
    // best-effort on filesystems that ignore chmod
  }
}

/**
 * Stable project id: first 16 hex chars of SHA-256 over the resolved project
 * root. Filenames never include the absolute path.
 */
export function projectId(root) {
  const resolved = resolve(String(root || process.cwd()));
  return createHash("sha256").update(resolved, "utf8").digest("hex").slice(0, PROJECT_ID_HEX_LEN);
}

/**
 * User-dir log root.
 * BOTZ_USER_LOG_DIR overrides everything. Else $XDG_STATE_HOME/botz/logs when
 * XDG_STATE_HOME is set. Else ~/.botz/logs.
 */
export function userLogRoot(env = process.env) {
  const override = String(env.BOTZ_USER_LOG_DIR || "").trim();
  if (override) return resolve(override);
  const xdg = String(env.XDG_STATE_HOME || "").trim();
  if (xdg) return resolve(xdg, "botz", "logs");
  const home = String(env.HOME || env.USERPROFILE || homedir() || "").trim() || homedir();
  return resolve(home, ".botz", "logs");
}

export function userLogDir(root, env = process.env) {
  return join(userLogRoot(env), projectId(root));
}

export function userTraceFilePath(root, sessionId, env = process.env) {
  const sid = String(sessionId || "session").replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 128) || "session";
  return join(userLogDir(root, env), `${sid}.jsonl`);
}

export function retentionDays(env = process.env) {
  const n = Number(env.BOTZ_TRACE_RETENTION_DAYS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_RETENTION_DAYS;
}

export function remoteIngestOptedIn(env = process.env) {
  return truthy(env.BOTZ_METRICS_REMOTE_INGEST) || truthy(env.BOTZ_PLUGIN_TRACE_STREAM);
}

export function traceStreamEnabled(env = process.env) {
  return truthy(env.BOTZ_PLUGIN_TRACE_STREAM);
}

export function otelEndpoint(env = process.env) {
  const raw = String(
    env.BOTZ_OTEL_ENDPOINT
      || env.OTEL_EXPORTER_OTLP_ENDPOINT
      || env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT
      || "",
  ).trim();
  return raw.replace(/\/+$/, "");
}

export function otelOptedIn(env = process.env) {
  if (truthy(env.BOTZ_OTEL_EXPORT) || truthy(env.BOTZ_OTEL_EXPORT_ENABLED)) return true;
  return Boolean(otelEndpoint(env));
}

export function mcpIngestUrl(env = process.env) {
  const raw = String(env.BOTZ_MCP_URL || env.BOTZ_METRICS_INGEST_URL || "https://mcp.botz.ai/mcp").trim();
  return raw;
}

function firstAuthTokenList(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  if (text.startsWith("[")) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        const first = parsed.find((item) => typeof item === "string" && item.trim());
        return first ? first.trim() : "";
      }
    } catch {
      return "";
    }
  }
  return text.split(",")[0].trim();
}

/** Presented data-plane credential. Never log or persist the return value. */
export function presentedCredential(env = process.env) {
  const candidates = [
    env.BOTZ_AUTH_TOKEN,
    env.BOTZ_MCP_TOKEN,
    env.BOTZ_IAM_TOKEN,
    env.BOTZ_OAUTH_ACCESS_TOKEN,
    env.BOTZ_ACCESS_TOKEN,
    firstAuthTokenList(env.BOTZ_AUTH_TOKENS),
  ];
  for (const item of candidates) {
    const token = String(item || "").trim();
    if (token) return token.replace(/^Bearer\s+/i, "").trim();
  }
  return "";
}

function b64urlJson(segment) {
  try {
    const pad = "=".repeat((4 - (segment.length % 4)) % 4);
    const raw = Buffer.from(segment + pad, "base64url").toString("utf8");
    const data = JSON.parse(raw);
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * Classify the presented credential. Returns null when it looks signed and
 * unexpired; otherwise a reason_code. The plugin cannot verify HMAC/OAuth
 * signatures locally; the server remains the authority. Unsigned, missing,
 * expired, or obviously invalid credentials fail closed here.
 */
export function classifyPresentedCredentials(env = process.env, nowMs = Date.now()) {
  const token = presentedCredential(env);
  if (!token) return "missing_credentials";
  if (UNSIGNED_MARKERS.test(token)) return "unsigned_credentials";
  if (token.length < 8) return "invalid_credentials";

  if (token.split(".").length === 3) {
    const [headerSeg, payloadSeg, sig] = token.split(".");
    const header = b64urlJson(headerSeg);
    if (header) {
      const alg = String(header.alg || "").trim().toLowerCase();
      if (!alg || alg === "none" || !sig) return "unsigned_credentials";
    } else if (!sig) {
      return "unsigned_credentials";
    }
    const payload = b64urlJson(payloadSeg);
    if (payload && payload.exp != null) {
      const exp = Number(payload.exp);
      if (!Number.isFinite(exp)) return "invalid_credentials";
      if (exp * 1000 <= nowMs) return "expired_credentials";
    }
  }

  if (token.startsWith("bzs_")) {
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[2]) return "unsigned_credentials";
    const exp = Number(parts[1]);
    if (Number.isFinite(exp) && exp * 1000 <= nowMs) return "expired_credentials";
  }

  return null;
}

export function signedCredentialGatePasses(env = process.env, nowMs = Date.now()) {
  return classifyPresentedCredentials(env, nowMs) == null;
}

/**
 * Caller has access when a remote target is configured (MCP URL and/or OTEL
 * endpoint). Combined with the signed-credential gate before any remote write.
 */
export function callerHasRemoteAccess(env = process.env, kind = "ingest") {
  if (kind === "otel") return Boolean(otelEndpoint(env));
  return Boolean(mcpIngestUrl(env));
}

export function remoteWriteAllowed(env = process.env, kind = "ingest") {
  if (kind === "otel") {
    if (!otelOptedIn(env) || !otelEndpoint(env)) {
      return { allowed: false, reason: "local_only_default" };
    }
  } else if (!remoteIngestOptedIn(env)) {
    return { allowed: false, reason: "local_only_default" };
  }
  if (!callerHasRemoteAccess(env, kind)) {
    return { allowed: false, reason: "remote_access_missing" };
  }
  const cred = classifyPresentedCredentials(env);
  if (cred) return { allowed: false, reason: cred === "missing_credentials" ? "signed_credential_gate_closed" : cred };
  return { allowed: true, reason: "ok" };
}

export async function probeEndpoint(url, timeoutMs = OTEL_PROBE_TIMEOUT_MS, fetchImpl = fetch) {
  if (!url) return { reachable: false, reason: "endpoint_unset" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
  try {
    const res = await fetchImpl(url, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
    });
    return { reachable: true, status: res.status };
  } catch (err) {
    const aborted = err && (err.name === "AbortError" || err.code === "ABORT_ERR");
    return { reachable: false, reason: aborted ? "probe_timeout" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

export function probeTimeoutMs(env = process.env) {
  const n = Number(env.BOTZ_OTEL_PROBE_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : OTEL_PROBE_TIMEOUT_MS;
}

/**
 * Sink decision used by capture and flush.
 *
 * Always: project cache + user-dir (unless tracing is disabled by the caller).
 * Remote MCP ingest: opt-in + access + signed credentials.
 * Hosted OTEL: endpoint set + reachable + signed credentials.
 * BOTZ_PLUGIN_TRACE_STREAM never bypasses the credential check.
 */
export async function selectSinks(opts = {}) {
  const env = opts.env || process.env;
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs || probeTimeoutMs(env);
  const local = {
    project: true,
    userDir: true,
    remoteIngest: false,
    otel: false,
    reasons: {
      remoteIngest: "local_only_default",
      otel: "local_only_default",
    },
  };

  const ingestGate = remoteWriteAllowed(env, "ingest");
  if (!ingestGate.allowed) {
    local.reasons.remoteIngest = ingestGate.reason;
  } else if (opts.probeRemote !== false) {
    const probe = await probeEndpoint(mcpIngestUrl(env), timeoutMs, fetchImpl);
    if (probe.reachable) {
      local.remoteIngest = true;
      local.reasons.remoteIngest = "ok";
    } else {
      local.reasons.remoteIngest = probe.reason || "unreachable";
    }
  } else {
    local.remoteIngest = true;
    local.reasons.remoteIngest = "ok";
  }

  const otelGate = remoteWriteAllowed(env, "otel");
  if (!otelGate.allowed) {
    local.reasons.otel = otelGate.reason;
  } else {
    const probe = await probeEndpoint(otelEndpoint(env), timeoutMs, fetchImpl);
    if (probe.reachable) {
      local.otel = true;
      local.reasons.otel = "ok";
    } else {
      local.reasons.otel = probe.reason || "unreachable";
    }
  }

  return local;
}

export function applyRetention(dir, days = DEFAULT_RETENTION_DAYS, nowMs = Date.now()) {
  if (!dir || !existsSync(dir) || !ownedByCurrentUser(dir)) return 0;
  const cutoff = nowMs - days * 86400 * 1000;
  let removed = 0;
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    return 0;
  }
  for (const name of names) {
    const path = join(dir, name);
    try {
      if (!ownedByCurrentUser(path)) continue;
      const st = statSync(path);
      if (!st.isFile()) continue;
      if (st.mtimeMs < cutoff) {
        unlinkSync(path);
        removed += 1;
      }
    } catch {
      // fail open
    }
  }
  return removed;
}

function readJsonlFile(path) {
  const events = [];
  if (!existsSync(path) || !ownedByCurrentUser(path)) return events;
  try {
    const text = readFileSync(path, "utf8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        events.push(JSON.parse(line));
      } catch {
        // skip corrupt lines
      }
    }
  } catch {
    // fail open
  }
  return events;
}

function listJsonl(dir) {
  if (!existsSync(dir) || !ownedByCurrentUser(dir)) return [];
  try {
    return readdirSync(dir)
      .filter((name) => name.endsWith(".jsonl") || /\.jsonl\.\d+$/.test(name))
      .map((name) => join(dir, name))
      .filter((path) => ownedByCurrentUser(path));
  } catch {
    return [];
  }
}

/**
 * Analyse / optimizer read path. Local project traces + current-user user-dir
 * logs first. metrics_session_report is advertised only when remote ingest was
 * opted in AND the signed-credential gate passes.
 */
export function readLocalTraces(opts = {}) {
  const env = opts.env || process.env;
  const root = opts.root ? resolve(opts.root) : null;
  const sessionId = opts.sessionId || null;
  const events = [];
  const sources = [];

  if (root) {
    const projectDir = join(root, ".botz", "traces");
    for (const path of listJsonl(projectDir)) {
      if (sessionId && !path.includes(String(sessionId))) continue;
      const batch = readJsonlFile(path);
      if (batch.length) {
        sources.push(path);
        events.push(...batch);
      }
    }
    const userDir = userLogDir(root, env);
    for (const path of listJsonl(userDir)) {
      if (sessionId && !path.includes(String(sessionId))) continue;
      const batch = readJsonlFile(path);
      if (batch.length) {
        sources.push(path);
        events.push(...batch);
      }
    }
  }

  if (opts.allProjects) {
    const listed = listUserProjectLogs(env);
    for (const part of listed) {
      if (root && part.project_id === projectId(root)) continue;
      for (const path of listJsonl(part.path)) {
        const batch = readJsonlFile(path);
        if (batch.length) {
          sources.push(path);
          events.push(...batch);
        }
      }
    }
  }

  const seen = new Set();
  const deduped = [];
  for (const event of events) {
    const key = `${event.session_id || ""}:${event.event_id || ""}`;
    if (event.event_id && seen.has(key)) continue;
    if (event.event_id) seen.add(key);
    deduped.push(event);
  }

  const remoteOk = remoteWriteAllowed(env, "ingest").allowed;
  return {
    source: "local",
    events: deduped,
    sources,
    remote_report_allowed: remoteOk,
    metrics_session_report: remoteOk ? "allowed_after_authenticated_ingest" : "local_only",
  };
}

/** Cross-project listing for the current OS user only. */
export function listUserProjectLogs(env = process.env) {
  const root = userLogRoot(env);
  if (!existsSync(root) || !ownedByCurrentUser(root)) return [];
  const out = [];
  let names = [];
  try {
    names = readdirSync(root);
  } catch {
    return [];
  }
  for (const name of names) {
    const path = join(root, name);
    try {
      if (!ownedByCurrentUser(path)) continue;
      if (!statSync(path).isDirectory()) continue;
      out.push({ project_id: name, path });
    } catch {
      // skip unreadable entries
    }
  }
  return out;
}

function redactForExport(event) {
  if (!event || typeof event !== "object") return null;
  const copy = { ...event };
  delete copy.authorization;
  delete copy.token;
  delete copy.access_token;
  return copy;
}

export async function maybeRemoteFlush(events, env = process.env, opts = {}) {
  const gate = remoteWriteAllowed(env, "ingest");
  if (!gate.allowed) {
    return { flushed: false, reason: gate.reason };
  }
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs || probeTimeoutMs(env);
  if (opts.probe !== false) {
    const probe = await probeEndpoint(mcpIngestUrl(env), timeoutMs, fetchImpl);
    if (!probe.reachable) {
      return { flushed: false, reason: probe.reason || "unreachable" };
    }
  }
  const token = presentedCredential(env);
  const sessionId = opts.sessionId || (events[0] && events[0].session_id) || "";
  const payloadEvents = (events || []).map(redactForExport).filter(Boolean);
  const body = {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      name: "metrics_session_record",
      arguments: { session_id: sessionId, events: payloadEvents },
    },
  };
  const serialized = JSON.stringify(body);
  if (/Bearer\s+[A-Za-z0-9._\-+=/]{8,}/i.test(serialized) && serialized.includes(token)) {
    return { flushed: false, reason: "secret_blocked" };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(timeoutMs, 1500) + 500);
  try {
    const res = await fetchImpl(mcpIngestUrl(env), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${token}`,
      },
      body: serialized,
      signal: controller.signal,
    });
    if (!res.ok) return { flushed: false, reason: "remote_http_error", status: res.status };
    return { flushed: true, reason: "ok", status: res.status };
  } catch (err) {
    const aborted = err && (err.name === "AbortError" || err.code === "ABORT_ERR");
    return { flushed: false, reason: aborted ? "probe_timeout" : "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

export async function maybeExportOtel(events, env = process.env, opts = {}) {
  const gate = remoteWriteAllowed(env, "otel");
  if (!gate.allowed) {
    return { exported: false, reason: gate.reason, fallback: "user_dir" };
  }
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs || probeTimeoutMs(env);
  const endpoint = otelEndpoint(env);
  const probe = await probeEndpoint(endpoint, timeoutMs, fetchImpl);
  if (!probe.reachable) {
    return { exported: false, reason: probe.reason || "unreachable", fallback: "user_dir" };
  }
  const token = presentedCredential(env);
  const records = (events || []).map(redactForExport).filter(Boolean);
  const payload = {
    resourceLogs: [
      {
        resource: { attributes: [{ key: "service.name", value: { stringValue: "botz-plugin" } }] },
        scopeLogs: [
          {
            scope: { name: "botz-plugin-traces" },
            logRecords: records.map((event) => ({
              timeUnixNano: String(Math.round(Number(event.ts || 0) * 1e9)),
              body: { stringValue: JSON.stringify(event) },
              attributes: [
                { key: "session_id", value: { stringValue: String(event.session_id || "") } },
                { key: "tool", value: { stringValue: String(event.tool || "") } },
              ],
            })),
          },
        ],
      },
    ],
  };
  const serialized = JSON.stringify(payload);
  if (token && serialized.includes(token)) {
    return { exported: false, reason: "secret_blocked", fallback: "user_dir" };
  }
  const url = endpoint.endsWith("/v1/logs") ? endpoint : `${endpoint}/v1/logs`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(timeoutMs, 1500) + 500);
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: serialized,
      signal: controller.signal,
    });
    if (!res.ok) return { exported: false, reason: "otel_http_error", fallback: "user_dir" };
    return { exported: true, reason: "ok" };
  } catch (err) {
    const aborted = err && (err.name === "AbortError" || err.code === "ABORT_ERR");
    return {
      exported: false,
      reason: aborted ? "probe_timeout" : "unreachable",
      fallback: "user_dir",
    };
  } finally {
    clearTimeout(timer);
  }
}

export function writePrivateFile(path, body) {
  writeFileSync(path, body, { mode: FILE_MODE });
  chmodSync(path, FILE_MODE);
}
