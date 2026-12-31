#!/usr/bin/env node
/**
 * Cursor sessionStart hook: advisory 7-day skill-cost nudge from local logs.
 *
 * Reads local user-dir logs and project traces. Does not call
 * metrics_session_report. Debounces per skill guid via .botz/nudges.json.
 * Never auto-starts generate. Fail open for the user session.
 */
import { parseHookPayload, readStdin } from "./trace-lib.mjs";
import { runSessionStartNudge } from "./nudge-lib.mjs";

async function main() {
  let body = {};
  try {
    const raw = await readStdin();
    const payload = parseHookPayload(raw);
    body = runSessionStartNudge(payload) || {};
  } catch {
    body = {};
  }
  try {
    process.stdout.write(`${JSON.stringify(body)}\n`);
  } catch {
    // ignore stdout failures
  }
}

const isDirect = process.argv[1] && String(process.argv[1]).endsWith("nudge-session-start.mjs");
if (isDirect) {
  main().finally(() => {
    process.exit(0);
  });
}
