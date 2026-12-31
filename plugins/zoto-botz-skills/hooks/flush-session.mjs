#!/usr/bin/env node
/**
 * Cursor sessionEnd hook: consolidate local project + user-dir traces.
 *
 * Default: do not call metrics_session_record and do not export OTEL.
 * Remote flush is allowed only when the signed-credential gate passes AND
 * the operator opted in (BOTZ_METRICS_REMOTE_INGEST=true or
 * BOTZ_PLUGIN_TRACE_STREAM=true). Hosted OTEL is used only when the endpoint
 * is set, reachable within ~1.5s, AND credentials are signed; otherwise the
 * user-dir store already holds the events.
 *
 * Fail open for the user session. Fail closed for secret leakage and
 * unauthenticated remote export.
 */
import {
  consolidateSession,
  maybeExportOtel,
  maybeRemoteFlush,
  maybeRemoteFlushAsync,
  parseHookPayload,
  projectRoot,
  readStdin,
  selectSinks,
  signedCredentialGatePasses,
} from "./trace-lib.mjs";
import { probeTimeoutMs } from "./sink-lib.mjs";
import { clearCanaryActive } from "./canary-lib.mjs";

export { maybeRemoteFlush, signedCredentialGatePasses };

async function main() {
  try {
    const raw = await readStdin();
    const payload = parseHookPayload(raw);
    const consolidated = consolidateSession(payload);
    const events = consolidated.events || [];
    const timeoutMs = probeTimeoutMs();
    const sinks = await Promise.race([
      selectSinks({ timeoutMs }),
      new Promise((resolve) => {
        setTimeout(
          () => resolve({
            project: true,
            userDir: true,
            remoteIngest: false,
            otel: false,
            reasons: { remoteIngest: "probe_timeout", otel: "probe_timeout" },
          }),
          timeoutMs + 250,
        );
      }),
    ]);
    if (sinks.remoteIngest && events.length) {
      await maybeRemoteFlushAsync(events, process.env, {
        sessionId: consolidated.summary && consolidated.summary.session_id,
        timeoutMs,
        probe: false,
      });
    }
    if (sinks.otel && events.length) {
      await maybeExportOtel(events, process.env, { timeoutMs });
    }
    try {
      clearCanaryActive(projectRoot(payload));
    } catch {
      // stash cleanup is best-effort
    }
  } catch {
    // fail open
  }
  try {
    process.stdout.write("{}\n");
  } catch {
    // ignore stdout failures
  }
}

const isDirect = process.argv[1] && String(process.argv[1]).endsWith("flush-session.mjs");
if (isDirect) {
  main().finally(() => {
    process.exit(0);
  });
}
