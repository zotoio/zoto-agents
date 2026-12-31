#!/usr/bin/env node
/**
 * Cursor afterMCPExecution hook: persist one redacted local JSONL event to
 * the project cache and the user-dir store. Optional per-event remote stream
 * runs only when BOTZ_PLUGIN_TRACE_STREAM=true AND the signed-credential gate
 * passes. Fail open for the user session (always exit 0). Fail closed for
 * secrets and unauthenticated remote export.
 */
import {
  maybeRemoteFlushAsync,
  parseHookPayload,
  readStdin,
  recordFromPayload,
  traceStreamEnabled,
} from "./trace-lib.mjs";
import { probeTimeoutMs, remoteWriteAllowed } from "./sink-lib.mjs";

async function main() {
  try {
    const raw = await readStdin();
    const payload = parseHookPayload(raw);
    const recorded = recordFromPayload(payload);
    // Dual-write already landed locally. Per-event remote stream uses the
    // same signed-credential gate as flush; OTEL probe stays on sessionEnd.
    if (recorded.recorded && recorded.event && traceStreamEnabled()) {
      const gate = remoteWriteAllowed(process.env, "ingest");
      if (gate.allowed) {
        const timeoutMs = probeTimeoutMs();
        await Promise.race([
          maybeRemoteFlushAsync([recorded.event], process.env, {
            sessionId: recorded.event.session_id,
            timeoutMs,
          }),
          new Promise((resolve) => {
            setTimeout(() => resolve({ flushed: false, reason: "probe_timeout" }), timeoutMs + 250);
          }),
        ]);
      }
    }
  } catch {
    // fail open: never break the agent session
  }
  try {
    process.stdout.write("{}\n");
  } catch {
    // ignore stdout failures
  }
}

main().finally(() => {
  process.exit(0);
});
