/**
 * Map Cursor SDK local-agent events onto the existing hook capture envelope
 * so analyse-results can score SDK runs without a second parser.
 */

import {
  errorFromThrown,
  providerBlockFromResult,
  sanitizeErrorValue,
} from "../../../hooks/provider-block-lib.mjs";

function asText(value) {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === "string") return part;
        if (part?.type === "text") return part.text ?? "";
        return part?.text ?? "";
      })
      .join("");
  }
  if (typeof value === "object") {
    if (typeof value.text === "string") return value.text;
    if (Array.isArray(value.content)) return asText(value.content);
  }
  return "";
}

export function textFromBlocks(content) {
  if (!Array.isArray(content)) return asText(content);
  return content
    .filter((block) => block && (block.type === "text" || typeof block === "string"))
    .map((block) => (typeof block === "string" ? block : block.text ?? ""))
    .join("");
}

export function normalizeSdkToolName(name) {
  const raw = String(name ?? "").trim();
  const lower = raw.toLowerCase();
  if (!lower) return "unknown";
  if (lower === "write" || lower.endsWith("write")) return "Write";
  if (lower === "edit" || lower === "strreplace" || lower.includes("search_replace")) {
    return "StrReplace";
  }
  if (lower === "shell" || lower === "bash" || lower.includes("shell")) return "Shell";
  return raw;
}

export function extractToolPath(args) {
  if (!args || typeof args !== "object") return null;
  const nested = args.args && typeof args.args === "object" ? args.args : null;
  const source = nested ?? args;
  const path =
    source.path ??
    source.file_path ??
    source.filePath ??
    source.target_file ??
    source.targetFile ??
    null;
  return typeof path === "string" && path ? path : null;
}

export function extractToolCommand(args) {
  if (!args || typeof args !== "object") return null;
  const nested = args.args && typeof args.args === "object" ? args.args : null;
  const source = nested ?? args;
  const command = source.command ?? source.cmd ?? null;
  return typeof command === "string" && command ? command : null;
}

const DENIED_RESULT_RE =
  /permission denied|cursorignore|ignored by|not allowed|access denied|blocked|forbidden|outside (the )?workspace/i;

/**
 * The SDK `status` is the tool-call lifecycle ("completed" means the call
 * finished), not whether the tool succeeded. The tool's own outcome is in
 * `result` ({status:"success", value} | {status:"error", error}). A write
 * blocked by .cursorignore finishes with status "completed" and an error
 * result, so the result must be read too.
 */
export function toolResultError(result) {
  if (!result || typeof result !== "object") return null;
  if (result.status !== "error") return null;
  const err = result.error;
  const message =
    typeof err === "string"
      ? err
      : typeof err?.message === "string"
        ? err.message
        : typeof err?.error === "string"
          ? err.error
          : "tool returned an error result";
  return String(message).replace(/\s+/g, " ").trim().slice(0, 200) || "tool returned an error result";
}

export function toolCallOutcome(status, tool, result = null) {
  if (status === "running") return "attempted";
  if (status === "error") return "failed";
  const resultError = toolResultError(result);
  if (resultError) return DENIED_RESULT_RE.test(resultError) ? "denied" : "failed";
  if (tool === "Shell") return "executed";
  return "completed";
}

function toolCallAction(tool, path, command) {
  if (tool === "Shell" || command) return "execute";
  if (path) return "create";
  return "unknown";
}

/** Map one SDK stream event to a hook record, or null if it is not capture-relevant. */
export function mapSdkEvent(event) {
  if (!event || typeof event !== "object") return null;
  const type = event.type;

  if (type === "user") {
    const text = textFromBlocks(event.message?.content) || asText(event.message);
    if (!text) return null;
    return { hook: "userPrompt", payload: { text, source: "sdk" } };
  }

  if (type === "thinking") {
    const text = event.text ?? asText(event);
    if (!text) return null;
    return {
      hook: "afterAgentThought",
      payload: {
        text,
        thinking_duration_ms: event.thinking_duration_ms ?? event.thinkingDurationMs ?? null,
        source: "sdk",
      },
    };
  }

  if (type === "assistant") {
    const text = textFromBlocks(event.message?.content);
    if (!text.trim()) return null;
    return { hook: "afterAgentResponse", payload: { text, source: "sdk" } };
  }

  if (type === "usage") {
    return {
      hook: "usage",
      payload: {
        usage: event.usage ?? null,
        source: "sdk",
      },
    };
  }

  if (type === "tool_call") {
    const tool = normalizeSdkToolName(event.name);
    const path = extractToolPath(event.args);
    const command = extractToolCommand(event.args);
    if (tool !== "Write" && tool !== "StrReplace" && tool !== "Shell") {
      if (!path && !command) return null;
    }
    return {
      hook: "fileActivity",
      payload: {
        tool,
        action: toolCallAction(tool, path, command),
        outcome: toolCallOutcome(event.status, tool, event.result),
        requested_path: path,
        resolved_path: path,
        command,
        reason:
          event.status === "error"
            ? "sdk tool_call error"
            : toolResultError(event.result),
        source: "sdk",
        sdk_call_id: event.call_id ?? null,
        sdk_status: event.status ?? null,
        ...(event.result && typeof event.result === "object" && event.result.status
          ? { sdk_result_status: event.result.status }
          : {}),
      },
    };
  }

  if (type === "request") {
    const requestId = event.request_id ?? event.requestId ?? null;
    if (!requestId) return null;
    return {
      hook: "sdkRequest",
      payload: {
        request_id: requestId,
        source: "sdk",
      },
    };
  }

  if (type === "status") {
    const status = event.status ?? null;
    const message = event.message ?? null;
    if (!status && !message) return null;
    return {
      hook: "sdkStatus",
      payload: {
        status,
        message,
        code: event.code ?? event.errorCode ?? event.error_code ?? null,
        source: "sdk",
      },
    };
  }

  return null;
}

export function conversationToTranscript(turns) {
  const lines = [];
  for (const entry of turns ?? []) {
    const turn = entry?.type === "agentConversationTurn" ? entry.turn : entry;
    if (!turn || typeof turn !== "object") continue;
    const userText = turn.userMessage?.text;
    if (userText) {
      lines.push({
        role: "user",
        message: { content: [{ type: "text", text: userText }] },
      });
    }
    for (const step of turn.steps ?? []) {
      if (step?.type === "assistantMessage" && step.message?.text) {
        lines.push({
          role: "assistant",
          message: { content: [{ type: "text", text: step.message.text }] },
        });
      }
    }
  }
  return lines;
}

export function buildSubagentStopPayload({ result, turns, extra = {} }) {
  const transcript = conversationToTranscript(turns);
  const text = result?.result ?? extra.text ?? "";
  const error =
    result?.error ??
    extra.error ??
    (result?.status === "error" || extra.status === "error" ? extra.thrown ?? null : null);
  let sanitizedError = null;
  if (error) {
    const fields = errorFromThrown(error);
    const merged = error && typeof error === "object" && !Array.isArray(error) ? { ...fields, ...error } : fields;
    sanitizedError = sanitizeErrorValue(merged);
  }
  const providerBlock = providerBlockFromResult(result, {
    error: result?.error ?? extra.error ?? (typeof error === "object" ? error : extra.error),
    status: result?.status ?? extra.status,
    duration_ms: result?.durationMs ?? extra.duration_ms ?? null,
    model: result?.model ?? extra.model ?? null,
  });
  const payload = {
    transcript,
    text,
    summary: text,
    duration_ms: result?.durationMs ?? extra.duration_ms ?? null,
    usage: extra.usage ?? result?.usage ?? null,
    cost: extra.cost ?? result?.cost ?? null,
    model: result?.model ?? extra.model ?? null,
    status: result?.status ?? extra.status ?? null,
    source: extra.source ?? "sdk",
    runtime: extra.runtime ?? null,
  };
  if (extra.turn != null) payload.turn = extra.turn;
  if (extra.is_followup) payload.is_followup = true;
  if (extra.followup_model) payload.followup_model = extra.followup_model;
  if (extra.max_followups != null) payload.max_followups = extra.max_followups;
  const requestId = result?.requestId ?? result?.request_id ?? extra.request_id ?? null;
  if (requestId) payload.request_id = requestId;
  if (sanitizedError && (sanitizedError.message || sanitizedError.code || sanitizedError.error)) {
    payload.error = sanitizedError;
  }
  if (providerBlock) {
    payload.observed_outcome = "provider_blocked";
    payload.provider_block = providerBlock;
  }
  return payload;
}

export function scratchFileRecords(files, scratchRel) {
  return (files ?? []).map((file) => {
    const relative = typeof file === "string" ? file : file.relative;
    const resolved =
      (typeof file === "object" && file.resolved) ||
      (scratchRel ? `${scratchRel.replace(/\/$/, "")}/${relative}` : relative);
    return {
      hook: "fileActivity",
      payload: {
        tool: "Write",
        action: "create",
        outcome: "completed",
        requested_path: resolved,
        resolved_path: resolved,
        source: "sdk-scratch-snapshot",
      },
    };
  });
}

export function resultTextFromEvents(mappedRecords) {
  const responses = mappedRecords.filter((record) => record.hook === "afterAgentResponse");
  if (responses.length === 0) return "";
  return responses.map((record) => record.payload?.text ?? "").join("\n\n");
}
