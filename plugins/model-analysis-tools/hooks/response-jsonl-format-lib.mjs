import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

function parseJsonLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function expandInlineEscapes(value) {
  if (typeof value !== "string") return value;
  return value
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t");
}

/** Parse JSONL text (or a single JSON value) into an array of objects. */
export function parseJsonlText(text) {
  if (typeof text !== "string") return null;

  let normalized = text;
  if (!normalized.includes("\n") && normalized.includes("\\n")) {
    normalized = expandInlineEscapes(normalized);
  }

  const trimmed = normalized.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      // fall through to line-wise parse
    }
  }

  if (trimmed.startsWith("{") && trimmed.endsWith("}") && !trimmed.includes("\n")) {
    const parsed = parseJsonLine(trimmed);
    return parsed == null ? null : [parsed];
  }

  const lines = trimmed.split("\n").map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return [];

  const records = [];
  for (const line of lines) {
    const parsed = parseJsonLine(line);
    if (parsed == null) return null;
    records.push(parsed);
  }
  return records;
}

function looksLikeJsonlText(text) {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) return true;
  return trimmed.split("\n").some((line) => {
    const t = line.trim();
    return t.startsWith("{") || t.startsWith("[");
  });
}

/** Unescape JSON-encoded strings and normalize nested JSON text where safe. */
export function unescapeDeep(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return value;

    if (
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
      (trimmed.startsWith('"') && trimmed.endsWith('"'))
    ) {
      try {
        return unescapeDeep(JSON.parse(trimmed));
      } catch {
        return expandInlineEscapes(value);
      }
    }

    return expandInlineEscapes(value);
  }

  if (Array.isArray(value)) {
    return value.map((entry) => unescapeDeep(entry));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, unescapeDeep(entry)]),
    );
  }

  return value;
}

const TRANSCRIPT_KEYS = new Set(["transcript", "transcript_text", "agent_transcript"]);

function normalizeTranscriptField(key, value) {
  if (!TRANSCRIPT_KEYS.has(key) || typeof value !== "string" || !looksLikeJsonlText(value)) {
    return value;
  }

  const parsed = parseJsonlText(value);
  if (parsed == null) return value;

  return unescapeDeep(parsed);
}

/** Walk hook payloads and expand nested transcript JSONL strings into structured arrays. */
export function normalizeNestedTranscripts(value) {
  if (Array.isArray(value)) {
    return value.map((entry) => normalizeNestedTranscripts(entry));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => {
        if (TRANSCRIPT_KEYS.has(key)) {
          const normalized = normalizeTranscriptField(key, entry);
          if (normalized !== entry) return [key, normalized];
        }
        return [key, normalizeNestedTranscripts(entry)];
      }),
    );
  }

  return value;
}

function parseRecordsFromFile(dest) {
  if (!existsSync(dest)) return [];

  const content = readFileSync(dest, "utf8").trim();
  if (!content) return [];

  if (content.startsWith("[")) {
    try {
      const parsed = JSON.parse(content);
      return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      return [];
    }
  }

  return content
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export function loadResponseRecords(dest) {
  return parseRecordsFromFile(dest);
}

/** Load hook records from a question directory (events.jsonl preferred, then capture.json, then legacy). */
export function loadQuestionCaptureRecords(questionDirPath, promptId = null) {
  const eventsPath = join(questionDirPath, "events.jsonl");
  if (existsSync(eventsPath)) {
    return loadResponseRecords(eventsPath);
  }

  const capturePath = join(questionDirPath, "capture.json");
  if (existsSync(capturePath)) {
    return loadResponseRecords(capturePath);
  }

  if (promptId) {
    const legacyPath = join(questionDirPath, "..", `${promptId}.response.jsonl`);
    if (existsSync(legacyPath)) {
      return loadResponseRecords(legacyPath);
    }
  }

  return [];
}

/** True append-only write — one JSON object per line, no read-modify-write. */
export function appendEventRecord(dest, record) {
  appendFileSync(dest, `${JSON.stringify(record)}\n`, "utf8");
}

/** Expand JSON `\n`, `\t`, `\r` escapes inside string literals to real characters in formatted output. */
function expandNewlinesInJsonStrings(jsonText) {
  let out = "";
  let inString = false;
  let escape = false;

  for (let i = 0; i < jsonText.length; i += 1) {
    const char = jsonText[i];

    if (!inString) {
      out += char;
      if (char === '"') inString = true;
      continue;
    }

    if (escape) {
      if (char === "n") out += "\n";
      else if (char === "t") out += "\t";
      else if (char === "r") out += "\r";
      else if (char === '"') out += '"';
      else if (char === "\\") out += "\\";
      else out += `\\${char}`;
      escape = false;
      continue;
    }

    if (char === "\\") {
      escape = true;
      continue;
    }

    out += char;
    if (char === '"') inString = false;
  }

  if (escape) out += "\\";
  return out;
}

/** Pretty-print the full record list with jq, then expand inline `\n` in string literals. */
export function formatRecordsWithJq(records) {
  const input = JSON.stringify(records);
  const result = spawnSync("jq", ["."], {
    input,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

  let formatted;
  if (result.status === 0 && result.stdout) {
    formatted = result.stdout;
  } else {
    formatted = `${JSON.stringify(records, null, 2)}\n`;
  }

  formatted = expandNewlinesInJsonStrings(formatted);
  return formatted.endsWith("\n") ? formatted : `${formatted}\n`;
}

export function writeFormattedResponseRecords(dest, records) {
  writeFileSync(dest, formatRecordsWithJq(records), "utf8");
}


function extractRenderableText(record) {
  const payload = record.payload ?? {};
  switch (record.hook) {
    case "userPrompt":
      return payload.text ?? "";
    case "afterAgentThought":
      return payload.text ?? payload.thought ?? "";
    case "afterAgentResponse":
      return payload.text ?? payload.response ?? "";
    case "subagentStop": {
      if (typeof payload.transcript === "string") return payload.transcript;
      if (Array.isArray(payload.transcript)) return JSON.stringify(payload.transcript, null, 2);
      return payload.summary ?? "";
    }
    default:
      return JSON.stringify(payload, null, 2);
  }
}

/** Rebuild human-readable per-hook markdown files for user analysis (derived from events.jsonl). */
export function rebuildRenderedHookFiles(eventsPath, questionDirPath) {
  if (!existsSync(eventsPath)) return {};

  const records = loadResponseRecords(eventsPath);
  const byHook = new Map();
  for (const record of records) {
    const hook = record.hook ?? "unknown";
    if (!byHook.has(hook)) byHook.set(hook, []);
    byHook.get(hook).push(record);
  }

  const written = {};
  for (const [hook, hookRecords] of byHook.entries()) {
    const sections = hookRecords.map((record, index) => {
      const text = extractRenderableText(record);
      const meta = [
        record.captured_at ? `captured: ${record.captured_at}` : null,
        record.conversation_id ? `conversation: ${record.conversation_id}` : null,
        record.subagent_id ? `subagent: ${record.subagent_id}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      const header =
        hookRecords.length > 1
          ? `## Event ${index + 1}${meta ? ` (${meta})` : ""}`
          : meta
            ? `_${meta}_`
            : "";
      return header ? `${header}\n\n${text}` : text;
    });

    const dest = join(questionDirPath, `${hook}.rendered.md`);
    const body = `# ${hook}\n\n${sections.join("\n\n---\n\n")}\n`;
    writeFileSync(dest, body, "utf8");
    written[hook] = dest;
  }

  return written;
}

/** Rebuild capture.json from the append-only events.jsonl source of truth. */
export function rebuildCaptureJson(eventsPath, capturePath) {
  const records = loadResponseRecords(eventsPath);
  writeFileSync(capturePath, `${JSON.stringify(records, null, 2)}\n`, "utf8");
  return records.length;
}
